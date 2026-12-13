"""Shuffled & randomized BNB gas fee distributor for BSC Mainnet."""

from decimal import Decimal, ROUND_DOWN
import random
import time
from typing import Any

from eth_account import Account
from web3 import Web3

from adapters.four_d_labs import CHAIN_ID, _connect_bsc


def _quantize_bnb(val: Decimal) -> Decimal:
    return val.quantize(Decimal("0.0000001"), rounding=ROUND_DOWN)


def _random_bnb_amount(rng: random.SystemRandom, min_bnb: Decimal, max_bnb: Decimal) -> Decimal:
    if max_bnb <= min_bnb:
        return _quantize_bnb(min_bnb)
    raw = float(min_bnb) + rng.random() * float(max_bnb - min_bnb)
    return _quantize_bnb(Decimal(str(raw)))


def build_shuffled_gas_plan(
    accounts: list[dict[str, Any]],
    funding_private_key: str,
    min_bnb_str: str = "0.00010",
    max_bnb_str: str = "0.00018",
    skip_above_str: str = "0.00008",
    target_profile_ids: list[str] | None = None,
) -> dict[str, Any]:
    """Check live BSC balances and build a shuffled, varied-amount gas distribution plan."""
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

    wanted = set(target_profile_ids) if target_profile_ids else None
    w3 = _connect_bsc()
    rng = random.SystemRandom()

    sender = sender_acct.address
    sender_bal_wei = w3.eth.get_balance(sender)
    sender_bal_bnb = Decimal(str(w3.from_wei(sender_bal_wei, "ether")))
    gas_price = w3.eth.gas_price

    plan: list[dict[str, Any]] = []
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

        send_bnb = _random_bnb_amount(rng, min_bnb, max_bnb)
        plan.append(
            {
                "profile_id": pid,
                "profile_name": acct.get("profile_name", pid),
                "address": checksum,
                "current_bnb": f"{bal_bnb:.8f}",
                "send_bnb": f"{send_bnb:.7f}",
            }
        )

    rng.shuffle(plan)

    total_send_wei = sum(Web3.to_wei(Decimal(item["send_bnb"]), "ether") for item in plan)
    est_gas_wei = len(plan) * 21000 * gas_price
    total_cost_wei = total_send_wei + est_gas_wei

    return {
        "sender_address": sender,
        "sender_balance_bnb": f"{sender_bal_bnb:.8f}",
        "gas_price_gwei": f"{Decimal(str(w3.from_wei(gas_price, 'gwei'))):.3f}",
        "total_with_address": len(plan) + len(already_funded),
        "skipped_no_address": skipped_no_addr,
        "already_funded_count": len(already_funded),
        "pending_count": len(plan),
        "total_send_bnb": f"{Decimal(str(w3.from_wei(total_send_wei, 'ether'))):.8f}",
        "est_gas_bnb": f"{Decimal(str(w3.from_wei(est_gas_wei, 'ether'))):.8f}",
        "total_cost_bnb": f"{Decimal(str(w3.from_wei(total_cost_wei, 'ether'))):.8f}",
        "sufficient_balance": sender_bal_wei >= total_cost_wei,
        "already_funded": already_funded,
        "plan": plan,
    }


def stream_shuffled_gas_transfers(
    funding_private_key: str,
    plan: list[dict[str, Any]],
    skip_above_str: str = "0.00008",
    min_delay: float = 1.0,
    max_delay: float = 3.0,
):
    """Execute shuffled BNB transfers sequentially with live SSE events (key stays in RAM only)."""
    raw_pk = (funding_private_key or "").strip()
    if not raw_pk:
        raise ValueError("Funded wallet private key is required.")
    try:
        sender_acct = Account.from_key(raw_pk)
    except Exception as exc:
        raise ValueError("Invalid funded wallet private key.") from exc
    finally:
        del raw_pk

    sender = sender_acct.address
    skip_above_bnb = Decimal(skip_above_str)
    w3 = _connect_bsc()
    rng = random.SystemRandom()

    total = len(plan)
    yield {"type": "start", "total": total, "sender": sender}

    sent_count = 0
    skipped_count = 0
    failed_count = 0
    total_sent_bnb = Decimal("0")

    try:
        for idx, item in enumerate(plan, start=1):
            pid = item.get("profile_id", "")
            pname = item.get("profile_name", pid)
            addr_raw = (item.get("address") or "").strip()
            send_str = str(item.get("send_bnb") or "0.00010")

            yield {
                "type": "progress",
                "index": idx,
                "total": total,
                "profile_id": pid,
                "profile_name": pname,
                "address": addr_raw,
            }

            if not addr_raw or not Web3.is_address(addr_raw):
                skipped_count += 1
                yield {
                    "type": "result",
                    "profile_id": pid,
                    "profile_name": pname,
                    "address": addr_raw,
                    "status": "Skipped",
                    "reason": "Invalid recipient address",
                }
                continue

            checksum = Web3.to_checksum_address(addr_raw)
            if checksum.lower() == sender.lower():
                skipped_count += 1
                yield {
                    "type": "result",
                    "profile_id": pid,
                    "profile_name": pname,
                    "address": checksum,
                    "status": "Skipped",
                    "reason": "Same as funding wallet",
                }
                continue

            try:
                cur_wei = w3.eth.get_balance(checksum)
                cur_bnb = Decimal(str(w3.from_wei(cur_wei, "ether")))
                if cur_bnb >= skip_above_bnb:
                    skipped_count += 1
                    yield {
                        "type": "result",
                        "profile_id": pid,
                        "profile_name": pname,
                        "address": checksum,
                        "status": "Skipped",
                        "reason": f"Already has {cur_bnb:.8f} BNB",
                    }
                    continue

                send_bnb = _quantize_bnb(Decimal(send_str))
                send_wei = Web3.to_wei(send_bnb, "ether")
                gp = w3.eth.gas_price
                required = send_wei + 21000 * gp
                if w3.eth.get_balance(sender) < required:
                    raise RuntimeError("Insufficient remaining BNB balance in funding wallet.")

                tx = {
                    "chainId": CHAIN_ID,
                    "from": sender,
                    "to": checksum,
                    "value": send_wei,
                    "nonce": w3.eth.get_transaction_count(sender, "pending"),
                    "gas": 21000,
                    "gasPrice": gp,
                }
                signed = sender_acct.sign_transaction(tx)
                tx_hash_bytes = w3.eth.send_raw_transaction(signed.raw_transaction)
                tx_hash = Web3.to_hex(tx_hash_bytes)

                receipt = w3.eth.wait_for_transaction_receipt(tx_hash_bytes, timeout=180)
                if receipt.status != 1:
                    failed_count += 1
                    yield {
                        "type": "result",
                        "profile_id": pid,
                        "profile_name": pname,
                        "address": checksum,
                        "status": "Failed",
                        "tx_hash": tx_hash,
                        "error": "Transaction reverted (status=0)",
                    }
                else:
                    new_wei = w3.eth.get_balance(checksum)
                    new_bnb = Decimal(str(w3.from_wei(new_wei, "ether")))
                    sent_count += 1
                    total_sent_bnb += send_bnb
                    yield {
                        "type": "result",
                        "profile_id": pid,
                        "profile_name": pname,
                        "address": checksum,
                        "status": "Success",
                        "amount_bnb": f"{send_bnb:.7f}",
                        "new_balance_bnb": f"{new_bnb:.8f}",
                        "tx_hash": tx_hash,
                    }
            except Exception as exc:
                failed_count += 1
                yield {
                    "type": "result",
                    "profile_id": pid,
                    "profile_name": pname,
                    "address": checksum,
                    "status": "Failed",
                    "error": str(exc).replace("\n", " ").strip()[:180],
                }

            if idx < total:
                lo = max(0.0, float(min_delay))
                hi = max(lo, min(5.0, float(max_delay)))
                time.sleep(rng.uniform(lo, hi))
    finally:
        del sender_acct

    final_sender_bnb = Decimal(str(w3.from_wei(w3.eth.get_balance(sender), "ether")))
    yield {
        "type": "done",
        "total": total,
        "sent": sent_count,
        "skipped": skipped_count,
        "failed": failed_count,
        "total_sent_bnb": f"{total_sent_bnb:.7f}",
        "sender_balance_bnb": f"{final_sender_bnb:.8f}",
    }
