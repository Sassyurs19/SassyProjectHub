"""Write-only AES-256-GCM vault helpers for encrypting profile private keys."""

import base64
import ctypes
import ctypes.wintypes as wintypes
import json
import os
import re

from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.hkdf import HKDF
from eth_account import Account

_PK_RE = re.compile(r"^(0x)?[0-9a-fA-F]{64}$")
DPAPI_HEX_PREFIX = "01000000d08c9ddf0115d1118c7a00c04fc297eb"


class _DATA_BLOB(ctypes.Structure):
    _fields_ = [
        ("cbData", wintypes.DWORD),
        ("pbData", ctypes.POINTER(ctypes.c_ubyte)),
    ]


def is_dpapi_hex_blob(value: str) -> bool:
    """Return True if value looks like a hex-encoded Windows DPAPI CryptProtectData blob."""
    cleaned = value.strip().lower()
    return len(cleaned) > 80 and cleaned.startswith(DPAPI_HEX_PREFIX)


def decrypt_dpapi_hex_blob(hex_blob: str, expected_address: str | None = None) -> str:
    """Decrypt a hex-encoded Windows DPAPI blob using CurrentUser credentials."""
    if os.name != "nt":
        raise ValueError(
            "Windows DPAPI EncryptedPrivateKey blobs must be imported while running on local Windows."
        )

    raw_bytes = bytes.fromhex(hex_blob.strip())
    in_buffer = (ctypes.c_ubyte * len(raw_bytes))(*raw_bytes)
    blob_in = _DATA_BLOB(len(raw_bytes), in_buffer)
    blob_out = _DATA_BLOB()

    crypt32 = ctypes.windll.crypt32
    kernel32 = ctypes.windll.kernel32
    crypt32.CryptUnprotectData.argtypes = [
        ctypes.POINTER(_DATA_BLOB),
        ctypes.POINTER(wintypes.LPWSTR),
        ctypes.POINTER(_DATA_BLOB),
        ctypes.c_void_p,
        ctypes.c_void_p,
        wintypes.DWORD,
        ctypes.POINTER(_DATA_BLOB),
    ]
    crypt32.CryptUnprotectData.restype = wintypes.BOOL
    kernel32.LocalFree.argtypes = [ctypes.c_void_p]
    kernel32.LocalFree.restype = ctypes.c_void_p

    ok = crypt32.CryptUnprotectData(
        ctypes.byref(blob_in),
        None,
        None,
        None,
        None,
        0,
        ctypes.byref(blob_out),
    )
    if not ok:
        raise ValueError(
            "Windows DPAPI decryption failed (must run under the Windows user that encrypted it)."
        )

    try:
        plaintext_bytes = bytes(blob_out.pbData[: blob_out.cbData])
    finally:
        kernel32.LocalFree(ctypes.cast(blob_out.pbData, ctypes.c_void_p))

    for encoding in ("utf-16-le", "utf-8"):
        try:
            decoded = plaintext_bytes.decode(encoding).strip().strip("\x00")
        except UnicodeDecodeError:
            continue
        if not decoded:
            continue
        try:
            canonical, _addr = normalize_evm_private_key(
                decoded, expected_address=expected_address
            )
            return canonical
        except ValueError:
            continue

    raise ValueError("Decrypted DPAPI payload did not contain a valid matching private key.")


def normalize_evm_private_key(raw_key: str, expected_address: str | None = None) -> tuple[str, str]:
    """Validate an EVM private key and optionally verify it matches expected_address.

    Returns:
        (canonical_0x_private_key, checksum_address)
    """
    cleaned = raw_key.strip().strip("\x00\"'")
    if not _PK_RE.fullmatch(cleaned):
        raise ValueError("Invalid EVM private key format (expected 64 hex characters).")
    canonical = cleaned if cleaned.startswith(("0x", "0X")) else f"0x{cleaned}"
    derived_address = Account.from_key(canonical).address
    if expected_address and derived_address.lower() != expected_address.strip().lower():
        raise ValueError(
            f"Private key belongs to {derived_address}, not {expected_address}."
        )
    return canonical, derived_address


def _derive_user_key(master_secret: str, uid: str) -> bytes:
    """Derive a per-user 256-bit AES key from MASTER_ENCRYPTION_KEY and Firebase UID."""
    if not master_secret or len(master_secret) < 16:
        raise RuntimeError(
            "MASTER_ENCRYPTION_KEY must be configured with at least 16 characters."
        )
    hkdf = HKDF(
        algorithm=hashes.SHA256(),
        length=32,
        salt=b"4dlabs-hub-vault-v1",
        info=uid.encode("utf-8"),
    )
    return hkdf.derive(master_secret.encode("utf-8"))


def encrypt_secret(master_secret: str, uid: str, plaintext: str) -> str:
    """Encrypt a secret string using AES-256-GCM; returns a base64 token."""
    key = _derive_user_key(master_secret, uid)
    nonce = os.urandom(12)
    aesgcm = AESGCM(key)
    ciphertext = aesgcm.encrypt(nonce, plaintext.encode("utf-8"), uid.encode("utf-8"))
    return base64.b64encode(nonce + ciphertext).decode("ascii")


def decrypt_secret(master_secret: str, uid: str, token: str) -> str:
    """Decrypt an AES-256-GCM token in memory; never log or return the result to clients."""
    raw = base64.b64decode(token.encode("ascii"))
    nonce, ciphertext = raw[:12], raw[12:]
    key = _derive_user_key(master_secret, uid)
    aesgcm = AESGCM(key)
    return aesgcm.decrypt(nonce, ciphertext, uid.encode("utf-8")).decode("utf-8")
