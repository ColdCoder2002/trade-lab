"""AES-256-GCM encryption for stored tokens."""

import os

from cryptography.hazmat.primitives.ciphers.aead import AESGCM

_NONCE_LEN = 12


def encrypt(plain: str, key: bytes) -> bytes:
    nonce = os.urandom(_NONCE_LEN)
    return nonce + AESGCM(key).encrypt(nonce, plain.encode(), None)


def decrypt(blob: bytes, key: bytes) -> str:
    nonce, data = blob[:_NONCE_LEN], blob[_NONCE_LEN:]
    return AESGCM(key).decrypt(nonce, data, None).decode()
