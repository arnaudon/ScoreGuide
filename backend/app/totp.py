"""Time-based one-time codes (RFC 6238), as authenticator apps make them."""

import base64
import hashlib
import hmac
import secrets
import struct
import time
from urllib.parse import quote

PERIOD_S = 30
DIGITS = 6
# Accept the previous and the next code too: clocks drift, typing takes time.
DRIFT = 1


def new_secret() -> str:
    return base64.b32encode(secrets.token_bytes(20)).decode()


def code_at(secret: str, counter: int) -> str:
    digest = hmac.new(base64.b32decode(secret), struct.pack(">Q", counter), hashlib.sha1).digest()
    offset = digest[-1] & 0x0F
    number = struct.unpack(">I", digest[offset : offset + 4])[0] & 0x7FFFFFFF
    return str(number % 10**DIGITS).zfill(DIGITS)


def verify(secret: str, code: str, last_counter: int | None = None) -> int | None:
    """The time step ``code`` belongs to, or None if it is wrong or already used."""
    code = code.replace(" ", "")
    now = int(time.time()) // PERIOD_S
    for counter in range(now - DRIFT, now + DRIFT + 1):
        if last_counter is not None and counter <= last_counter:
            continue
        if hmac.compare_digest(code_at(secret, counter).encode(), code.encode()):
            return counter
    return None


def uri(secret: str, username: str) -> str:
    """The ``otpauth://`` link that adds the account to an authenticator app."""
    label = quote(f"ScoreGuide:{username}")
    return f"otpauth://totp/{label}?secret={secret}&issuer=ScoreGuide"
