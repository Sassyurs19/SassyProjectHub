"""Offline regression tests for wallet eligibility and scoped profile deletion."""
from unittest import TestCase
from unittest.mock import MagicMock, patch

from eth_account import Account
import store


class WalletTests(TestCase):
    def setUp(self):
        self.db = MagicMock()
        client = patch.object(store, "get_firestore_client", return_value=self.db)
        client.start()
        self.addCleanup(client.stop)
        self.user = self.db.collection("users").document("test")
        self.wallet = Account.create()
        self.valid = dict(metamask_address=self.wallet.address, has_private_key=True,
                          encrypted_private_key="stored", profile_name="Sample")
        self.invalid = [dict(self.valid, **change) for change in (
            {"metamask_address": ""}, {"metamask_address": "bad"},
            {"has_private_key": False}, {"encrypted_private_key": None})]

    def test_workspace_and_counts(self):
        project = MagicMock(id="4dlabs")
        project.to_dict.return_value = {"slug": "4dlabs"}
        self.user.collection.return_value.document.return_value.get.return_value = project
        def docs(values):
            return [MagicMock(id=str(i), to_dict=MagicMock(return_value=data))
                    for i, data in enumerate(values)]
        profiles = MagicMock()
        profiles.stream.return_value = docs([self.valid] + self.invalid)
        projects = MagicMock()
        projects.stream.return_value = [project]
        projects.document.return_value = project.reference
        project.reference.get.return_value = project
        accounts = MagicMock()
        accounts.stream.return_value = docs([{"total_score": 3}] * 5)
        project.reference.collection.side_effect = {"accounts": accounts, "history": MagicMock()}.__getitem__
        self.user.collection.side_effect = {"projects": projects, "profiles": profiles}.__getitem__
        workspace = store.get_project_workspace("test", "4dlabs")
        self.assertEqual([a["id"] for a in workspace["accounts"]], ["0"])
        self.assertEqual(store.list_projects("test")[0]["total_score"], 3)
        self.assertEqual(len(store.list_all_profiles("test", ready_only=True)), 1)
        self.assertEqual(len(store.list_all_profiles("test")), 5)
        profiles.stream.return_value = docs(self.invalid)
        self.assertEqual(store.list_projects("test")[0]["total_accounts"], 0)

    def test_missing_or_wrong_credentials(self):
        self.user.collection.return_value.document.return_value.get.return_value.to_dict.return_value = {}
        for fields in [{"metamask_address": self.wallet.address}, {},
                       {"metamask_address": self.wallet.address, "private_key": Account.create().key.hex()}]:
            with self.assertRaises(ValueError):
                store.create_manual_profile("test", dict(profile_name="A", **fields))
        self.db.batch.assert_not_called()

    def test_delete_uses_one_batch(self):
        self.user.collection.return_value.stream.return_value = [MagicMock(), MagicMock()]
        store.delete_profile("test", "profile")
        batch = self.db.batch.return_value
        self.assertEqual(batch.delete.call_count, 3)
        batch.commit.assert_called_once()
