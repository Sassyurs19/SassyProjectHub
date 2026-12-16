from unittest import TestCase
from unittest.mock import patch
from eth_account import Account

import store
from adapters import four_d_labs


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
