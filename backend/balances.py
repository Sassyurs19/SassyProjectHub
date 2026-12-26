"""Live BSC Mainnet wallet balance reader (native BNB + BEP-20 USDT -> ~USDT)."""

import threading
import time
from typing import Any

import httpx
from web3 import Web3

from config import get_settings

BSC_USDT_CONTRACT = "0x55d398326f99059fF775485246999027B3197955"
BALANCE_OF_SELECTOR = "0x70a08231"
FALLBACK_BSC_RPC = "https://bsc-dataseed.binance.org/"

_PRICE_TTL_SECONDS = 60
_BAL_TTL_SECONDS = 30
_LOCK = threading.Lock()
_PRICE_CACHE: tuple[float, float] = (0.0, 0.0)  # (price_usdt, expires_at)
_BAL_CACHE: dict[str, tuple[dict[str, Any], float]] = {}  # addr_lower -> (entry, expires_at)


def fetch_bnb_price_usdt() -> float:
    """Return live BNB/USDT price using CoinGecko first (no US geo-block), then Binance."""
    global _PRICE_CACHE
    now = time.monotonic()
    with _LOCK:
        cached_price, exp = _PRICE_CACHE
        if cached_price > 0 and exp > now:
            return cached_price

    price = 0.0
    endpoints = [
        ("https://api.coingecko.com/api/v3/simple/price?ids=binancecoin&vs_currencies=usd", lambda d: float(d["binancecoin"]["usd"])),
        ("https://api.binance.com/api/v3/ticker/price?symbol=BNBUSDT", lambda d: float(d["price"])),
        ("https://api.binance.us/api/v3/ticker/price?symbol=BNBUSDT", lambda d: float(d["price"])),
    ]
    with httpx.Client(timeout=8) as client:
        for url, parser in endpoints:
            try:
                resp = client.get(url)
                if resp.is_success:
                    val = parser(resp.json())
                    if val > 0:
                        price = val
                        break
            except Exception:
                continue

    with _LOCK:
        if price > 0:
            _PRICE_CACHE = (price, now + _PRICE_TTL_SECONDS)
            return price
        return _PRICE_CACHE[0]


def _query_batch(batch: list[dict[str, Any]]) -> list[dict[str, Any]]:
    rpcs = [*get_settings().bsc_rpc_urls, FALLBACK_BSC_RPC]
    seen: set[str] = set()
    with httpx.Client(timeout=15) as client:
        for rpc in rpcs:
            if not rpc or rpc in seen:
                continue
            seen.add(rpc)
            try:
                resp = client.post(rpc, json=batch)
                if not resp.is_success:
                    continue
                data = resp.json()
                if isinstance(data, list):
                    return data
            except Exception:
                continue
    return []


def fetch_bsc_balances_usdt(
    addresses: list[str],
    force_refresh: bool = False,
) -> dict[str, Any]:
    """Fetch native BNB + BEP-20 USDT balances for addresses and estimate ~USDT total."""
    unique_addrs: list[str] = []
    seen_lower: set[str] = set()
    for raw in addresses:
        addr = (raw or "").strip()
        if addr and Web3.is_address(addr):
            low = addr.lower()
            if low not in seen_lower:
                seen_lower.add(low)
                unique_addrs.append(Web3.to_checksum_address(addr))

    bnb_price = fetch_bnb_price_usdt()
    now = time.monotonic()
    result: dict[str, dict[str, Any]] = {}
    to_fetch: list[str] = []

    with _LOCK:
        for addr in unique_addrs:
            low = addr.lower()
            cached = _BAL_CACHE.get(low)
            if not force_refresh and cached and cached[1] > now:
                result[low] = cached[0]
            else:
                to_fetch.append(addr)

    # Fetch in batches of 10 wallets (20 JSON-RPC items per POST)
    chunk_size = 10
    for i in range(0, len(to_fetch), chunk_size):
        chunk = to_fetch[i : i + chunk_size]
        batch: list[dict[str, Any]] = []
        for idx, addr in enumerate(chunk):
            padded = addr[2:].lower().zfill(64)
            batch.append(
                {
                    "jsonrpc": "2.0",
                    "id": f"bnb:{idx}",
                    "method": "eth_getBalance",
                    "params": [addr, "latest"],
                }
            )
            batch.append(
                {
                    "jsonrpc": "2.0",
                    "id": f"usdt:{idx}",
                    "method": "eth_call",
                    "params": [{"to": BSC_USDT_CONTRACT, "data": BALANCE_OF_SELECTOR + padded}, "latest"],
                }
            )

        payload = _query_batch(batch)
        parsed_bnb: dict[int, int] = {}
        parsed_usdt: dict[int, int] = {}
        for item in payload:
            item_id = str(item.get("id") or "")
            raw_hex = item.get("result")
            if not raw_hex or item.get("error"):
                continue
            try:
                val = int(raw_hex, 16)
            except (TypeError, ValueError):
                continue
            if item_id.startswith("bnb:"):
                parsed_bnb[int(item_id.split(":", 1)[1])] = val
            elif item_id.startswith("usdt:"):
                parsed_usdt[int(item_id.split(":", 1)[1])] = val

        with _LOCK:
            for idx, addr in enumerate(chunk):
                low = addr.lower()
                if idx not in parsed_bnb and idx not in parsed_usdt:
                    continue
                bnb_amt = parsed_bnb.get(idx, 0) / 1e18
                usdt_tok = parsed_usdt.get(idx, 0) / 1e18
                entry = {
                    "bnb": f"{bnb_amt:.6f}",
                    "usdt_token": f"{usdt_tok:.2f}",
                    "total_usdt": round(bnb_amt * bnb_price + usdt_tok, 4),
                }
                result[low] = entry
                _BAL_CACHE[low] = (entry, time.monotonic() + _BAL_TTL_SECONDS)

    total_usdt = round(sum(float(v.get("total_usdt", 0.0)) for v in result.values()), 2)
    return {
        "bnb_price_usdt": round(bnb_price, 2),
        "total_usdt": total_usdt,
        "balances": result,
    }
