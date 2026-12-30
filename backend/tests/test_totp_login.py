import time

import pytest
from fastapi.testclient import TestClient
from sqlmodel import Session

from app import login_guard, totp, users
from app.db import get_session
from app.main import app
from app.models.user import User
from app.rate_limit import limiter

PASSWORD = "correct horse"


@pytest.fixture(name="admin")
def admin_fixture(session: Session):
    user = User(username="boss", password=users.get_password_hash(PASSWORD), role="admin")
    session.add(user)
    session.commit()
    session.refresh(user)
    return user


@pytest.fixture(name="api")
def api_fixture(session: Session, monkeypatch):
    monkeypatch.setattr(limiter, "enabled", False)
    monkeypatch.setattr(app, "dependency_overrides", {get_session: lambda: session})
    return TestClient(app)


def _login(api, **extra):
    return api.post("/token", data={"username": "boss", "password": PASSWORD, **extra})


def _code(secret, step=0):
    return totp.code_at(secret, int(time.time()) // totp.PERIOD_S + step)


def test_two_step_login(api, admin, session):
    auth = {"Authorization": f"Bearer {_login(api).json()['access_token']}"}

    wrong = api.post("/user/totp/setup", json={"password": "nope"}, headers=auth)
    assert wrong.status_code == 400
    secret = api.post("/user/totp/setup", json={"password": PASSWORD}, headers=auth).json()[
        "secret"
    ]
    # Not on until confirmed.
    assert _login(api).status_code == 200
    assert api.post("/user/totp/enable", json={"code": "x"}, headers=auth).status_code == 400
    ok = api.post("/user/totp/enable", json={"code": _code(secret, -1)}, headers=auth)
    assert ok.json() == {"totp_enabled": True}
    assert api.get("/user", headers=auth).json()["totp_enabled"] is True
    again = api.post("/user/totp/setup", json={"password": PASSWORD}, headers=auth)
    assert again.status_code == 409

    assert _login(api).json()["detail"] == users.OTP_REQUIRED
    assert _login(api, otp="000000x").json()["detail"] == users.OTP_INVALID
    code = _code(secret)
    assert _login(api, otp=code).status_code == 200
    assert _login(api, otp=code).status_code == 401  # a code works once

    off = api.post("/user/totp/disable", json={"code": _code(secret, 1)}, headers=auth)
    assert off.json() == {"totp_enabled": False}
    assert _login(api).status_code == 200


def test_account_locks_after_failures(api, admin):
    auth = {"Authorization": f"Bearer {_login(api).json()['access_token']}"}
    for _ in range(login_guard.MAX_FAILURES):
        api.post("/token", data={"username": "boss", "password": "wrong-password"})
    assert _login(api).status_code == 429
    assert api.post("/user/totp/disable", json={"code": "1"}, headers=auth).status_code == 429
