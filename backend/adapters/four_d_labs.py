"""4DLabs BSC Mainnet & dapp.4dlabs.space daily check-in adapter."""

from datetime import datetime, timezone
import threading
import time
from typing import Any

from eth_account import Account
from eth_account.messages import encode_defunct
import httpx
from web3 import Web3
from web3.exceptions import ContractLogicError
from web3.middleware import ExtraDataToPOAMiddleware

from adapters.base import BuzzOutcome
from config import get_settings

CHAIN_ID = 56
CONTRACT_ADDRESS = Web3.to_checksum_address("0x654612a216517bdbbA8356Ff9462944AC5165fDc")
CHECKIN_EVENT_TOPIC0 = "0x1a7911c2ec7ba5690ebeb30ff17ce88e238bf50470f0ad819aead3f03d6735f3"
ABI = [
    {
        "inputs": [{"internalType": "string", "name": "_location", "type": "string"}],
        "name": "checkIn",
        "outputs": [],
        "stateMutability": "nonpayable",
        "type": "function",
    }
]
VALID_REGIONS = {"ASN", "NAM", "AFR", "EUR", "SAM", "OCE"}
MAX_RETRIES = 3
RETRY_DELAY_SECONDS = 2
TX_RECEIPT_TIMEOUT = 180

PRIVY_APP_ID = "cmrw7x5ja02n20bifmgb02yw0"
PRIVY_SIWE_INIT_URL = "https://auth.privy.io/api/v1/siwe/init"
PRIVY_SIWE_AUTH_URL = "https://auth.privy.io/api/v1/siwe/authenticate"
FOURDLABS_BASE_URL = "https://dapp.4dlabs.space"
PUBLICNODE_BSC_RPC = "https://bsc-rpc.publicnode.com"
_PRIVY_TOKEN_TTL_SECONDS = 45 * 60
_PRIVY_CACHE_LOCK = threading.Lock()
_PRIVY_TOKEN_CACHE: dict[str, tuple[str, float]] = {}
_W3_CACHE_LOCK = threading.Lock()
_CACHED_W3: Web3 | None = None


class PrivyRateLimitError(RuntimeError):
    """Raised when Privy SIWE auth hits HTTP 429 rate limiting."""

    def __init__(self, message: str, retry_after: int = 60) -> None:
        super().__init__(message)
        self.retry_after = retry_after


def _parse_retry_after(resp: httpx.Response, default: int = 60) -> int:
    raw = (resp.headers.get("retry-after") or "").strip()
    try:
        return max(1, min(120, int(raw)))
    except (TypeError, ValueError):
        return default


def _connect_bsc(force_refresh: bool = False) -> Web3:
    global _CACHED_W3
    with _W3_CACHE_LOCK:
        if not force_refresh and _CACHED_W3 is not None:
            try:
                if _CACHED_W3.is_connected():
                    return _CACHED_W3
            except Exception:
                _CACHED_W3 = None

        last_error = "No BSC RPC endpoints reachable."
        for rpc_url in [*get_settings().bsc_rpc_urls, PUBLICNODE_BSC_RPC]:
            try:
                w3 = Web3(Web3.HTTPProvider(rpc_url, request_kwargs={"timeout": 30}))
                w3.middleware_onion.inject(ExtraDataToPOAMiddleware, layer=0)
                if w3.is_connected() and w3.eth.chain_id == CHAIN_ID:
                    _CACHED_W3 = w3
                    return w3
            except Exception as exc:
                last_error = str(exc)
        raise ConnectionError(f"Unable to connect to BSC Mainnet RPC: {last_error}")


def _is_non_retryable(exc: Exception) -> bool:
    if isinstance(exc, ContractLogicError):
        return True
    msg = str(exc).lower()
    return any(
        marker in msg
        for marker in (
            "execution reverted",
            "revert",
            "insufficient funds",
            "nonce too low",
            "already known",
        )
    )


def _get_cached_privy_token(address: str) -> str | None:
    key = address.lower()
    now = time.monotonic()
    with _PRIVY_CACHE_LOCK:
        entry = _PRIVY_TOKEN_CACHE.get(key)
        if entry and entry[1] > now:
            return entry[0]
        if entry:
            _PRIVY_TOKEN_CACHE.pop(key, None)
    return None


def _privy_login_for_4dlabs(private_key: str, address: str, force_refresh: bool = False) -> str:
    """Sign Privy EIP-4361 SIWE message with private key and return cached or fresh Privy token."""
    if not force_refresh:
        cached = _get_cached_privy_token(address)
        if cached:
            return cached

    privy_headers = {
        "privy-app-id": PRIVY_APP_ID,
        "Origin": FOURDLABS_BASE_URL,
        "Referer": f"{FOURDLABS_BASE_URL}/",
        "Accept": "application/json",
    }
    with httpx.Client(timeout=20) as client:
        r_init = client.post(
            PRIVY_SIWE_INIT_URL,
            headers=privy_headers,
            json={"address": address},
        )
        if r_init.status_code == 429:
            retry_after = _parse_retry_after(r_init)
            raise PrivyRateLimitError(
                f"Privy SIWE init rate limited (429); retry after {retry_after}s",
                retry_after=retry_after,
            )
        r_init.raise_for_status()
        nonce = r_init.json()["nonce"]

        issued_at = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.000Z")
        siwe_message = (
            f"dapp.4dlabs.space wants you to sign in with your Ethereum account:\n"
            f"{address}\n\n"
            f"By signing, you are proving you own this wallet and logging in. "
            f"This does not initiate a transaction or cost any fees.\n\n"
            f"URI: {FOURDLABS_BASE_URL}\n"
            f"Version: 1\n"
            f"Chain ID: {CHAIN_ID}\n"
            f"Nonce: {nonce}\n"
            f"Issued At: {issued_at}\n"
            f"Resources:\n"
            f"- https://privy.io"
        )
        sig_hex = Account.sign_message(
            encode_defunct(text=siwe_message), private_key
        ).signature.hex()
        if not sig_hex.startswith("0x"):
            sig_hex = f"0x{sig_hex}"

        r_auth = client.post(
            PRIVY_SIWE_AUTH_URL,
            headers=privy_headers,
            json={
                "message": siwe_message,
                "signature": sig_hex,
                "chainId": f"eip155:{CHAIN_ID}",
                "walletClientType": "metamask",
                "connectorType": "injected",
                "mode": "login-or-sign-up",
            },
        )
        if r_auth.status_code == 429:
            retry_after = _parse_retry_after(r_auth)
            raise PrivyRateLimitError(
                f"Privy SIWE auth rate limited (429); retry after {retry_after}s",
                retry_after=retry_after,
            )
        r_auth.raise_for_status()
        token = r_auth.json().get("token") or r_auth.json().get("privy_access_token")
        if not token:
            raise RuntimeError("Privy authentication did not return a user token.")

        r_4d = client.post(
            f"{FOURDLABS_BASE_URL}/api/auth/privy-auth",
            headers={"Accept": "application/json", "Content-Type": "application/json"},
            json={"privy_user_token": token},
        )
        r_4d.raise_for_status()
        with _PRIVY_CACHE_LOCK:
            _PRIVY_TOKEN_CACHE[address.lower()] = (
                token,
                time.monotonic() + _PRIVY_TOKEN_TTL_SECONDS,
            )
        return token


def _ping_4dlabs_with_cached_token(address: str) -> None:
    """Best-effort lightweight ping using only an already-cached Privy token (no SIWE login)."""
    token = _get_cached_privy_token(address)
    if not token:
        return
    try:
        with httpx.Client(timeout=8) as client:
            client.get(
                f"{FOURDLABS_BASE_URL}/api/task/my-checkin-status",
                headers={"Accept": "application/json", "Authorization": f"Bearer {token}"},
            )
    except Exception:
        pass


def verify_via_4dlabs_website(private_key: str, expected_address: str) -> dict[str, Any]:
    """Verify via dapp.4dlabs.space (MetaMask SIWE) if wallet checked in today."""
    if not private_key or not expected_address or not Web3.is_address(expected_address):
        raise ValueError("Both MetaMask public address and private key are required.")

    checksum_expected = Web3.to_checksum_address(expected_address)
    account = Account.from_key(private_key)
    if account.address.lower() != checksum_expected.lower():
        raise ValueError("Stored private key does not match submitted MetaMask public address.")

    token = _privy_login_for_4dlabs(private_key, account.address)
    auth_headers = {
        "Accept": "application/json",
        "Authorization": f"Bearer {token}",
    }
    with httpx.Client(timeout=20) as client:
        r_status = client.get(
            f"{FOURDLABS_BASE_URL}/api/task/my-checkin-status",
            headers=auth_headers,
        )
        if r_status.status_code in (401, 403):
            with _PRIVY_CACHE_LOCK:
                _PRIVY_TOKEN_CACHE.pop(account.address.lower(), None)
            token = _privy_login_for_4dlabs(private_key, account.address, force_refresh=True)
            auth_headers["Authorization"] = f"Bearer {token}"
            r_status = client.get(
                f"{FOURDLABS_BASE_URL}/api/task/my-checkin-status",
                headers=auth_headers,
            )
        r_status.raise_for_status()
        status_json = r_status.json()
        if status_json.get("checked_in_today") not in (0, 1, "0", "1"):
            raise ValueError("4DLabs returned an unknown check-in status.")

        website_score: float | None = None
        checkin_score: float | None = None
        social_score: float | None = None
        refer_score: float | None = None
        cumulative_rank: int | None = None
        consecutive_days: int | None = None
        total_checkins_count: int | None = None

        try:
            r_rank = client.get(
                f"{FOURDLABS_BASE_URL}/api/rank/me",
                headers=auth_headers,
            )
            if r_rank.is_success:
                rank_data = r_rank.json()
                if rank_data.get("total_score") is not None:
                    website_score = float(rank_data["total_score"])
                if rank_data.get("checkin_score") is not None:
                    checkin_score = float(rank_data["checkin_score"])
                if rank_data.get("social_score") is not None:
                    social_score = float(rank_data["social_score"])
                if rank_data.get("refer_score") is not None:
                    refer_score = float(rank_data["refer_score"])
                if rank_data.get("cumulative_rank") is not None:
                    cumulative_rank = int(rank_data["cumulative_rank"])
        except Exception:
            pass

        try:
            r_my_ci = client.get(
                f"{FOURDLABS_BASE_URL}/api/task/my-checkin",
                headers=auth_headers,
            )
            if r_my_ci.is_success:
                ci_data = r_my_ci.json()
                if ci_data.get("consecutive_days") is not None:
                    consecutive_days = int(ci_data["consecutive_days"])
                if ci_data.get("total_count") is not None:
                    total_checkins_count = int(ci_data["total_count"])
                if website_score is None and ci_data.get("checkin_points") is not None:
                    website_score = float(ci_data["checkin_points"])
        except Exception:
            pass

    return {
        "verified": True,
        "checked_in_today": status_json["checked_in_today"] in (1, "1"),
        "last_location": status_json.get("last_checkin_location") or "",
        "website_score": website_score,
        "checkin_score": checkin_score,
        "social_score": social_score,
        "refer_score": refer_score,
        "cumulative_rank": cumulative_rank,
        "consecutive_days": consecutive_days,
        "total_checkins_count": total_checkins_count,
        "source": "dapp.4dlabs.space",
    }


def _estimate_utc_midnight_block(w3: Web3, latest: int) -> int:
    """Fast estimate of today's 00:00:00 UTC block on BSC (0.45s blocks) without 18 serial RPC calls."""
    b_latest = w3.eth.get_block(latest)
    utc_midnight = int(
        datetime.now(timezone.utc)
        .replace(hour=0, minute=0, second=0, microsecond=0)
        .timestamp()
    )
    elapsed_sec = max(0, int(b_latest.timestamp) - utc_midnight)
    # Sample ~4000 blocks back to get current block time accurately (post-Maxwell ~0.45s/block).
    sample_span = 4000
    b_prev = w3.eth.get_block(max(0, latest - sample_span))
    dt = max(1, int(b_latest.timestamp) - int(b_prev.timestamp))
    blk_time = dt / max(1, latest - b_prev.number)
    est = max(0, latest - int(elapsed_sec / max(0.2, blk_time)))
    # Quick clamp: check if est is before midnight and step forward slightly if needed.
    try:
        ts_est = int(w3.eth.get_block(est).timestamp)
        if ts_est < utc_midnight:
            est = min(latest, est + int((utc_midnight - ts_est) / max(0.2, blk_time)))
    except Exception:
        pass
    return est


def find_today_onchain_checkins(addresses: list[str] | None = None) -> dict[str, str]:
    """Scan safe non-archive BSC Mainnet CheckIn events since 00:00 UTC today -> {lowercase_addr: tx_hash}."""
    target_set = {
        a.strip().lower() for a in (addresses or []) if a and Web3.is_address(a.strip())
    }
    w3 = _connect_bsc()
    latest = w3.eth.block_number
    midnight_block = _estimate_utc_midnight_block(w3, latest)
    # Publicnode non-archive eth_getLogs rejects lookbacks >= ~15,000 blocks with -32602.
    # Clamp strictly to the safe recent window AND >= midnight_block so yesterday's logs are never matched.
    safe_start = max(0, latest - 11500)
    scan_start = max(midnight_block, safe_start)
    if scan_start > latest:
        return {}

    batch: list[dict[str, Any]] = []
    req_id = 1
    for frm in range(scan_start, latest + 1, 4500):
        to = min(latest, frm + 4499)
        batch.append(
            {
                "jsonrpc": "2.0",
                "id": req_id,
                "method": "eth_getLogs",
                "params": [
                    {
                        "address": CONTRACT_ADDRESS,
                        "fromBlock": hex(frm),
                        "toBlock": hex(to),
                        "topics": [CHECKIN_EVENT_TOPIC0],
                    }
                ],
            }
        )
        req_id += 1

    if not batch:
        return {}

    resp = httpx.post(PUBLICNODE_BSC_RPC, json=batch, timeout=20)
    resp.raise_for_status()
    payload = resp.json()
    if isinstance(payload, dict):
        payload = [payload]

    found: dict[str, str] = {}
    for item in payload:
        if item.get("error"):
            continue
        for log in item.get("result") or []:
            topics = log.get("topics") or []
            if len(topics) < 2:
                continue
            sender = ("0x" + topics[1][-40:]).lower()
            if not target_set or sender in target_set:
                found[sender] = log.get("transactionHash", "")
    return found


def verify_checked_in_today(
    private_key: str,
    expected_address: str,
    onchain_today: dict[str, str] | None = None,
) -> dict[str, Any]:
    """
    Verify through 4DLabs website (MetaMask SIWE) AND BSC Mainnet today's CheckIn logs
    whether a wallet has already completed check-in today.
    """
    if not private_key or not expected_address or not Web3.is_address(expected_address):
        raise ValueError("Both MetaMask public address and private key must be submitted.")

    checksum_expected = Web3.to_checksum_address(expected_address)
    account = Account.from_key(private_key)
    if account.address.lower() != checksum_expected.lower():
        raise ValueError("Stored private key does not match submitted MetaMask public address.")

    website_res: dict[str, Any] = {
        "verified": False,
        "checked_in_today": False,
        "last_location": "",
        "website_score": None,
        "source": "",
    }
    website_err = ""
    rate_limit_exc: PrivyRateLimitError | None = None
    try:
        website_res = verify_via_4dlabs_website(private_key, checksum_expected)
    except PrivyRateLimitError as exc:
        rate_limit_exc = exc
        website_err = str(exc)
    except Exception as exc:
        website_err = str(exc)

    onchain_tx = ""
    if onchain_today is not None:
        onchain_tx = onchain_today.get(checksum_expected.lower(), "")
    elif not website_res["checked_in_today"]:
        try:
            scanned = find_today_onchain_checkins([checksum_expected])
            onchain_tx = scanned.get(checksum_expected.lower(), "")
        except Exception:
            pass

    already_done = bool(website_res["checked_in_today"] or onchain_tx)
    if not already_done and rate_limit_exc is not None:
        raise rate_limit_exc
    if not already_done and not website_res["verified"]:
        raise ValueError("Could not verify check-in. Please retry verification.")
    source_parts = []
    if website_res["checked_in_today"]:
        source_parts.append("dapp.4dlabs.space")
    elif website_res["verified"]:
        source_parts.append("dapp.4dlabs.space (pending)")
    if onchain_tx:
        source_parts.append("BSC Mainnet")

    return {
        "address": checksum_expected,
        "checked_in_today": already_done,
        "website_checked_in": bool(website_res["checked_in_today"]),
        "website_verified": bool(website_res["verified"]),
        "website_error": website_err,
        "last_location": website_res.get("last_location", ""),
        "website_score": website_res.get("website_score"),
        "checkin_score": website_res.get("checkin_score"),
        "social_score": website_res.get("social_score"),
        "refer_score": website_res.get("refer_score"),
        "cumulative_rank": website_res.get("cumulative_rank"),
        "consecutive_days": website_res.get("consecutive_days"),
        "total_checkins_count": website_res.get("total_checkins_count"),
        "onchain_tx_hash": onchain_tx,
        "source": " + ".join(source_parts) if source_parts else "unverified",
    }


class FourDLabsAdapter:
    """Executes checkIn(region) on 4DLabs BSC contract 0x654612...fDc."""

    slug = "4dlabs"

    def verify_checked_in_today(
        self,
        private_key: str,
        expected_address: str,
        onchain_today: dict[str, str] | None = None,
    ) -> dict[str, Any]:
        return verify_checked_in_today(private_key, expected_address, onchain_today)

    def perform_buzz(
        self,
        private_key: str,
        expected_address: str,
        region: str = "ASN",
        points_per_checkin: int = 5,
    ) -> BuzzOutcome:
        chosen_region = region.upper() if region and region.upper() in VALID_REGIONS else "ASN"
        if not expected_address or not Web3.is_address(expected_address):
            return BuzzOutcome(
                status="Failed",
                region=chosen_region,
                tx_hash="",
                fee_bnb="0",
                score_delta=0,
                error="MetaMask public address is required before Buzz.",
            )

        account = Account.from_key(private_key)
        if account.address.lower() != expected_address.lower():
            return BuzzOutcome(
                status="Failed",
                region=chosen_region,
                tx_hash="",
                fee_bnb="0",
                score_delta=0,
                error="Stored private key does not match profile MetaMask address.",
            )

        w3 = _connect_bsc()
        balance_wei = w3.eth.get_balance(account.address)
        if balance_wei == 0:
            return BuzzOutcome(
                status="Failed", region=chosen_region, tx_hash="", fee_bnb="0",
                score_delta=0, error="Insufficient funds for BNB gas.",
            )
        contract = w3.eth.contract(address=CONTRACT_ADDRESS, abi=ABI)

        last_error = ""
        pending_tx_hash = None
        pending_gas_price = 0

        for attempt in range(1, MAX_RETRIES + 1):
            try:
                if pending_tx_hash is None:
                    gas_estimate = contract.functions.checkIn(chosen_region).estimate_gas(
                        {"from": account.address}
                    )
                    pending_gas_price = w3.eth.gas_price
                    est_cost = int(gas_estimate * 1.2) * pending_gas_price
                    if balance_wei < est_cost:
                        return BuzzOutcome(
                            status="Failed",
                            region=chosen_region,
                            tx_hash="",
                            fee_bnb="0",
                            score_delta=0,
                            error=f"Low BNB gas ({balance_wei / 1e18:.6f} BNB available, ~{est_cost / 1e18:.6f} needed).",
                        )
                    nonce = w3.eth.get_transaction_count(account.address, "pending")

                    tx = contract.functions.checkIn(chosen_region).build_transaction(
                        {
                            "chainId": CHAIN_ID,
                            "gas": int(gas_estimate * 1.2),
                            "gasPrice": pending_gas_price,
                            "nonce": nonce,
                            "from": account.address,
                        }
                    )
                    signed_tx = Account.sign_transaction(tx, private_key)
                    pending_tx_hash = w3.eth.send_raw_transaction(signed_tx.raw_transaction)

                tx_hash = Web3.to_hex(pending_tx_hash)
                receipt = w3.eth.wait_for_transaction_receipt(
                    pending_tx_hash, timeout=TX_RECEIPT_TIMEOUT
                )
                effective_price = receipt.get("effectiveGasPrice", pending_gas_price)
                fee_bnb = f"{(receipt.gasUsed * effective_price) / 1e18:.8f}"

                if receipt.status == 1:
                    # Lightweight ping only if a cached Privy token already exists (never trigger new SIWE logins).
                    _ping_4dlabs_with_cached_token(account.address)

                    return BuzzOutcome(
                        status="Success",
                        region=chosen_region,
                        tx_hash=tx_hash,
                        fee_bnb=fee_bnb,
                        score_delta=points_per_checkin,
                        error="",
                    )

                return BuzzOutcome(
                    status="Failed",
                    region=chosen_region,
                    tx_hash=tx_hash,
                    fee_bnb=fee_bnb,
                    score_delta=0,
                    error="Transaction reverted (status=0)",
                )

            except Exception as exc:
                last_error = str(exc).replace("\n", " ").strip()[:180]
                lower_err = last_error.lower()
                if "already checked" in lower_err or "already claimed" in lower_err or "checked in today" in lower_err:
                    return BuzzOutcome(
                        status="Skipped",
                        region=chosen_region,
                        tx_hash="",
                        fee_bnb="0",
                        score_delta=0,
                        error="Already checked in today (contract check).",
                    )
                if _is_non_retryable(exc) or attempt == MAX_RETRIES:
                    break
                time.sleep(RETRY_DELAY_SECONDS * attempt)
                try:
                    w3 = _connect_bsc(force_refresh=True)
                    contract = w3.eth.contract(address=CONTRACT_ADDRESS, abi=ABI)
                except Exception:
                    pass

        return BuzzOutcome(
            status="Failed",
            region=chosen_region,
            tx_hash=Web3.to_hex(pending_tx_hash) if pending_tx_hash is not None else "",
            fee_bnb="0",
            score_delta=0,
            error=last_error or "Unknown RPC error",
        )
