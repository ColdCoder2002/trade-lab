"""daily candles

Revision ID: 0003
Revises: 0002
"""

import sqlalchemy as sa
from alembic import op

revision = "0003"
down_revision = "0002"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "candles",
        sa.Column("exchange", sa.String(8), primary_key=True),
        sa.Column("symbol_token", sa.String(16), primary_key=True),
        sa.Column("day", sa.Date(), primary_key=True),
        sa.Column("open", sa.Numeric(14, 2), nullable=False),
        sa.Column("high", sa.Numeric(14, 2), nullable=False),
        sa.Column("low", sa.Numeric(14, 2), nullable=False),
        sa.Column("close", sa.Numeric(14, 2), nullable=False),
        sa.Column("volume", sa.BigInteger(), nullable=False),
    )


def downgrade() -> None:
    op.drop_table("candles")
