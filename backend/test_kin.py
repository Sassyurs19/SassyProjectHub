"""Offline tests for Kin ID adapter, encrypted token storage, and 6-hour auto-mint cron."""

from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from unittest import TestCase
from unittest.mock import patch

from adapters import kin
import main
import store


class KinIdTests(TestCase):
    def test_parse_stats_and_auth_headers(self):
        parsed = kin.parse_kin_stats(
            {"data": {"balance": 124.5, "mining_rate": 2.25, "isMining": True}}
        )
        self.assertEqual(parsed["balance"], 124.5)
        self.assertEqual(parsed["mining_rate"], 2.25)
        self.assertTrue(parsed["is_mining"])

        h_bearer = kin._auth_headers("eyJhbGciOiJIUzI1NiJ9.abc.def")
        self.assertEqual(h_bearer["Authorization"], "Bearer eyJhbGciOiJIUzI1NiJ9.abc.def")
        self.assertNotIn("Cookie", h_bearer)

        h_cookie = kin._auth_headers("better-auth.session_token=xyz123")
        self.assertEqual(h_cookie["Cookie"], "better-auth.session_token=xyz123")
        self.assertNotIn("Authorization", h_cookie)

    def test_auto_mint_6h_cycle_transitions(self):
        now = datetime.now(timezone.utc)
        seven_hours_ago = (now - timedelta(hours=7)).isoformat()
        two_hours_ago = (now - timedelta(hours=2)).isoformat()

        users = [
            # Idle & past 6h -> should start mining
            {"uid": "u_start", "state": {"has_kin_session": True, "auto_mint_enabled": True, "is_miner_active": False, "last_mined_at": seven_hours_ago}},
            # Mining & past 6h -> should share/stop mining
            {"uid": "u_stop", "state": {"has_kin_session": True, "auto_mint_enabled": True, "is_miner_active": True, "last_mined_at": seven_hours_ago}},
            # Mining & only 2h elapsed -> should skip
            {"uid": "u_wait", "state": {"has_kin_session": True, "auto_mint_enabled": True, "is_miner_active": True, "last_mined_at": two_hours_ago}},
            # Token throws 401 -> failed gracefully without stopping batch
            {"uid": "u_err", "state": {"has_kin_session": True, "auto_mint_enabled": True, "is_miner_active": False, "last_mined_at": seven_hours_ago}},
        ]

        def fake_start(tok):
            if tok == "tok-u_err":
                raise kin.KinApiError("expired", status_code=401)
            return {"ok": True}

        with (
            patch.object(main, "settings", SimpleNamespace(cron_secret="sec")),
            patch.object(main, "list_linked_kin_users", return_value=users),
            patch.object(main, "get_decrypted_kin_token", side_effect=lambda uid: f"tok-{uid}"),
            patch.object(main, "update_kin_state") as upd,
            patch.object(main, "record_kin_history") as hist,
            patch.object(kin, "start_mining", side_effect=fake_start) as m_start,
            patch.object(kin, "share_mining", return_value={"ok": True}) as m_share,
            patch.object(kin, "get_stats", return_value={"balance": 42.0, "mining_rate": 1.5, "source": "/api/kind/stats"}),
        ):
            res = main.api_cron_kin_auto_mint(x_cron_secret="sec")

        self.assertEqual(res["started"], 1)
        self.assertEqual(res["stopped"], 1)
        self.assertEqual(res["skipped"], 1)
        self.assertEqual(res["failed"], 1)
        self.assertEqual(m_start.call_count, 2)
        self.assertEqual(m_share.call_count, 1)
        self.assertEqual(hist.call_count, 3)
        # Ensure decrypted tokens never leak in API response
        self.assertNotIn("tok-u_start", str(res))
        self.assertTrue(upd.called)

    def test_status_never_returns_encrypted_token(self):
        fake_state = {
            "has_kin_session": True,
            "encrypted_kin_session_token": "SUPER_SECRET_CIPHERTEXT",
            "kin_account_label": "user@example.com",
            "current_balance": 12.5,
            "mining_rate_per_hr": 2.0,
            "is_miner_active": True,
            "last_mined_at": datetime.now(timezone.utc).isoformat(),
            "auto_mint_enabled": True,
            "last_error": "",
        }
        user = SimpleNamespace(uid="u1", email="u1@example.com", name="Test")
        with (
            patch.object(main, "touch_user_and_seed_defaults"),
            patch.object(main, "get_kin_state", return_value=fake_state),
        ):
            out = main.api_kin_status(refresh=False, user=user)
        self.assertTrue(out["linked"])
        self.assertTrue(out["isMining"])
        self.assertEqual(out["balance"], 12.5)
        self.assertNotIn("SUPER_SECRET_CIPHERTEXT", str(out))
        self.assertNotIn("encrypted_kin_session_token", out)
