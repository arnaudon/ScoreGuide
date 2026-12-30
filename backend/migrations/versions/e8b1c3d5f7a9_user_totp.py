"""Two-step login: authenticator secret on the user.

Revision ID: e8b1c3d5f7a9
Revises: d4f6a8c0e2b3
"""

import sqlalchemy as sa
from alembic import op

revision = "e8b1c3d5f7a9"
down_revision = "d4f6a8c0e2b3"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("user", sa.Column("totp_secret", sa.String(), nullable=True))
    op.add_column(
        "user",
        sa.Column("totp_enabled", sa.Boolean(), nullable=False, server_default=sa.false()),
    )
    op.add_column("user", sa.Column("totp_last_counter", sa.Integer(), nullable=True))


def downgrade() -> None:
    op.drop_column("user", "totp_last_counter")
    op.drop_column("user", "totp_enabled")
    op.drop_column("user", "totp_secret")
