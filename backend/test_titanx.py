"""Offline unit and integration tests for Titan X Testnet adapter and project isolation."""

from datetime import datetime, timezone
import json
from unittest import TestCase
from unittest.mock import MagicMock, patch

from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PublicKey
from eth_account import Account
from eth_account.messages import encode_defunct
import httpx

from adapters import titanx
import main
import store


class TitanXProtocolTests(TestCase):
    def test_canonical_helpers(self):
        self.assertEqual(titanx.fmt_decimal_10("49162"), "49162.0000000000")
        self.assertEqual(titanx.fmt_decimal_10("001582.9"), "1582.9000000000")
        self.assertEqual(titanx.fmt_decimal_10("-0.00"), "0.0000000000")
        self.assertEqual(
            titanx.fmt_ts_canon(datetime(2026, 12, 24, 13, 48, 23, 420000, tzinfo=timezone.utc)),
            "2026-12-24T13:48:23.42Z",
        )
        self.assertEqual(
            titanx.fmt_ts_canon(datetime(2026, 12, 24, 13, 48, 23, 0, tzinfo=timezone.utc)),
            "2026-12-24T13:48:23Z",
        )
        self.assertEqual(
            titanx.sort_query_string("?ts=2026&nonce=123"),
            "nonce=123&ts=2026",
        )
        self.assertEqual(titanx.floor_decimal_str("1.280239", 5), "1.28023")
        self.assertEqual(titanx.floor_decimal_str("1234.9", 0), "1234")

    def test_verified_har_session_and_order_signatures(self):
        pub_hex = "755e4998389a7abf01e8ccfd902d324e1c15161896a753051f8bd6d227efb9db"
        pk = Ed25519PublicKey.from_public_bytes(bytes.fromhex(pub_hex))
        session_id = "63fc8b17e5d778c549a76ae3a82fb32db620ff16eb37662d68921015e549d543"

        # Entry 129 POST /v1/orders canonical check against real HAR signature
        body_129 = (
            '{"v":3,"market":"ETH-USDCX","side":"buy","type":"limit","size":"62.9856",'
            '"price":"1582.9","tif":"ioc","asMarket":true,"leverage":15,'
            '"nonce":1798120208072,"ts":"2026-12-24T13:50:08.072Z"}'
        ).encode("utf-8")
        req_canon = titanx.build_request_canonical(
            session_id=session_id,
            method="POST",
            path="/v1/orders",
            query="",
            body_bytes=body_129,
            ts_canon="2026-12-24T13:50:08.073Z",
            nonce=1798120208073,
        )
        pk.verify(
            bytes.fromhex(
                "0824ab6959d7cd3fc39d1431300dd3c2ba1385a797d85bc68aba55b7785e030b"
                "621480f1ab4682e9a626b8fa84c5ea110530c58af98ac09dacb83d80e98be30f"
            ),
            req_canon.encode("utf-8"),
        )
        order_canon = titanx.build_order_canonical(
            session_id=session_id,
            market="ETH-USDCX",
            side="buy",
            order_type="limit",
            size="62.9856",
            price="1582.9",
            tif="ioc",
            as_market=True,
            reduce_only=False,
            leverage=15,
            nonce=1798120208072,
            ts_dt=datetime(2026, 12, 24, 13, 50, 8, 72000, tzinfo=timezone.utc),
        )
        pk.verify(
            bytes.fromhex(
                "ca90a928b866cd4a756b174e33abcabc113fdf3edcc260d3e82ac044ffdb70c4"
                "34134b365d848d6beae3f9323c3cb086cbc8f918e97d089199de652134973e02"
            ),
            order_canon.encode("utf-8"),
        )

    def test_mocked_login_and_trade_cycle(self):
        wallet = Account.create()
        calls: list[tuple[str, str, dict | None]] = []
        state = {"open_size": 0.0, "vol": 0.0}

        def handler(request: httpx.Request) -> httpx.Response:
            path = request.url.path
            body = json.loads(request.content.decode()) if request.content else None
            calls.append((request.method, path, body))

            if path == "/v1/auth/challenge":
                return httpx.Response(200, json={"deployment": "titan-testnet", "challenge": "a" * 64})
            if path == "/v1/auth/session":
                recovered = Account.recover_message(
                    encode_defunct(text=body["message"]),
                    signature=bytes.fromhex(body["signature"]),
                )
                self.assertEqual(recovered.lower(), wallet.address.lower())
                return httpx.Response(
                    200,
                    json={
                        "sessionId": "b" * 64,
                        "expiresAt": "2026-12-31T13:38:18.727Z",
                        "accountId": "acct-test",
                        "scope": "full",
                        "party": "party-test::123",
                    },
                )
            if path == "/v1/exchange/status":
                return httpx.Response(
                    200,
                    json={"trading": {"exchangeHalted": False, "markets": {"ETH-USDCX": {"state": "open"}}}},
                )
            if path == "/v1/markets":
                return httpx.Response(
                    200,
                    json={
                        "markets": [
                            {
                                "market": "ETH-USDCX",
                                "szDecimals": 4,
                                "minNotional": "10.0",
                                "maxLeverage": 15,
                                "state": "open",
                            }
                        ]
                    },
                )
            if path == "/v1/markets/ETH-USDCX/orderbook":
                return httpx.Response(
                    200,
                    json={
                        "market": "ETH-USDCX",
                        "bids": [{"price": "1567.8000", "size": "10"}],
                        "asks": [{"price": "1568.1000", "size": "10"}],
                    },
                )
            if path == "/v1/me/leverage/ETH-USDCX":
                return httpx.Response(200, json={"ok": True, "market": "ETH-USDCX", "leverage": body["leverage"]})
            if path == "/v1/me/sizing":
                return httpx.Response(
                    200,
                    json={
                        "market": "ETH-USDCX",
                        "leverage": 10,
                        "maxBuySize": "50.0",
                        "maxSellSize": "50.0",
                        "availableToTrade": "10000.0",
                    },
                )
            if path == "/v1/orders":
                sz = float(body["size"])
                if body.get("reduceOnly"):
                    state["open_size"] = 0.0
                else:
                    state["open_size"] = sz if body["side"] == "buy" else -sz
                state["vol"] += sz * 1568.0
                return httpx.Response(
                    200,
                    json={
                        "ok": True,
                        "orderId": "ord-1",
                        "filledSize": str(sz),
                        "avgPrice": "1568.0",
                        "fee": "1.2",
                    },
                )
            if path == "/v1/me/positions":
                items = (
                    [{"market": "ETH-USDCX", "size": str(state["open_size"])}]
                    if abs(state["open_size"]) > 0
                    else []
                )
                return httpx.Response(200, json={"items": items})
            if path == "/v1/me/account":
                return httpx.Response(
                    200, json={"available": "9990.0", "accountValue": "9990.0", "positions": []}
                )
            if path == "/v1/me/volume":
                today = datetime.now(timezone.utc).strftime("%Y-%m-%d")
                return httpx.Response(
                    200,
                    json={"total": str(state["vol"]), "items": [{"ts": f"{today}T00:00:00Z", "volume": str(state["vol"])}]},
                )
            if path == "/v1/me/points":
                return httpx.Response(200, json={"total": "250.0", "rank": 10})
            if path == "/v1/me/pnl/daily":
                return httpx.Response(200, json={"items": []})
            raise AssertionError(f"Unexpected call {request.method} {path}")

        client = titanx.TitanXClient()
        client._http = httpx.Client(transport=httpx.MockTransport(handler))
        try:
            bundle, meta = titanx.ensure_wallet_session(
                client,
                wallet.key.hex(),
                wallet.address,
            )
            self.assertTrue(meta["fresh_login"])
            self.assertEqual(bundle["party"], "party-test::123")

            events = list(
                titanx.run_wallet_trade_cycle(
                    client,
                    markets=["ETH-USDCX"],
                    min_leverage=5,
                    max_leverage=10,
                    size_pct_min=90.0,
                    size_pct_max=95.0,
                    min_hold_sec=0.0,
                    max_hold_sec=0.0,
                    trades_count=1,
                    daily_volume_target=0.0,
                    min_balance_usdcx=10.0,
                )
            )
            etypes = [e["event"] for e in events]
            self.assertEqual(etypes, ["trade_open", "holding", "trade_close"])
            self.assertEqual(state["open_size"], 0.0)
        finally:
            client.close()

    def test_missing_party_raises_value_error(self):
        wallet = Account.create()

        def handler(request: httpx.Request) -> httpx.Response:
            path = request.url.path
            if path == "/v1/auth/challenge":
                return httpx.Response(200, json={"deployment": "titan-testnet", "challenge": "c" * 64})
            if path == "/v1/auth/session":
                return httpx.Response(
                    200,
                    json={
                        "sessionId": "d" * 64,
                        "expiresAt": "2026-12-31T13:38:18.727Z",
                        "accountId": "acct-noparty",
                        "scope": "full",
                        "party": "",
                    },
                )
            raise AssertionError(f"Unexpected call {request.method} {path}")

        client = titanx.TitanXClient()
        client._http = httpx.Client(transport=httpx.MockTransport(handler))
        try:
            with self.assertRaises(ValueError) as ctx:
                titanx.ensure_wallet_session(client, wallet.key.hex(), wallet.address)
            self.assertIn("no active TitanX account party", str(ctx.exception))
        finally:
            client.close()

    def test_cloudflare_403_flag_and_batch_fail_fast(self):
        wallet = Account.create()

        def cf_handler(_request: httpx.Request) -> httpx.Response:
            return httpx.Response(
                403,
                headers={"server": "cloudflare", "content-type": "text/html"},
                text="<html><head><title>Attention Required! | Cloudflare</title></head></html>",
            )

        client = titanx.TitanXClient()
        client._http = httpx.Client(transport=httpx.MockTransport(cf_handler))
        try:
            with self.assertRaises(titanx.TitanXApiError) as ctx:
                client.login_with_evm_key(wallet.key.hex(), wallet.address)
            self.assertEqual(ctx.exception.status, 403)
            self.assertTrue(ctx.exception.is_cloudflare)
            self.assertFalse(ctx.exception.is_dead_session)
        finally:
            client.close()

        accounts = [
            {"id": "p1", "profile_name": "Wallet 01", "metamask_address": "0x1", "has_private_key": True},
            {"id": "p2", "profile_name": "Wallet 02", "metamask_address": "0x2", "has_private_key": True},
        ]
        with patch.object(
            main,
            "_require_titanx_workspace",
            return_value={"project": {"name": "Titan X Testnet", "adapter": "titanx"}, "accounts": accounts},
        ), patch.object(
            main,
            "_login_and_prepare_titanx",
            side_effect=titanx.TitanXApiError(403, "403 Forbidden (Cloudflare WAF)", is_cloudflare=True),
        ) as mock_login:
            events = list(
                main._execute_titanx_login_sync(
                    "uid1",
                    "titanx",
                    main.TitanXLoginRequest(),
                )
            )
        mock_login.assert_called_once()
        types = [e["type"] for e in events]
        self.assertEqual(types, ["start", "progress", "error", "done"])
        self.assertIn("Cloudflare WAF", events[2]["detail"])
        self.assertEqual(events[3]["failed"], 1)


class ProjectIsolationTests(TestCase):
    @patch.object(store, "get_firestore_client")
    def test_seed_creates_both_projects_and_enrolls_titanx(self, client):
        db = MagicMock()
        client.return_value = db
        uref = db.collection.return_value.document.return_value

        fourd_ref = MagicMock()
        fourd_ref.get.return_value.exists = True
        titanx_ref = MagicMock()
        titanx_ref.get.return_value.exists = False

        titanx_accts = MagicMock()
        titanx_accts.stream.return_value = []
        titanx_ref.collection.return_value = titanx_accts

        projects_coll = MagicMock()
        kin_ref = MagicMock()
        kin_ref.get.return_value.exists = False
        projects_coll.document.side_effect = {"4dlabs": fourd_ref, "titanx": titanx_ref, "kin-id": kin_ref}.__getitem__

        p1 = MagicMock(id="chrome_1")
        profiles_coll = MagicMock()
        profiles_coll.stream.return_value = [p1]

        uref.collection.side_effect = {"projects": projects_coll, "profiles": profiles_coll}.__getitem__

        store.touch_user_and_seed_defaults("uid1", "u@gmail.com", "User")
        titanx_ref.set.assert_called_once()
        seeded = titanx_ref.set.call_args.args[0]
        self.assertEqual(seeded["slug"], "titanx")
        self.assertEqual(seeded["adapter"], "titanx")
        self.assertFalse(seeded["reminder_enabled"])
        db.batch.return_value.set.assert_called_once()
        db.batch.return_value.commit.assert_called_once()
