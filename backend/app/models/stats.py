"""Anonymous daily counts for the admin's growth chart."""

from datetime import date

from pydantic import BaseModel
from sqlmodel import Field, SQLModel


class DailyStats(SQLModel, table=True):
    """One day of app-wide counts. No user ids, names or other personal data.

    Only regular accounts count (not admins or the demo account). The
    ``total``/``active_*`` snapshots are refreshed whenever the row changes,
    so they hold the day's last known value.
    """

    __tablename__ = "daily_stats"  # type: ignore[reportAssignmentType]

    day: date = Field(primary_key=True)
    active_users: int = 0  # accounts that used the app that day
    new_users: int = 0  # sign-ups
    demo_visits: int = 0  # times the demo was opened
    scores_added: int = 0
    total_users: int = 0  # accounts at that point
    active_7d: int = 0  # accounts seen in the 7 days up to that day
    active_30d: int = 0


class StatsSummary(BaseModel):
    """``GET /admin/stats``: today's figures and the daily rows, oldest first."""

    today: date  # UTC, the day the rows are counted in
    total_users: int
    active_today: int
    active_7d: int
    active_30d: int
    days: list[DailyStats]
