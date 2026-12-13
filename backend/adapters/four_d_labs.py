"""4DLabs BSC Mainnet daily check-in adapter."""

import time

from eth_account import Account
from web3 import Web3
from web3.exceptions import ContractLogicError

from adapters.base import BuzzOutcome
from config import get_settings

CHAIN_ID = 56
CONTRACT_ADDRESS = Web3.to_checksum_address("0x654612a216517bdbbA8356Ff9462944AC5165fDc")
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


def _connect_bsc() -> Web3:
    last_error = "No BSC RPC endpoints reachable."
    for rpc_url in get_settings().bsc_rpc_urls:
        try:
            w3 = Web3(Web3.HTTPProvider(rpc_url, request_kwargs={"timeout": 30}))
            if w3.is_connected() and w3.eth.chain_id == CHAIN_ID:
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


class FourDLabsAdapter:
    """Executes checkIn(region) on 4DLabs BSC contract 0x654612...fDc."""

    slug = "4dlabs"

    def perform_buzz(
        self,
        private_key: str,
        expected_address: str,
        region: str = "ASN",
        points_per_checkin: int = 5,
    ) -> BuzzOutcome:
        chosen_region = region.upper() if region and region.upper() in VALID_REGIONS else "ASN"
        account = Account.from_key(private_key)
        if expected_address and account.address.lower() != expected_address.lower():
            return BuzzOutcome(
                status="Failed",
                region=chosen_region,
                tx_hash="",
                fee_bnb="0",
                score_delta=0,
                error="Stored private key does not match profile MetaMask address.",
            )

        w3 = _connect_bsc()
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
                if _is_non_retryable(exc) or attempt == MAX_RETRIES:
                    break
                time.sleep(RETRY_DELAY_SECONDS * attempt)

        return BuzzOutcome(
            status="Failed",
            region=chosen_region,
            tx_hash=Web3.to_hex(pending_tx_hash) if pending_tx_hash is not None else "",
            fee_bnb="0",
            score_delta=0,
            error=last_error or "Unknown RPC error",
        )
