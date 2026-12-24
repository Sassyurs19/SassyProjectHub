"""Titan X Testnet (testnet-api.titanx.cc) client, signing helpers, and trading adapter."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from decimal import Decimal, ROUND_DOWN
import hashlib
import random
import re
import time
from typing import Any, Iterator
from urllib.parse import parse_qs, quote, urlencode, urlparse

from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from eth_account import Account
from eth_account.messages import encode_defunct
import httpx

TITANX_API_BASE = "https://testnet-api.titanx.cc"
EMPTY_BODY_SHA256 = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
DEFAULT_MAX_NOTIONAL = "1000000.0000000000"
SESSION_DURATION = timedelta(days=7) - timedelta(minutes=10)
USER_NONCE_SCALE = 1_000_000

DEFAULT_PRICE_DECIMALS = {
    "BTC-USDCX": 0,
    "ETH-USDCX": 1,
    "SOL-USDCX": 3,
    "CC-USDCX": 6,
}

_DEC_RE = re.compile(r"^(-?)(\d*)(?:\.(\d*))?$")
_REF_CODE_RE = re.compile(r"^[a-z0-9_-]{3,32}$")


def pad_field(label: str, value: Any) -> str:
    return f"{label}:".ljust(14, " ") + str(value)


def fmt_decimal_10(value: Any) -> str:
    """Format numeric string to TitanX canonical 10-decimal fixed string."""
    s = str(value).strip()
    m = _DEC_RE.fullmatch(s)
    if not m or (m.group(2) == "" and m.group(3) in (None, "")):
        raise ValueError(f"Invalid decimal value: {value!r}")
    sign, whole, frac = m.group(1), m.group(2), m.group(3) or ""
    if len(frac) > 10:
        raise ValueError(f"Decimal has > 10 fractional digits: {value!r}")
    whole_clean = whole.lstrip("0") or "0"
    frac_padded = frac.ljust(10, "0")
    if whole_clean == "0" and set(frac_padded) == {"0"}:
        sign = ""
    return f"{sign}{whole_clean}.{frac_padded}"


def fmt_ts_canon(dt: datetime) -> str:
    """Format UTC datetime stripping trailing millisecond zeros before 'Z'."""
    utc = dt.astimezone(timezone.utc)
    ms = utc.microsecond // 1000
    base = utc.strftime("%Y-%m-%dT%H:%M:%S")
    frac = f"{ms:03d}".rstrip("0")
    return f"{base}.{frac}Z" if frac else f"{base}Z"


def fmt_ts_iso(dt: datetime) -> str:
    """Format UTC datetime with 3 millisecond digits."""
    utc = dt.astimezone(timezone.utc)
    ms = utc.microsecond // 1000
    return f"{utc.strftime('%Y-%m-%dT%H:%M:%S')}.{ms:03d}Z"


def sort_query_string(query: str) -> str:
    q = query[1:] if query.startswith("?") else query
    if not q:
        return ""
    segs = [s for s in q.split("&") if s]
    segs.sort(key=lambda s: (s.split("=", 1)[0]).encode("utf-8"))
    return "&".join(segs)


def extract_referral_code(raw: str | None) -> str:
    """Extract normalized lowercase referral code from a raw code or ?ref= URL."""
    if not raw:
        return ""
    cleaned = raw.strip()
    if not cleaned:
        return ""
    if "://" in cleaned or "ref=" in cleaned.lower():
        parsed = urlparse(cleaned if "://" in cleaned else f"https://testnet.titanx.cc/?{cleaned.lstrip('?')}")
        qs = parse_qs(parsed.query)
        for key in ("ref", "code", "referral"):
            if key in qs and qs[key]:
                cleaned = qs[key][0].strip()
                break
    code = cleaned.lower()
    if not _REF_CODE_RE.fullmatch(code):
        raise ValueError("Referral code must be 3–32 alphanumeric/dash/underscore characters.")
    return code


def floor_decimal_str(value: Decimal | float | str, decimals: int) -> str:
    """Floor a decimal cleanly to `decimals` places without scientific notation."""
    d = Decimal(str(value))
    if d <= 0:
        return "0"
    quant = Decimal("1") if decimals <= 0 else Decimal(f"1e-{decimals}")
    floored = d.quantize(quant, rounding=ROUND_DOWN)
    text = format(floored, "f")
    if "." in text:
        text = text.rstrip("0").rstrip(".")
    return text or "0"


def generate_ed25519_keypair() -> tuple[str, str]:
    """Generate a fresh Ed25519 keypair and return (priv_hex_64, pub_hex_64)."""
    priv = Ed25519PrivateKey.generate()
    priv_bytes = priv.private_bytes(
        encoding=serialization.Encoding.Raw,
        format=serialization.PrivateFormat.Raw,
        encryption_algorithm=serialization.NoEncryption(),
    )
    pub_bytes = priv.public_key().public_bytes(
        encoding=serialization.Encoding.Raw,
        format=serialization.PublicFormat.Raw,
    )
    return priv_bytes.hex(), pub_bytes.hex()


def build_session_auth_message(
    *,
    credential: str,
    session_pub_hex: str,
    expiry_dt: datetime,
    max_notional: str,
    user_nonce: int,
    deployment: str,
    challenge: str,
    scheme: str = "evm",
    scope: str = "full",
    label: str = "",
) -> str:
    return "\n".join(
        [
            "Daml-Perp-Session-Auth v=3",
            pad_field("scheme", scheme),
            pad_field("credential", credential.lower()),
            pad_field("sessionPubKey", session_pub_hex.lower()),
            pad_field("expiry", fmt_ts_canon(expiry_dt)),
            pad_field("maxNotional", fmt_decimal_10(max_notional)),
            pad_field("userNonce", user_nonce),
            pad_field("label", label),
            pad_field("scope", scope),
            pad_field("deployment", deployment),
            pad_field("challenge", challenge),
        ]
    )


def build_request_canonical(
    *,
    session_id: str,
    method: str,
    path: str,
    query: str,
    body_bytes: bytes | None,
    ts_canon: str,
    nonce: int,
    origin: str = TITANX_API_BASE,
) -> str:
    body_sha = hashlib.sha256(body_bytes).hexdigest() if body_bytes else EMPTY_BODY_SHA256
    return "\n".join(
        [
            "Daml-Perp-Request v=2",
            "aud: rest",
            f"origin: {origin}",
            f"session: {session_id}",
            "conn: ",
            f"method: {method.upper()}",
            f"path: {path}",
            f"query: {sort_query_string(query)}",
            f"body: {body_sha}",
            f"ts: {ts_canon}",
            f"nonce: {nonce}",
            "expires: ",
        ]
    )


def build_cancel_canonical(session_id: str, order_id: str, nonce: int, ts_dt: datetime) -> str:
    return "\n".join(
        [
            "Daml-Perp-Cancel v=1",
            pad_field("sessionId", session_id),
            pad_field("orderId", order_id),
            pad_field("nonce", nonce),
            pad_field("ts", fmt_ts_canon(ts_dt)),
        ]
    )


def build_referral_bind_canonical(session_id: str, code: str, nonce: int, ts_dt: datetime) -> str:
    return "\n".join(
        [
            "Daml-Perp-Referral-Bind v=1",
            pad_field("sessionId", session_id),
            pad_field("code", code.lower()),
            pad_field("nonce", nonce),
            pad_field("ts", fmt_ts_canon(ts_dt)),
        ]
    )


def build_leverage_canonical(
    session_id: str,
    market: str,
    leverage: int,
    if_flat: bool,
    nonce: int,
    ts_dt: datetime,
) -> str:
    return "\n".join(
        [
            "Daml-Perp-Leverage v=2",
            pad_field("sessionId", session_id),
            pad_field("market", market),
            pad_field("leverage", leverage),
            pad_field("ifFlat", "true" if if_flat else "false"),
            pad_field("nonce", nonce),
            pad_field("ts", fmt_ts_canon(ts_dt)),
        ]
    )


def build_order_canonical(
    *,
    session_id: str,
    market: str,
    side: str,
    order_type: str,
    size: str,
    price: str,
    tif: str,
    as_market: bool,
    reduce_only: bool,
    leverage: int | None,
    nonce: int,
    ts_dt: datetime,
) -> str:
    return "\n".join(
        [
            "Daml-Perp-Order v=3",
            pad_field("sessionId", session_id),
            pad_field("market", market),
            pad_field("side", side),
            pad_field("type", order_type),
            pad_field("size", fmt_decimal_10(size)),
            pad_field("price", fmt_decimal_10(price)),
            pad_field("tif", tif),
            pad_field("asMarket", "true" if as_market else "false"),
            pad_field("reduceOnly", "true" if reduce_only else "false"),
            pad_field("leverage", "" if leverage is None else str(leverage)),
            pad_field("tpTrigger", fmt_decimal_10("0")),
            pad_field("tpLimit", fmt_decimal_10("0")),
            pad_field("tpSize", fmt_decimal_10("0")),
            pad_field("slTrigger", fmt_decimal_10("0")),
            pad_field("slLimit", fmt_decimal_10("0")),
            pad_field("slSize", fmt_decimal_10("0")),
            pad_field("clientOrderId", ""),
            pad_field("nonce", nonce),
            pad_field("ts", fmt_ts_canon(ts_dt)),
        ]
    )


def infer_price_decimals(orderbook: dict[str, Any], market: str) -> int:
    """Infer tick precision from live orderbook bids/asks prices."""
    prices: list[str] = []
    for side_key in ("bids", "asks"):
        for lvl in (orderbook.get(side_key) or [])[:5]:
            p = str(lvl.get("price") or "")
            if p:
                prices.append(p)
    max_dec = 0
    for p in prices:
        if "." in p:
            frac = p.split(".", 1)[1].rstrip("0")
            if len(frac) > max_dec:
                max_dec = len(frac)
    if prices:
        return max(max_dec, DEFAULT_PRICE_DECIMALS.get(market, 2)) if max_dec > 0 else DEFAULT_PRICE_DECIMALS.get(market, 0)
    return DEFAULT_PRICE_DECIMALS.get(market, 2)


class TitanXApiError(RuntimeError):
    def __init__(self, status: int, message: str, code: str = ""):
        super().__init__(message)
        self.status = status
        self.code = code

    @property
    def is_dead_session(self) -> bool:
        return self.status in (401, 403) and (
            "session" in str(self).lower() or "session" in self.code.lower() or self.status == 401
        )


class TitanXClient:
    """Stateless-friendly HTTP client for testnet-api.titanx.cc with Ed25519 request signing."""

    def __init__(self, base_url: str = TITANX_API_BASE, timeout: float = 20.0):
        self.base_url = base_url.rstrip("/")
        self._http = httpx.Client(timeout=timeout)
        self._skew_ms = 0
        self._nonces: dict[str, int] = {}
        self.session_id: str = ""
        self.account_id: str = ""
        self.party: str = ""
        self.expires_at: str = ""
        self._priv_hex: str = ""
        self._priv_key: Ed25519PrivateKey | None = None

    def close(self) -> None:
        self._http.close()

    def __enter__(self) -> "TitanXClient":
        return self

    def __exit__(self, *args: Any) -> None:
        self.close()

    def _now_ms(self) -> int:
        return int(time.time() * 1000) + self._skew_ms

    def _now_dt(self) -> datetime:
        return datetime.fromtimestamp(self._now_ms() / 1000.0, tz=timezone.utc)

    def _next_nonce(self, bucket: str) -> int:
        now_ms = int(time.time() * 1000)
        prev = self._nonces.get(bucket, now_ms)
        nxt = max(prev + 1, now_ms)
        self._nonces[bucket] = nxt
        return nxt

    def _sync_clock(self, resp: httpx.Response, t0_ms: int, t1_ms: int) -> None:
        date_hdr = resp.headers.get("date")
        if not date_hdr:
            return
        try:
            from email.utils import parsedate_to_datetime

            srv_dt = parsedate_to_datetime(date_hdr)
            srv_ms = int(srv_dt.timestamp() * 1000)
            diff = srv_ms - ((t0_ms + t1_ms) // 2)
            if abs(diff) <= 172_800_000:
                self._skew_ms = 0 if abs(diff) < 5000 else diff
        except Exception:
            pass

    def load_session(self, bundle: dict[str, Any]) -> None:
        priv_hex = bundle["session_priv_hex"]
        self.session_id = bundle["session_id"]
        self.account_id = bundle.get("account_id", "")
        self.party = bundle.get("party", "")
        self.expires_at = bundle.get("expires_at", "")
        self._priv_hex = priv_hex
        self._priv_key = Ed25519PrivateKey.from_private_bytes(bytes.fromhex(priv_hex))

    def login_with_evm_key(self, private_key: str, expected_address: str) -> dict[str, Any]:
        acct = Account.from_key(private_key)
        if acct.address.lower() != expected_address.strip().lower():
            raise ValueError("Private key does not match submitted MetaMask address.")

        ch = self._raw_request("GET", "/v1/auth/challenge", signed=False)
        deployment = ch["deployment"]
        challenge = ch["challenge"]

        priv_hex, pub_hex = generate_ed25519_keypair()
        now_dt = self._now_dt()
        expiry_dt = now_dt + SESSION_DURATION
        user_nonce = int(time.time() * 1000) * USER_NONCE_SCALE

        message = build_session_auth_message(
            credential=acct.address.lower(),
            session_pub_hex=pub_hex,
            expiry_dt=expiry_dt,
            max_notional=DEFAULT_MAX_NOTIONAL,
            user_nonce=user_nonce,
            deployment=deployment,
            challenge=challenge,
        )
        sig_hex = Account.sign_message(encode_defunct(text=message), private_key).signature.hex()
        if sig_hex.startswith("0x"):
            sig_hex = sig_hex[2:]

        res = self._raw_request(
            "POST",
            "/v1/auth/session",
            json_body={
                "v": 3,
                "scheme": "evm",
                "message": message,
                "signature": sig_hex,
            },
            signed=False,
        )
        bundle = {
            "session_id": res["sessionId"],
            "session_priv_hex": priv_hex,
            "expires_at": res["expiresAt"],
            "account_id": res.get("accountId", ""),
            "party": res.get("party") or "",
        }
        self.load_session(bundle)
        return bundle

    def _sign_hex(self, canonical: str) -> str:
        if self._priv_key is None:
            raise RuntimeError("TitanX session key not loaded.")
        return self._priv_key.sign(canonical.encode("utf-8")).hex()

    def _raw_request(
        self,
        method: str,
        path: str,
        *,
        query_params: dict[str, Any] | None = None,
        json_body: dict[str, Any] | None = None,
        extra_headers: dict[str, str] | None = None,
        signed: bool = True,
    ) -> dict[str, Any]:
        query_str = ""
        if query_params:
            clean_items = [(k, str(v)) for k, v in query_params.items() if v is not None and str(v) != ""]
            if clean_items:
                query_str = urlencode(clean_items)

        url = f"{self.base_url}{path}" + (f"?{query_str}" if query_str else "")
        headers: dict[str, str] = {"Accept": "application/json"}
        body_bytes: bytes | None = None
        if json_body is not None:
            import json as _json

            body_text = _json.dumps(json_body, separators=(",", ":"))
            body_bytes = body_text.encode("utf-8")
            headers["Content-Type"] = "application/json"

        if extra_headers:
            headers.update(extra_headers)

        if signed:
            ts_canon = fmt_ts_canon(self._now_dt())
            req_nonce = self._next_nonce("request")
            canon = build_request_canonical(
                session_id=self.session_id,
                method=method,
                path=path,
                query=query_str,
                body_bytes=body_bytes,
                ts_canon=ts_canon,
                nonce=req_nonce,
                origin=self.base_url,
            )
            headers.update(
                {
                    "X-Session-Id": self.session_id,
                    "X-Request-Ts": ts_canon,
                    "X-Request-Nonce": str(req_nonce),
                    "X-Request-Sig": self._sign_hex(canon),
                }
            )

        t0 = int(time.time() * 1000)
        resp = self._http.request(method.upper(), url, headers=headers, content=body_bytes)
        t1 = int(time.time() * 1000)
        self._sync_clock(resp, t0, t1)

        if not resp.is_success:
            msg = f"{resp.status_code} {resp.reason_phrase} on {path}"
            code = ""
            try:
                err_json = resp.json()
                err_obj = err_json.get("error") if isinstance(err_json, dict) else None
                if isinstance(err_obj, dict):
                    code = str(err_obj.get("code") or "")
                    msg = str(err_obj.get("message") or code or msg)
            except Exception:
                pass
            raise TitanXApiError(resp.status_code, msg, code=code)
        return resp.json() if resp.content else {}

    # ---------- Public Endpoints ----------

    def get_exchange_status(self) -> dict[str, Any]:
        return self._raw_request("GET", "/v1/exchange/status", signed=False)

    def get_markets(self) -> list[dict[str, Any]]:
        return self._raw_request("GET", "/v1/markets", signed=False).get("markets", [])

    def get_orderbook(self, market: str) -> dict[str, Any]:
        return self._raw_request("GET", f"/v1/markets/{quote(market)}/orderbook", signed=False)

    def get_mark(self, market: str) -> dict[str, Any]:
        return self._raw_request("GET", f"/v1/markets/{quote(market)}/mark", signed=False)

    def check_referral_code(self, code: str) -> bool:
        try:
            res = self._raw_request("GET", f"/v1/referral/codes/{quote(code.upper())}", signed=False)
            return bool(res.get("valid"))
        except TitanXApiError:
            return False

    # ---------- Signed Private Read Endpoints ----------

    def get_me(self) -> dict[str, Any]:
        nonce = self._next_nonce("cancel")
        ts_dt = self._now_dt()
        canon = build_cancel_canonical(self.session_id, "ME", nonce, ts_dt)
        return self._raw_request(
            "GET",
            "/v1/me",
            query_params={"nonce": nonce, "ts": fmt_ts_iso(ts_dt)},
            extra_headers={"X-Session-Sig": self._sign_hex(canon)},
        )

    def get_referral(self) -> dict[str, Any]:
        nonce = self._next_nonce("cancel")
        ts_dt = self._now_dt()
        canon = build_cancel_canonical(self.session_id, "REFERRAL", nonce, ts_dt)
        return self._raw_request(
            "GET",
            "/v1/me/referral",
            query_params={"nonce": nonce, "ts": fmt_ts_iso(ts_dt)},
            extra_headers={"X-Session-Sig": self._sign_hex(canon)},
        )

    def bind_referral(self, code: str) -> dict[str, Any]:
        clean = extract_referral_code(code)
        nonce = self._next_nonce("referralBind")
        ts_dt = self._now_dt()
        canon = build_referral_bind_canonical(self.session_id, clean, nonce, ts_dt)
        return self._raw_request(
            "POST",
            "/v1/me/referral/bind",
            json_body={"code": clean, "nonce": nonce, "ts": fmt_ts_iso(ts_dt)},
            extra_headers={"X-Session-Sig": self._sign_hex(canon)},
        )

    def get_account(self) -> dict[str, Any]:
        return self._raw_request("GET", "/v1/me/account")

    def get_positions(self) -> list[dict[str, Any]]:
        return self._raw_request("GET", "/v1/me/positions").get("items", [])

    def get_sizing(self, market: str, price: str) -> dict[str, Any]:
        return self._raw_request("GET", "/v1/me/sizing", query_params={"market": market, "price": price})

    def get_points(self) -> dict[str, Any]:
        return self._raw_request("GET", "/v1/me/points")

    def get_points_weekly(self) -> dict[str, Any]:
        return self._raw_request("GET", "/v1/me/points/weekly")

    def get_volume(self, window: str = "all", grain: str = "day") -> dict[str, Any]:
        return self._raw_request("GET", "/v1/me/volume", query_params={"window": window, "grain": grain})

    def get_daily_pnl(self, from_day: str, to_day: str) -> dict[str, Any]:
        return self._raw_request(
            "GET",
            "/v1/me/pnl/daily",
            query_params={"from": from_day, "to": to_day, "tz": "UTC"},
        )

    # ---------- Signed Trading Write Endpoints ----------

    def set_leverage(self, market: str, leverage: int, *, if_flat: bool = False) -> dict[str, Any]:
        nonce = self._next_nonce("leverage")
        ts_dt = self._now_dt()
        canon = build_leverage_canonical(self.session_id, market, leverage, if_flat, nonce, ts_dt)
        return self._raw_request(
            "PUT",
            f"/v1/me/leverage/{quote(market)}",
            json_body={
                "v": 2,
                "ifFlat": if_flat,
                "market": market,
                "leverage": int(leverage),
                "nonce": nonce,
                "ts": fmt_ts_iso(ts_dt),
            },
            extra_headers={"X-Session-Sig": self._sign_hex(canon)},
        )

    def place_order(
        self,
        *,
        market: str,
        side: str,
        size: str,
        price: str,
        order_type: str = "limit",
        tif: str = "ioc",
        as_market: bool = True,
        reduce_only: bool = False,
        leverage: int | None = None,
    ) -> dict[str, Any]:
        nonce = self._next_nonce("order")
        ts_dt = self._now_dt()
        canon = build_order_canonical(
            session_id=self.session_id,
            market=market,
            side=side,
            order_type=order_type,
            size=size,
            price=price,
            tif=tif,
            as_market=as_market,
            reduce_only=reduce_only,
            leverage=leverage,
            nonce=nonce,
            ts_dt=ts_dt,
        )
        body: dict[str, Any] = {
            "v": 3,
            "market": market,
            "side": side,
            "type": order_type,
            "size": str(size),
            "price": str(price),
            "tif": tif,
        }
        if reduce_only:
            body["reduceOnly"] = True
        if as_market:
            body["asMarket"] = True
        if leverage is not None:
            body["leverage"] = int(leverage)
        body["nonce"] = nonce
        body["ts"] = fmt_ts_iso(ts_dt)

        return self._raw_request(
            "POST",
            "/v1/orders",
            json_body=body,
            extra_headers={"X-Session-Sig": self._sign_hex(canon)},
        )

    # ---------- Snapshot & Automated Helpers ----------

    def fetch_account_snapshot(self) -> dict[str, Any]:
        today_str = datetime.now(timezone.utc).strftime("%Y-%m-%d")
        acct = self.get_account()
        vol = self.get_volume(window="all", grain="day")
        pts = self.get_points()
        pnl = self.get_daily_pnl(today_str, today_str)

        today_vol = 0.0
        has_today_vol = False
        for item in vol.get("items") or []:
            if str(item.get("ts") or "").startswith(today_str):
                today_vol += float(item.get("volume") or 0)
                has_today_vol = True

        today_pnl = 0.0
        for item in pnl.get("items") or []:
            if item.get("day") == today_str:
                today_pnl += float(item.get("net") or 0)

        return {
            "balance_usdcx": round(float(acct.get("available") or acct.get("balance") or 0), 4),
            "account_value_usdcx": round(float(acct.get("accountValue") or 0), 4),
            "open_positions_count": len(acct.get("positions") or []),
            "daily_volume": round(today_vol, 2),
            "daily_volume_is_today": has_today_vol,
            "total_volume": round(float(vol.get("total") or 0), 2),
            "points_total": float(pts.get("total") or 0),
            "website_rank": pts.get("rank"),
            "daily_pnl": round(today_pnl, 4),
            "needs_onboard": False,
        }


def ensure_wallet_session(
    client: TitanXClient,
    private_key: str,
    expected_address: str,
    cached_bundle: dict[str, Any] | None = None,
    referral_code: str = "",
) -> tuple[dict[str, Any], dict[str, Any]]:
    """Authenticate (reusing cached session if valid), bind referral if needed, and verify party."""
    fresh_login = False
    bundle = cached_bundle
    if bundle:
        client.load_session(bundle)
        try:
            me = client.get_me()
            if me.get("user") and not bundle.get("party"):
                bundle["party"] = me["user"]
        except TitanXApiError as exc:
            if not exc.is_dead_session:
                raise
            bundle = None

    if not bundle:
        bundle = client.login_with_evm_key(private_key, expected_address)
        fresh_login = True

    if not bundle.get("party"):
        return bundle, {
            "fresh_login": fresh_login,
            "needs_onboard": True,
            "referrer_bound": False,
            "code_used": "",
            "own_referral_code": "",
        }

    ref_info = client.get_referral()
    ref_state = ref_info.get("referrer") or {}
    bound = bool(ref_state.get("bound", False))
    code_used = str(ref_state.get("codeUsed") or "")
    own_code = str(ref_info.get("code") or "")
    newly_bound = False

    if not bound and referral_code:
        target_code = extract_referral_code(referral_code)
        if target_code and target_code != own_code.lower():
            if client.check_referral_code(target_code):
                bind_res = client.bind_referral(target_code)
                bound = True
                code_used = str(bind_res.get("codeUsed") or target_code)
                newly_bound = True

    bundle["referrer_bound"] = bound
    bundle["code_used"] = code_used
    bundle["own_referral_code"] = own_code
    return bundle, {
        "fresh_login": fresh_login,
        "needs_onboard": False,
        "referrer_bound": bound,
        "code_used": code_used,
        "own_referral_code": own_code,
        "newly_bound": newly_bound,
    }


def _buffered_ioc_price(
    orderbook: dict[str, Any],
    market: str,
    side: str,
    slippage_bps: int,
) -> tuple[str, float]:
    """Compute a slippage-buffered IOC limit price and reference mid/top price."""
    bids = orderbook.get("bids") or []
    asks = orderbook.get("asks") or []
    best_bid = float(bids[0]["price"]) if bids else 0.0
    best_ask = float(asks[0]["price"]) if asks else 0.0
    if best_bid <= 0 or best_ask <= 0:
        raise ValueError(f"Empty orderbook on {market}; cannot price IOC order safely.")
    decimals = infer_price_decimals(orderbook, market)
    factor = Decimal(slippage_bps) / Decimal(10_000)
    if side == "buy":
        raw = Decimal(str(best_ask)) * (Decimal("1") + factor)
        return floor_decimal_str(raw, decimals), best_ask
    raw = Decimal(str(best_bid)) * (Decimal("1") - factor)
    return floor_decimal_str(raw, decimals), best_bid


def close_market_position(
    client: TitanXClient,
    market: str,
    sz_decimals: int,
    *,
    slippage_bps: int = 80,
) -> dict[str, Any] | None:
    """Close any open position in `market` cleanly using reduceOnly IOC."""
    positions = client.get_positions()
    pos = next((p for p in positions if p.get("market") == market and abs(float(p.get("size") or 0)) > 0), None)
    if not pos:
        return None

    signed_size = float(pos["size"])
    close_side = "buy" if signed_size < 0 else "sell"
    close_size_str = floor_decimal_str(abs(signed_size), sz_decimals)
    if Decimal(close_size_str) <= 0:
        return None

    ob = client.get_orderbook(market)
    close_price, _ = _buffered_ioc_price(ob, market, close_side, slippage_bps)
    res = client.place_order(
        market=market,
        side=close_side,
        size=close_size_str,
        price=close_price,
        tif="ioc",
        as_market=True,
        reduce_only=True,
    )
    filled = float(res.get("filledSize") or 0)
    avg_p = float(res.get("avgPrice") or 0)
    return {
        "market": market,
        "side": close_side,
        "size": close_size_str,
        "price": close_price,
        "order_id": str(res.get("orderId") or ""),
        "filled_size": filled,
        "avg_price": avg_p,
        "fee_usdcx": float(res.get("fee") or 0),
        "volume_usdcx": round(filled * avg_p, 2),
    }


def run_wallet_trade_cycle(
    client: TitanXClient,
    *,
    markets: list[str],
    min_leverage: int,
    max_leverage: int,
    size_pct_min: float,
    size_pct_max: float,
    min_hold_sec: float,
    max_hold_sec: float,
    trades_count: int,
    daily_volume_target: float,
    min_balance_usdcx: float,
    slippage_bps: int = 80,
) -> Iterator[dict[str, Any]]:
    """Execute randomized open/hold/close round-trips for one logged-in TitanX wallet."""
    ex_status = client.get_exchange_status()
    if ex_status.get("trading", {}).get("exchangeHalted"):
        raise RuntimeError("TitanX exchange trading is currently halted.")

    market_states = ex_status.get("trading", {}).get("markets", {})
    market_specs = {m["market"]: m for m in client.get_markets()}

    active_markets = [
        m
        for m in markets
        if m in market_specs
        and market_specs[m].get("state") == "open"
        and market_states.get(m, {}).get("state", "open") == "open"
    ]
    if not active_markets:
        raise RuntimeError("No selected TitanX markets are currently open.")

    # Safety: flatten any leftover open positions before starting new trades
    for pos in client.get_positions():
        pmkt = pos.get("market")
        if pmkt and pmkt in market_specs and abs(float(pos.get("size") or 0)) > 0:
            sz_dec = int(market_specs[pmkt].get("szDecimals") or 0)
            closed = close_market_position(client, pmkt, sz_dec, slippage_bps=slippage_bps)
            if closed:
                yield {"event": "cleanup_close", **closed}

    snap = client.fetch_account_snapshot()
    cum_today_vol = float(snap["daily_volume"])

    for round_idx in range(1, trades_count + 1):
        acct = client.get_account()
        available = float(acct.get("available") or 0)
        if available < min_balance_usdcx:
            yield {
                "event": "stopped",
                "reason": f"Available balance {available:.2f} USDCX below floor {min_balance_usdcx:.2f}",
            }
            break
        if daily_volume_target > 0 and cum_today_vol >= daily_volume_target:
            yield {
                "event": "stopped",
                "reason": f"Daily volume target ${daily_volume_target:,.2f} reached (${cum_today_vol:,.2f})",
            }
            break

        mkt = random.choice(active_markets)
        spec = market_specs[mkt]
        sz_dec = int(spec.get("szDecimals") or 0)
        min_notional = float(spec.get("minNotional") or 10)
        mkt_max_lev = int(spec.get("maxLeverage") or 5)

        lev_low = max(1, min(min_leverage, mkt_max_lev))
        lev_high = max(lev_low, min(max_leverage, mkt_max_lev))
        chosen_lev = random.randint(lev_low, lev_high)
        side = random.choice(("buy", "sell"))

        # Update leverage so /v1/me/sizing computes maxBuySize / maxSellSize at chosen_lev
        client.set_leverage(mkt, chosen_lev, if_flat=False)

        ob = client.get_orderbook(mkt)
        open_price, ref_price = _buffered_ioc_price(ob, mkt, side, slippage_bps)
        sizing = client.get_sizing(mkt, open_price)
        raw_max_size = Decimal(str(sizing["maxBuySize"] if side == "buy" else sizing["maxSellSize"]))

        util_pct = Decimal(str(round(random.uniform(size_pct_min, size_pct_max), 2))) / Decimal("100")
        size_str = floor_decimal_str(raw_max_size * util_pct, sz_dec)
        notional_est = float(size_str) * ref_price
        if float(size_str) <= 0 or notional_est < min_notional:
            yield {
                "event": "stopped",
                "reason": f"Computed size {size_str} on {mkt} below min notional (${min_notional:.2f})",
            }
            break

        open_res = client.place_order(
            market=mkt,
            side=side,
            size=size_str,
            price=open_price,
            tif="ioc",
            as_market=True,
            reduce_only=False,
            leverage=chosen_lev,
        )
        open_filled = float(open_res.get("filledSize") or 0)
        open_avg = float(open_res.get("avgPrice") or ref_price)
        open_fee = float(open_res.get("fee") or 0)
        open_vol = round(open_filled * open_avg, 2)
        cum_today_vol += open_vol

        yield {
            "event": "trade_open",
            "round": round_idx,
            "market": mkt,
            "side": side,
            "leverage": chosen_lev,
            "size": size_str,
            "price": open_price,
            "filled_size": open_filled,
            "avg_price": open_avg,
            "fee_usdcx": open_fee,
            "volume_usdcx": open_vol,
            "order_id": str(open_res.get("orderId") or ""),
        }

        if open_filled <= 0:
            continue

        hold_sec = round(random.uniform(min_hold_sec, max_hold_sec), 1)
        yield {"event": "holding", "round": round_idx, "market": mkt, "hold_sec": hold_sec}
        if hold_sec > 0:
            time.sleep(hold_sec)

        closed = close_market_position(client, mkt, sz_dec, slippage_bps=slippage_bps)
        if closed:
            cum_today_vol += closed["volume_usdcx"]
            # Check if tiny residual remains and flatten once more if needed
            rem_positions = client.get_positions()
            rem = next((p for p in rem_positions if p.get("market") == mkt and abs(float(p.get("size") or 0)) > 0), None)
            if rem:
                extra = close_market_position(client, mkt, sz_dec, slippage_bps=slippage_bps * 2)
                if extra:
                    cum_today_vol += extra["volume_usdcx"]
                    closed["volume_usdcx"] = round(closed["volume_usdcx"] + extra["volume_usdcx"], 2)
                    closed["fee_usdcx"] = closed["fee_usdcx"] + extra["fee_usdcx"]
                    closed["filled_size"] = closed["filled_size"] + extra["filled_size"]

            yield {"event": "trade_close", "round": round_idx, **closed}
