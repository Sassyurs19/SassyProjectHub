"""Multi-hop (jumbled tree relay) & direct shuffled BNB gas distributor for BSC Mainnet."""

from decimal import Decimal, ROUND_DOWN
import math
import random
import time
from typing import Any

from eth_account import Account
from web3 import Web3

from adapters.four_d_labs import CHAIN_ID, _connect_bsc

MIN_HOP_GAS_RESERVE_WEI = 5_000_000_000_000  # 0.000005 BNB per child hop safety floor


def _quantize_bnb(val: Decimal) -> Decimal:
    return val.quantize(Decimal("0.0000001"), rounding=ROUND_DOWN)


def _random_bnb_amount(rng: random.SystemRandom, min_bnb: Decimal, max_bnb: Decimal) -> Decimal:
    if max_bnb <= min_bnb:
        return _quantize_bnb(min_bnb)
    raw = float(min_bnb) + rng.random() * float(max_bnb - min_bnb)
    return _quantize_bnb(Decimal(str(raw)))


def _build_jumbled_tree_hops(
    targets: list[dict[str, Any]],
    sender: str,
    gas_price: int,
    rng: random.SystemRandom,
) -> list[dict[str, Any]]:
    """
    Build a randomized multi-hop distribution tree:
      Funding Wallet -> Random Root Hubs -> Intermediate Relays / Leaves

    Only wallets with `has_private_key == True` can act as relay parents; wallets without
    a stored vault key are placed strictly as leaf recipients.
    """
    relay_capable = [t for t in targets if t.get("has_private_key")]
    leaf_only = [t for t in targets if not t.get("has_private_key")]
    rng.shuffle(relay_capable)
    rng.shuffle(leaf_only)

    # No relay keys available (or single target) -> direct shuffled hops from funding wallet
    if len(targets) <= 1 or not relay_capable:
        hops = []
        for idx, t in enumerate(targets, start=1):
            hops.append(
                {
                    "hop_id": f"hop_{idx}",
                    "depth": 1,
                    "from_profile_id": "__funding__",
                    "from_profile": "Funding Wallet",
                    "from_address": sender,
                    "profile_id": t["profile_id"],
                    "profile_name": t["profile_name"],
                    "address": t["address"],
                    "current_bnb": t["current_bnb"],
                    "keep_bnb": t["keep_bnb"],
                    "send_bnb": t["keep_bnb"],
                }
            )
        return hops

    # Build a tree of depth 2..3 using relay_capable nodes first as parents, then attach leaf_only.
    n_total = len(targets)
    num_roots = min(len(relay_capable), max(2, min(5, round(math.sqrt(n_total)))))
    if len(targets) == 2:
        num_roots = 1

    roots = relay_capable[:num_roots]
    remaining_relays = relay_capable[num_roots:]

    # Track node children: pid -> list[target_dict]
    children_map: dict[str, list[dict[str, Any]]] = {t["profile_id"]: [] for t in targets}
    node_depth: dict[str, int] = {r["profile_id"]: 1 for r in roots}

    # Candidate parents sorted by shallow depth (keep max depth <= 3 for fast reliable settlement)
    active_relays = list(roots)

    for node in remaining_relays:
        eligible_parents = [p for p in active_relays if node_depth[p["profile_id"]] < 3]
        if not eligible_parents:
            eligible_parents = roots
        parent = rng.choice(eligible_parents)
        children_map[parent["profile_id"]].append(node)
        node_depth[node["profile_id"]] = node_depth[parent["profile_id"]] + 1
        active_relays.append(node)

    # Attach leaf_only nodes under randomly picked relay parents (preferring deeper relays)
    all_relays = list(relay_capable)
    deeper_relays = [r for r in all_relays if node_depth.get(r["profile_id"], 1) >= 2] or all_relays
    for leaf in leaf_only:
        parent = rng.choice(deeper_relays if rng.random() < 0.7 else all_relays)
        children_map[parent["profile_id"]].append(leaf)
        node_depth[leaf["profile_id"]] = node_depth[parent["profile_id"]] + 1

    # Bottom-up wei accumulation: parent inflow = keep_wei + sum(child inflows) + gas reserve
    per_tx_gas_reserve = max(int(gas_price * 21000 * 1.5), MIN_HOP_GAS_RESERVE_WEI)
    inflow_wei: dict[str, int] = {}

    def compute_inflow(node: dict[str, Any]) -> int:
        pid = node["profile_id"]
        kids = children_map.get(pid, [])
        keep_wei = Web3.to_wei(Decimal(node["keep_bnb"]), "ether")
        if not kids:
            inflow_wei[pid] = keep_wei
            return keep_wei
        kids_total = sum(compute_inflow(k) for k in kids)
        gas_budget = len(kids) * per_tx_gas_reserve
        total = keep_wei + kids_total + gas_budget
        inflow_wei[pid] = total
        return total

    for r in roots:
        compute_inflow(r)

    # Emit hops in BFS topological order (so parents are always funded before children send)
    hops: list[dict[str, Any]] = []
    queue: list[tuple[str, str, str, int, dict[str, Any]]] = [
        ("__funding__", "Funding Wallet", sender, 1, r) for r in roots
    ]
    rng.shuffle(queue)

    hop_counter = 0
    while queue:
        # Process level by level; shuffle within each level so sibling sends are also jumbled
        next_queue: list[tuple[str, str, str, int, dict[str, Any]]] = []
        for from_pid, from_name, from_addr, depth, node in queue:
            hop_counter += 1
            pid = node["profile_id"]
            send_wei = inflow_wei[pid]
            send_bnb_dec = _quantize_bnb(Decimal(str(Web3.from_wei(send_wei, "ether"))))
            # Ensure rounded-up floor if quantization shaved <=1e-7 wei for relay parents
            if children_map.get(pid) and Web3.to_wei(send_bnb_dec, "ether") < send_wei:
                send_bnb_dec += Decimal("0.0000001")

            hops.append(
                {
                    "hop_id": f"hop_{hop_counter}",
                    "depth": depth,
                    "from_profile_id": from_pid,
                    "from_profile": from_name,
                    "from_address": from_addr,
                    "profile_id": pid,
                    "profile_name": node["profile_name"],
                    "address": node["address"],
                    "current_bnb": node["current_bnb"],
                    "keep_bnb": node["keep_bnb"],
                    "send_bnb": f"{send_bnb_dec:.7f}",
                }
            )
            kids = list(children_map.get(pid, []))
            rng.shuffle(kids)
            for child in kids:
                next_queue.append((pid, node["profile_name"], node["address"], depth + 1, child))
        queue = next_queue

    return hops


def build_shuffled_gas_plan(
    accounts: list[dict[str, Any]],
    funding_private_key: str,
    min_bnb_str: str = "0.00010",
    max_bnb_str: str = "0.00018",
    skip_above_str: str = "0.00008",
    target_profile_ids: list[str] | None = None,
    mode: str = "jumbled",
) -> dict[str, Any]:
    """Check live BSC balances and build a multi-hop jumbled (or direct shuffled) plan."""
    raw_pk = (funding_private_key or "").strip()
    if not raw_pk:
        raise ValueError("Funded wallet private key is required.")
    try:
        sender_acct = Account.from_key(raw_pk)
    except Exception as exc:
        raise ValueError("Invalid funded wallet private key.") from exc
    finally:
        del raw_pk

    min_bnb = Decimal(min_bnb_str)
    max_bnb = Decimal(max_bnb_str)
    skip_above_bnb = Decimal(skip_above_str)
    if min_bnb <= 0 or max_bnb < min_bnb:
        raise ValueError("Min BNB must be > 0 and Max BNB must be >= Min BNB.")
    if skip_above_bnb < 0:
        raise ValueError("Skip-above threshold must be >= 0.")

    chosen_mode = "direct" if mode == "direct" else "jumbled"
    wanted = set(target_profile_ids) if target_profile_ids else None
    w3 = _connect_bsc()
    rng = random.SystemRandom()

    sender = sender_acct.address
    sender_bal_wei = w3.eth.get_balance(sender)
    sender_bal_bnb = Decimal(str(w3.from_wei(sender_bal_wei, "ether")))
    gas_price = w3.eth.gas_price

    targets: list[dict[str, Any]] = []
    already_funded: list[dict[str, Any]] = []
    skipped_no_addr = 0

    for acct in accounts:
        pid = acct["id"]
        if wanted is not None and pid not in wanted:
            continue
        mm_addr = (acct.get("metamask_address") or "").strip()
        if not mm_addr or not Web3.is_address(mm_addr):
            skipped_no_addr += 1
            continue
        checksum = Web3.to_checksum_address(mm_addr)
        if checksum.lower() == sender.lower():
            continue

        bal_wei = w3.eth.get_balance(checksum)
        bal_bnb = Decimal(str(w3.from_wei(bal_wei, "ether")))
        if bal_bnb >= skip_above_bnb:
            already_funded.append(
                {
                    "profile_id": pid,
                    "profile_name": acct.get("profile_name", pid),
                    "address": checksum,
                    "current_bnb": f"{bal_bnb:.8f}",
                }
            )
            continue

        keep_bnb = _random_bnb_amount(rng, min_bnb, max_bnb)
        targets.append(
            {
                "profile_id": pid,
                "profile_name": acct.get("profile_name", pid),
                "address": checksum,
                "current_bnb": f"{bal_bnb:.8f}",
                "keep_bnb": f"{keep_bnb:.7f}",
                "has_private_key": bool(acct.get("has_private_key", False)),
            }
        )

    rng.shuffle(targets)

    if chosen_mode == "direct":
        plan = [
            {
                "hop_id": f"hop_{idx}",
                "depth": 1,
                "from_profile_id": "__funding__",
                "from_profile": "Funding Wallet",
                "from_address": sender,
                "profile_id": t["profile_id"],
                "profile_name": t["profile_name"],
                "address": t["address"],
                "current_bnb": t["current_bnb"],
                "keep_bnb": t["keep_bnb"],
                "send_bnb": t["keep_bnb"],
            }
            for idx, t in enumerate(targets, start=1)
        ]
    else:
        plan = _build_jumbled_tree_hops(targets, sender, gas_price, rng)

    # Funding wallet only pays for depth-1 root hops + their 21000-gas fees
    root_hops = [h for h in plan if h["from_profile_id"] == "__funding__"]
    funding_outflow_wei = sum(Web3.to_wei(Decimal(h["send_bnb"]), "ether") for h in root_hops)
    funding_gas_wei = len(root_hops) * 21000 * gas_price
    total_cost_wei = funding_outflow_wei + funding_gas_wei
    total_net_keep_wei = sum(Web3.to_wei(Decimal(h["keep_bnb"]), "ether") for h in plan)
    est_all_gas_wei = len(plan) * 21000 * gas_price

    return {
        "mode": chosen_mode,
        "sender_address": sender,
        "sender_balance_bnb": f"{sender_bal_bnb:.8f}",
        "gas_price_gwei": f"{Decimal(str(w3.from_wei(gas_price, 'gwei'))):.3f}",
        "total_with_address": len(targets) + len(already_funded),
        "skipped_no_address": skipped_no_addr,
        "already_funded_count": len(already_funded),
        "pending_count": len(targets),
        "hop_count": len(plan),
        "root_hop_count": len(root_hops),
        "total_send_bnb": f"{Decimal(str(w3.from_wei(total_net_keep_wei, 'ether'))):.8f}",
        "est_gas_bnb": f"{Decimal(str(w3.from_wei(est_all_gas_wei, 'ether'))):.8f}",
        "total_cost_bnb": f"{Decimal(str(w3.from_wei(total_cost_wei, 'ether'))):.8f}",
        "sufficient_balance": sender_bal_wei >= total_cost_wei,
        "already_funded": already_funded,
        "plan": plan,
    }


def stream_shuffled_gas_transfers(
    funding_private_key: str,
    plan: list[dict[str, Any]],
    relay_private_keys: dict[str, str] | None = None,
    skip_above_str: str = "0.00008",
    min_delay: float = 1.0,
    max_delay: float = 2.5,
):
    """Execute multi-hop or direct shuffled BNB transfers sequentially (keys stay in RAM only)."""
    raw_pk = (funding_private_key or "").strip()
    if not raw_pk:
        raise ValueError("Funded wallet private key is required.")
    try:
        funding_acct = Account.from_key(raw_pk)
    except Exception as exc:
        raise ValueError("Invalid funded wallet private key.") from exc
    finally:
        del raw_pk

    relay_accts: dict[str, Any] = {}
    for pid, rpk in (relay_private_keys or {}).items():
        if rpk:
            try:
                relay_accts[pid] = Account.from_key(rpk)
            except Exception:
                pass

    funding_sender = funding_acct.address
    skip_above_bnb = Decimal(skip_above_str)
    w3 = _connect_bsc()
    rng = random.SystemRandom()

    total = len(plan)
    yield {"type": "start", "total": total, "sender": funding_sender}

    sent_count = 0
    skipped_count = 0
    failed_count = 0
    total_hops_bnb = Decimal("0")
    failed_parents: set[str] = set()

    try:
        for idx, item in enumerate(plan, start=1):
            hop_num = idx
            depth = int(item.get("depth") or 1)
            from_pid = item.get("from_profile_id") or "__funding__"
            from_name = item.get("from_profile") or "Funding Wallet"
            to_pid = item.get("profile_id", "")
            to_name = item.get("profile_name", to_pid)
            addr_raw = (item.get("address") or "").strip()
            send_str = str(item.get("send_bnb") or "0.00010")

            yield {
                "type": "progress",
                "index": hop_num,
                "total": total,
                "depth": depth,
                "from_profile": from_name,
                "profile_id": to_pid,
                "profile_name": to_name,
                "address": addr_raw,
            }

            if from_pid in failed_parents:
                skipped_count += 1
                if to_pid:
                    failed_parents.add(to_pid)
                yield {
                    "type": "result",
                    "depth": depth,
                    "from_profile": from_name,
                    "profile_id": to_pid,
                    "profile_name": to_name,
                    "address": addr_raw,
                    "status": "Skipped",
                    "reason": f"Parent relay {from_name} did not settle",
                }
                continue

            if not addr_raw or not Web3.is_address(addr_raw):
                skipped_count += 1
                if to_pid:
                    failed_parents.add(to_pid)
                yield {
                    "type": "result",
                    "depth": depth,
                    "from_profile": from_name,
                    "profile_id": to_pid,
                    "profile_name": to_name,
                    "address": addr_raw,
                    "status": "Skipped",
                    "reason": "Invalid recipient address",
                }
                continue

            checksum = Web3.to_checksum_address(addr_raw)
            signer_acct = funding_acct if from_pid == "__funding__" else relay_accts.get(from_pid)
            if signer_acct is None:
                failed_count += 1
                if to_pid:
                    failed_parents.add(to_pid)
                yield {
                    "type": "result",
                    "depth": depth,
                    "from_profile": from_name,
                    "profile_id": to_pid,
                    "profile_name": to_name,
                    "address": checksum,
                    "status": "Failed",
                    "error": f"Missing private key for relay wallet {from_name}",
                }
                continue

            sender_addr = signer_acct.address
            if checksum.lower() == sender_addr.lower():
                skipped_count += 1
                continue

            try:
                # Only skip direct 1-hop targets that already exceed skip_above when they have no children
                cur_wei = w3.eth.get_balance(checksum)
                cur_bnb = Decimal(str(w3.from_wei(cur_wei, "ether")))
                has_downstream = any(
                    other.get("from_profile_id") == to_pid for other in plan[idx:]
                )
                if not has_downstream and cur_bnb >= skip_above_bnb:
                    skipped_count += 1
                    yield {
                        "type": "result",
                        "depth": depth,
                        "from_profile": from_name,
                        "profile_id": to_pid,
                        "profile_name": to_name,
                        "address": checksum,
                        "status": "Skipped",
                        "reason": f"Already has {cur_bnb:.8f} BNB",
                    }
                    continue

                send_bnb = _quantize_bnb(Decimal(send_str))
                send_wei = Web3.to_wei(send_bnb, "ether")
                gp = w3.eth.gas_price
                required = send_wei + 21000 * gp
                sender_bal = w3.eth.get_balance(sender_addr)
                if sender_bal < required:
                    raise RuntimeError(
                        f"Insufficient balance on {from_name} ({w3.from_wei(sender_bal, 'ether'):.7f} BNB)"
                    )

                tx = {
                    "chainId": CHAIN_ID,
                    "from": sender_addr,
                    "to": checksum,
                    "value": send_wei,
                    "nonce": w3.eth.get_transaction_count(sender_addr, "pending"),
                    "gas": 21000,
                    "gasPrice": gp,
                }
                signed = signer_acct.sign_transaction(tx)
                tx_hash_bytes = w3.eth.send_raw_transaction(signed.raw_transaction)
                tx_hash = Web3.to_hex(tx_hash_bytes)

                receipt = w3.eth.wait_for_transaction_receipt(tx_hash_bytes, timeout=180)
                if receipt.status != 1:
                    failed_count += 1
                    if to_pid:
                        failed_parents.add(to_pid)
                    yield {
                        "type": "result",
                        "depth": depth,
                        "from_profile": from_name,
                        "profile_id": to_pid,
                        "profile_name": to_name,
                        "address": checksum,
                        "status": "Failed",
                        "tx_hash": tx_hash,
                        "error": "Transaction reverted (status=0)",
                    }
                else:
                    new_wei = w3.eth.get_balance(checksum)
                    new_bnb = Decimal(str(w3.from_wei(new_wei, "ether")))
                    sent_count += 1
                    total_hops_bnb += send_bnb
                    yield {
                        "type": "result",
                        "depth": depth,
                        "from_profile": from_name,
                        "profile_id": to_pid,
                        "profile_name": to_name,
                        "address": checksum,
                        "status": "Success",
                        "amount_bnb": f"{send_bnb:.7f}",
                        "new_balance_bnb": f"{new_bnb:.8f}",
                        "tx_hash": tx_hash,
                    }
            except Exception as exc:
                failed_count += 1
                if to_pid:
                    failed_parents.add(to_pid)
                yield {
                    "type": "result",
                    "depth": depth,
                    "from_profile": from_name,
                    "profile_id": to_pid,
                    "profile_name": to_name,
                    "address": checksum,
                    "status": "Failed",
                    "error": str(exc).replace("\n", " ").strip()[:180],
                }

            if idx < total:
                lo = max(0.0, float(min_delay))
                hi = max(lo, min(4.0, float(max_delay)))
                time.sleep(rng.uniform(lo, hi))
    finally:
        del funding_acct
        relay_accts.clear()

    final_sender_bnb = Decimal(str(w3.from_wei(w3.eth.get_balance(funding_sender), "ether")))
    yield {
        "type": "done",
        "total": total,
        "sent": sent_count,
        "skipped": skipped_count,
        "failed": failed_count,
        "total_sent_bnb": f"{total_hops_bnb:.7f}",
        "sender_balance_bnb": f"{final_sender_bnb:.8f}",
    }
