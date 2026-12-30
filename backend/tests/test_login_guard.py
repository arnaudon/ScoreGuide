from app import login_guard, totp


def test_blocks_after_max_failures_and_expires(monkeypatch):
    now = [1000.0]
    monkeypatch.setattr(login_guard.time, "monotonic", lambda: now[0])
    for _ in range(login_guard.MAX_FAILURES):
        assert not login_guard.is_blocked("Alice")
        login_guard.record_failure("alice")
    assert login_guard.is_blocked("ALICE")
    now[0] += login_guard.WINDOW_S + 1
    assert not login_guard.is_blocked("alice")


def test_bounded(monkeypatch):
    monkeypatch.setattr(login_guard, "MAX_NAMES", 2)
    for name in ("a", "b", "c"):
        login_guard.record_failure(name)
    assert list(login_guard._failures) == ["b", "c"]


def test_totp_rfc_vector_and_replay(monkeypatch):
    # RFC 6238 appendix B (SHA-1), last six digits.
    secret = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ"
    monkeypatch.setattr(totp.time, "time", lambda: 59)
    assert totp.verify(secret, "287 082") == 1
    assert totp.verify(secret, "287082", last_counter=1) is None
    assert totp.verify(secret, "000000") is None
    assert totp.uri(secret, "a b").startswith("otpauth://totp/ScoreGuide%3Aa%20b?secret=")
