"""F&O watch signals: their result (stop / target / 15:15) so each card shows it

Revision ID: 0035
Revises: 0034
"""

import sqlalchemy as sa
from alembic import op

revision = "0035"
down_revision = "0034"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "fno_watch_signals",
        sa.Column("status", sa.String(8), nullable=False, server_default="OPEN"),
    )
    op.add_column("fno_watch_signals", sa.Column("exit_ts", sa.BigInteger(), nullable=True))
    op.add_column("fno_watch_signals", sa.Column("exit_price", sa.Numeric(12, 2), nullable=True))


def downgrade() -> None:
    op.drop_column("fno_watch_signals", "exit_price")
    op.drop_column("fno_watch_signals", "exit_ts")
    op.drop_column("fno_watch_signals", "status")
