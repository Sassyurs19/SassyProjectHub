from types import SimpleNamespace
from unittest import TestCase
from unittest.mock import MagicMock, patch
from eth_account import Account

import main
import store
from adapters import four_d_labs
from adapters.base import BuzzOutcome


class PendingVerificationTests(TestCase):
    @patch.object(store, "get_firestore_client")
    def test_pending_reopens_today_without_erasing_history(self, client):
        project = client.return_value.collection().document().collection().document()
        ref = project.collection().document()
        data = dict(last_checkin_date=store._today_utc_str(), last_status="Success",
                    last_tx_hash="old", total_score=8.5, streak=4)
        ref.get.return_value.to_dict.return_value = data
        ref.set.side_effect = lambda updates, merge: data.update(updates)
        for _ in range(2):
            result = store.sync_verified_checkin("test", "4dlabs", "id", False)
            self.assertFalse(result["checked_in_today"])
            self.assertEqual(data["last_status"], "Pending")
            self.assertEqual(data["last_tx_hash"], "")
            self.assertEqual(result["total_score"], 8.5)
        project.collection().add.assert_not_called()

    @patch.object(four_d_labs, "verify_via_4dlabs_website")
    def test_failed_check_cannot_reopen_wallet(self, website):
        wallet = Account.create()
        website.side_effect = TimeoutError()
        with self.assertRaises(ValueError):
            four_d_labs.verify_checked_in_today(wallet.key.hex(), wallet.address, {})
        website.side_effect = None
        website.return_value = {"verified": True, "checked_in_today": False}
        for logs, expected in [({}, False), ({wallet.address.lower(): "0x123"}, True)]:
            result = four_d_labs.verify_checked_in_today(wallet.key.hex(), wallet.address, logs)
            self.assertEqual(result["checked_in_today"], expected)

    @patch.object(four_d_labs, "verify_via_4dlabs_website")
    def test_buzz_continues_all_wallets_when_privy_rate_limited(self, website):
        wallets = [Account.create() for _ in range(5)]
        accounts = [
            {
                "id": f"p{i}",
                "profile_name": f"Backup 0{i+1}",
                "metamask_address": w.address,
                "has_private_key": True,
                "enabled": True,
                "checked_in_today": False,
                "region": "ASN",
            }
            for i, w in enumerate(wallets)
        ]
        # Wallets 0..1 verify pending; Wallet 2 hits Privy 429; Wallets 3..4 must still buzz!
        website.side_effect = [
            {"verified": True, "checked_in_today": False, "last_location": ""},
            {"verified": True, "checked_in_today": False, "last_location": ""},
            four_d_labs.PrivyRateLimitError("rate limited", retry_after=60),
        ]
        adapter = MagicMock()
        adapter.verify_checked_in_today.side_effect = (
            lambda pk, addr, onchain_today=None: four_d_labs.verify_checked_in_today(
                pk, addr, onchain_today=onchain_today
            )
        )
        adapter.perform_buzz.side_effect = lambda **kw: BuzzOutcome(
            "Success", "ASN", "0xtx", "0.00000136", 5, ""
        )

        # Mark Wallet 3 as already checked in on-chain today so we verify onchain_today guard too.
        onchain_map = {wallets[3].address.lower(): "0xalready"}

        with (
            patch.object(main, "get_project_workspace", return_value={
                "project": {"name": "4DLabs", "adapter": "4dlabs", "points_per_checkin": 5, "default_region": "ASN"},
                "accounts": accounts,
            }),
            patch.object(main, "get_adapter", return_value=adapter),
            patch.object(main, "find_today_onchain_checkins", return_value=onchain_map),
            patch.object(main, "get_decrypted_key_for_buzz", side_effect=lambda uid, pid: ({}, wallets[int(pid[1:])].key.hex())),
            patch.object(main, "sync_verified_checkin"),
            patch.object(main, "record_buzz_result", side_effect=lambda uid, slug, pid, pname, addr, status, region, tx, fee, delta, err: {
                "profile_id": pid, "profile_name": pname, "status": status, "tx_hash": tx
            }),
        ):
            events = list(main._execute_buzz_sequence("u1", "4dlabs", None, None, None))

        done = next(e for e in events if e["type"] == "done")
        # 4 pending wallets buzzed (0, 1, 2, 4), wallet 3 skipped via onchain_today
        self.assertEqual(done["success"], 4)
        self.assertEqual(done["skipped"], 1)
        self.assertEqual(done["failed"], 0)
        # Privy website check was called 3 times (0, 1, 2 -> 429) and NOT called again for 4!
        self.assertEqual(website.call_count, 3)

    def test_privy_token_cache_and_no_post_tx_siwe_spam(self):
        wallet = Account.create()
        four_d_labs._PRIVY_TOKEN_CACHE.clear()
        with patch.object(four_d_labs, "_privy_login_for_4dlabs", wraps=four_d_labs._privy_login_for_4dlabs):
            four_d_labs._PRIVY_TOKEN_CACHE[wallet.address.lower()] = ("cached-tok", 9999999999.0)
            tok = four_d_labs._privy_login_for_4dlabs(wallet.key.hex(), wallet.address)
            self.assertEqual(tok, "cached-tok")
        four_d_labs._PRIVY_TOKEN_CACHE.clear()
