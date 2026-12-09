"""Candlestick patterns on weekly candles

Revision ID: 0024
Revises: 0023
"""

import sqlalchemy as sa
from alembic import op

revision = "0024"
down_revision = "0023"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "pattern_week_hits",
        sa.Column("week", sa.Date(), primary_key=True),
        sa.Column("token", sa.String(16), primary_key=True),
        sa.Column("pattern", sa.String(40), primary_key=True),
        sa.Column("side", sa.String(8), nullable=False),
        sa.Column("state", sa.String(10), nullable=False),
        sa.Column("formed", sa.Date(), nullable=False),
    )


def downgrade() -> None:
    op.drop_table("pattern_week_hits")
