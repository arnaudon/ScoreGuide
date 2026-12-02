"""Growth statistics, privacy first: anonymous daily counts only.

Each account keeps the day it last used the app (``user.last_seen``, a date);
the first request of a day moves it forward and adds one to that day's
``active_users``, so every account counts once a day. Nothing else about who
did what is kept: :class:`~app.models.stats.DailyStats` rows hold only totals.
"""

import logging
from datetime import UTC, date, datetime, timedelta
from typing import Literal

from sqlalchemy import or_, update
from sqlalchemy.dialects import postgresql, sqlite
from sqlmodel import Session, col, func, select

from app.models.stats import DailyStats, StatsSummary
from app.models.user import User

logger = logging.getLogger(__name__)

COUNTED_ROLE = "user"  # admins and the demo account are left out
HISTORY_DAYS = 400

Counter = Literal["active_users", "new_users", "demo_visits", "scores_added"]


def today() -> date:
    return datetime.now(UTC).date()


def _accounts():
    return select(func.count()).select_from(User).where(User.role == COUNTED_ROLE)


def _active_since(session: Session, day: date) -> int:
    return session.exec(_accounts().where(col(User.last_seen) >= day)).one()


def _snapshot(session: Session, day: date) -> dict[str, int]:
    return {
        "total_users": session.exec(_accounts()).one(),
        "active_7d": _active_since(session, day - timedelta(days=6)),
        "active_30d": _active_since(session, day - timedelta(days=29)),
    }


def _bump(session: Session, counter: Counter) -> None:
    """Add one to today's ``counter`` and refresh the snapshots (one upsert)."""
    day = today()
    snapshot = _snapshot(session, day)
    dialect = session.get_bind().dialect.name
    insert = postgresql.insert if dialect == "postgresql" else sqlite.insert
    table = DailyStats.__table__  # type: ignore[attr-defined]
    stmt = insert(table).values(day=day, **{counter: 1}, **snapshot)
    session.execute(
        stmt.on_conflict_do_update(
            index_elements=["day"], set_={counter: table.c[counter] + 1, **snapshot}
        )
    )


def record(session: Session, counter: Counter) -> None:
    """Count one event today. Never fails the request it rides on."""
    try:
        _bump(session, counter)
        session.commit()
    except Exception:  # pragma: no cover - stats must never break a request
        session.rollback()
        logger.exception("failed to record %s", counter)


def mark_seen(user: User, session: Session) -> None:
    """Note that ``user`` used the app today; the first time today counts them."""
    day = today()
    if user.role != COUNTED_ROLE or user.last_seen == day:
        return
    try:
        # Conditional, so two first requests at once count the user once.
        moved = session.execute(
            update(User)
            .where(
                col(User.id) == user.id,
                or_(col(User.last_seen).is_(None), col(User.last_seen) < day),
            )
            .values(last_seen=day)
        )
        if moved.rowcount == 1:  # type: ignore[attr-defined]
            _bump(session, "active_users")
        session.commit()
    except Exception:  # pragma: no cover - stats must never break a request
        session.rollback()
        logger.exception("failed to mark a user as seen")


def summary(session: Session) -> StatsSummary:
    day = today()
    since = day - timedelta(days=HISTORY_DAYS)
    rows = session.exec(
        select(DailyStats).where(DailyStats.day >= since).order_by(col(DailyStats.day))
    ).all()
    snapshot = _snapshot(session, day)
    return StatsSummary(
        today=day,
        total_users=snapshot["total_users"],
        active_today=_active_since(session, day),
        active_7d=snapshot["active_7d"],
        active_30d=snapshot["active_30d"],
        days=list(rows),
    )
