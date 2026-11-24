"""candle usage for the storage guard, backfill marker on candle series

Revision ID: 0008
Revises: 0007
"""

import sqlalchemy as sa
from alembic import op

revision = "0008"
down_revision = "0007"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "candle_usage",
        sa.Column("token", sa.String(16), primary_key=True),
        sa.Column("last_viewed_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_candle_usage_last_viewed_at", "candle_usage", ["last_viewed_at"])
    op.add_column("candle_series", sa.Column("fetched_from", sa.BigInteger(), nullable=True))


def downgrade() -> None:
    op.drop_column("candle_series", "fetched_from")
    op.drop_index("ix_candle_usage_last_viewed_at", table_name="candle_usage")
    op.drop_table("candle_usage")
