"""Offline referral tests. Run from backend with python -m unittest test_referral."""
import unittest
from types import SimpleNamespace
from unittest.mock import patch

from eth_account import Account
from google.auth.credentials import AnonymousCredentials
from google.cloud.firestore import Client, DocumentReference, WriteBatch
from pydantic import ValidationError

import main
import store
from adapters.base import BuzzOutcome
from crypto_vault import decrypt_secret


class ReferralTest(unittest.TestCase):
    def test_bounds(self):
        for count in (0, 11, True, 1.5):
            with self.assertRaises(ValidationError):
                main.ReferralBatch(referral_code="abc", wallet_count=count)
        main.ReferralBatch(referral_code="abc", wallet_count=10)

    def test_mixed_results(self):
        db = Client(project="demo-test", credentials=AnonymousCredentials())
        user = SimpleNamespace(uid="test", email="", name="")
        secret = "offline-test-secret"
        writes = []
        original = WriteBatch.create

        def capture(batch, ref, data):
            if ref.parent.id == "profiles":
                writes.append((ref.path, data))
            return original(batch, ref, data)

        with (
            patch.object(store, "get_firestore_client", return_value=db),
            patch.object(store, "get_settings", return_value=SimpleNamespace(master_encryption_key=secret)),
            patch.object(DocumentReference, "get", autospec=True) as read,
            patch.object(WriteBatch, "commit") as commit,
            patch.object(WriteBatch, "create", capture),
            patch.object(WriteBatch, "update", autospec=True, side_effect=WriteBatch.update) as update,
            patch.object(main, "touch_user_and_seed_defaults"),
            patch.object(main, "get_project_workspace", return_value={"project": {"adapter": "4dlabs"}}),
            patch.object(main, "get_adapter") as adapter,
        ):
            read.side_effect = lambda ref: SimpleNamespace(exists=ref.parent.id == "projects", to_dict=lambda: {})
            adapter.return_value.perform_buzz.side_effect = [
                BuzzOutcome("Success", "ASN", "0x123", "0", 5, ""),
                BuzzOutcome("Failed", "ASN", "", "0", 0, "insufficient funds"),
                RuntimeError("RPC unavailable"),
            ]
            body = main.ReferralBatch(referral_code="abc", wallet_count=3)
            response = main.bulk_create_and_buzz(body, user)
            rows = response["created_wallets"]
            self.assertFalse(response["success"])
            self.assertFalse(response["referral_submitted"])
            for call in adapter.return_value.perform_buzz.call_args_list:
                self.assertEqual(set(call.kwargs), {"private_key", "expected_address", "region", "points_per_checkin"})
            self.assertTrue(response["history_saved"])
            self.assertEqual(commit.call_count, 6)
            self.assertEqual([r["status"] for r in rows], ["Success", "Insufficient Gas", "Failed"])
            self.assertEqual(rows[0]["tx_hash"], "0x123")
            self.assertEqual(len(writes), 3)
            self.assertEqual(update.call_count, 3)
            for (path, data), row, change in zip(writes, rows, update.call_args_list):
                self.assertTrue(path.startswith("users/test/profiles/"))
                self.assertEqual(data["referral_id"], "abc")
                self.assertEqual(row["referral_id"], "abc")
                key = decrypt_secret(secret, user.uid, data["encrypted_private_key"])
                self.assertEqual(Account.from_key(key).address, row["address"])
                self.assertNotIn(key, str(response) + str(data))
                self.assertIs(change.args[2]["last_buzz_time"], store.fb_firestore.SERVER_TIMESTAMP)
                self.assertEqual(change.args[2]["buzz_status"], "Success" if row["tx_hash"] else "Failed")

