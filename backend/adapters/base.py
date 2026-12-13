"""Base protocol and result types for project check-in adapters."""

from dataclasses import dataclass
from typing import Protocol


@dataclass
class BuzzOutcome:
    status: str  # "Success" | "Failed" | "Skipped"
    region: str
    tx_hash: str
    fee_bnb: str
    score_delta: int
    error: str


class ProjectAdapter(Protocol):
    slug: str

    def perform_buzz(
        self,
        private_key: str,
        expected_address: str,
        region: str = "ASN",
        points_per_checkin: int = 5,
    ) -> BuzzOutcome:
        ...
