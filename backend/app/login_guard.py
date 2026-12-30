"""Slow down password guessing against one account.

The per-address limit on ``/token`` doesn't help against guesses spread over
many addresses, so failures are also counted per account name. In memory: the
backend runs a single worker.
"""

import time

MAX_FAILURES = 10
WINDOW_S = 15 * 60
# Bounds the memory spent on names that are only ever tried once.
MAX_NAMES = 10_000

_failures: dict[str, list[float]] = {}


def _recent(name: str) -> list[float]:
    since = time.monotonic() - WINDOW_S
    return [t for t in _failures.get(name, []) if t > since]


def is_blocked(username: str) -> bool:
    """Whether this account name had too many failed sign-ins lately."""
    return len(_recent(username.lower())) >= MAX_FAILURES


def record_failure(username: str) -> None:
    name = username.lower()
    recent = [*_recent(name), time.monotonic()]
    _failures.pop(name, None)
    _failures[name] = recent
    while len(_failures) > MAX_NAMES:
        del _failures[next(iter(_failures))]


def clear(username: str) -> None:
    _failures.pop(username.lower(), None)


def reset() -> None:
    """Forget every failure (tests)."""
    _failures.clear()
