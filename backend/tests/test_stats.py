"""Growth statistics: each account counts once a day, and only totals are kept."""

from datetime import date, timedelta

import pytest
from fastapi.testclient import TestClient
from sqlmodel import Session, select

from app import config, stats, users
from app.main import app
from app.models.stats import DailyStats
from app.models.user import User
from app.rate_limit import limiter

DAY = date(2026, 12, 2)


@pytest.fixture(autouse=True)
def fixed_day(monkeypatch):
    monkeypatch.setattr(stats, "today", lambda: DAY)


def _user(session: Session, name: str, role: str = "user", last_seen: date | None = None) -> User:
    user = User(username=name, role=role, last_seen=last_seen)
    session.add(user)
    session.commit()
    session.refresh(user)
    return user


def _row(session: Session, day: date = DAY) -> DailyStats:
    session.expire_all()
    row = session.get(DailyStats, day)
    assert row is not None
    return row


def test_each_account_counts_once_a_day(session: Session, monkeypatch):
    alice = _user(session, "alice")
    bob = _user(session, "bob", last_seen=DAY - timedelta(days=10))
    _user(session, "dormant", last_seen=DAY - timedelta(days=40))
    stats.mark_seen(alice, session)
    stats.mark_seen(alice, session)  # same day: not again
    stats.mark_seen(bob, session)
    row = _row(session)
    assert (row.active_users, row.total_users, row.active_7d, row.active_30d) == (2, 3, 2, 2)
    assert session.get(User, alice.id).last_seen == DAY  # type: ignore[union-attr]

    monkeypatch.setattr(stats, "today", lambda: DAY + timedelta(days=1))
    stats.mark_seen(alice, session)
    assert _row(session, DAY + timedelta(days=1)).active_users == 1
    assert _row(session).active_users == 2  # yesterday's row is left alone


def test_a_stale_object_does_not_count_twice(session: Session):
    """Two first requests at once: the conditional update lets only one count."""
    alice = _user(session, "alice")
    stale = User(id=alice.id, username="alice", role="user", last_seen=None)
    stats.mark_seen(alice, session)
    stats.mark_seen(stale, session)
    assert _row(session).active_users == 1


def test_admins_and_the_demo_account_are_left_out(session: Session):
    stats.mark_seen(_user(session, "boss", role="admin"), session)
    stats.mark_seen(_user(session, "demo", role=users.DEMO_ROLE), session)
    assert session.get(DailyStats, DAY) is None
    stats.record(session, "demo_visits")
    row = _row(session)
    assert (row.demo_visits, row.active_users, row.total_users) == (1, 0, 0)


def test_summary_and_admin_endpoint(client: TestClient, session: Session):
    _user(session, "alice", last_seen=DAY)
    _user(session, "bob", last_seen=DAY - timedelta(days=3))
    session.add(DailyStats(day=DAY - timedelta(days=500), new_users=9))  # past the history
    session.add(DailyStats(day=DAY - timedelta(days=3), new_users=1, active_users=1))
    session.commit()
    stats.record(session, "new_users")

    app.dependency_overrides[users.get_admin_user] = lambda: True
    try:
        body = client.get("/admin/stats").json()
    finally:
        app.dependency_overrides.pop(users.get_admin_user)
    # The client fixture's test user counts too.
    assert body["today"] == str(DAY)
    assert (body["total_users"], body["active_today"], body["active_7d"]) == (3, 1, 2)
    assert [d["day"] for d in body["days"]] == [str(DAY - timedelta(days=3)), str(DAY)]
    assert body["days"][1]["new_users"] == 1


def test_admin_stats_needs_an_admin(client: TestClient):
    assert client.get("/admin/stats").status_code == 403


def test_events_are_counted(client: TestClient, session: Session, monkeypatch):
    """Adding a score, signing up and opening the demo each add to today's row."""
    assert client.post("/scores", json={"title": "T", "composer": "C"}).status_code == 200
    _user(session, config.DEMO_USERNAME, role=users.DEMO_ROLE)
    app.dependency_overrides.pop(users.get_current_user, None)
    monkeypatch.setattr(config, "EMAIL_VERIFICATION", False)
    limiter.enabled = False
    try:
        assert client.post("/demo-login").status_code == 200
        signup = {"username": "newbie", "password": "s3cret-pass!", "email": "n@example.com"}
        assert client.post("/users", json=signup).status_code == 200
        token = client.post("/token", data={"username": "newbie", "password": "s3cret-pass!"})
        headers = {"Authorization": f"Bearer {token.json()['access_token']}"}
        assert client.get("/user", headers=headers).status_code == 200
    finally:
        limiter.enabled = True
    row = _row(session)
    assert (row.scores_added, row.demo_visits, row.new_users, row.active_users) == (1, 1, 1, 1)
    assert session.exec(select(User).where(User.username == "newbie")).one().last_seen == DAY
