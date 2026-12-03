"""Growth statistics: ``user.last_seen`` and the anonymous ``daily_stats`` table.

``last_seen`` starts from the day of each account's last login, so the
"active in the last 30 days" figure is meaningful from the first day.

Revision ID: d4f6a8c0e2b3
Revises: c2e4a6b8d0f1
Create Date: 2026-12-02
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "d4f6a8c0e2b3"
down_revision: str | Sequence[str] | None = "c2e4a6b8d0f1"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("user", sa.Column("last_seen", sa.Date(), nullable=True))
    op.execute('UPDATE "user" SET last_seen = CAST(last_login AS DATE)')
    op.create_table(
        "daily_stats",
        sa.Column("day", sa.Date(), primary_key=True),
        *(
            sa.Column(name, sa.Integer(), nullable=False, server_default="0")
            for name in (
                "active_users",
                "new_users",
                "demo_visits",
                "scores_added",
                "total_users",
                "active_7d",
                "active_30d",
            )
        ),
    )


def downgrade() -> None:
    op.drop_table("daily_stats")
    op.drop_column("user", "last_seen")
