"""instruments, index members, compact candle series (replaces candles)

Revision ID: 0005
Revises: 0004
"""

import sqlalchemy as sa
from alembic import op

revision = "0005"
down_revision = "0004"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "instruments",
        sa.Column("token", sa.String(16), primary_key=True),
        sa.Column("symbol", sa.String(40), nullable=False, unique=True),
        sa.Column("name", sa.String(160), nullable=False),
        sa.Column("kind", sa.String(8), nullable=False),
        sa.Column("industry", sa.String(80), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_table(
        "index_members",
        sa.Column("index_symbol", sa.String(40), primary_key=True),
        sa.Column("token", sa.String(16), primary_key=True),
    )
    op.create_index("ix_index_members_token", "index_members", ["token"])
    op.create_table(
        "candle_series",
        sa.Column("token", sa.String(16), primary_key=True),
        sa.Column("interval", sa.String(8), primary_key=True),
        sa.Column("data", sa.LargeBinary(), nullable=False),
        sa.Column("count", sa.Integer(), nullable=False),
        sa.Column("first_ts", sa.BigInteger(), nullable=False),
        sa.Column("last_ts", sa.BigInteger(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.drop_table("candles")


def downgrade() -> None:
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
    op.drop_table("candle_series")
    op.drop_index("ix_index_members_token", table_name="index_members")
    op.drop_table("index_members")
    op.drop_table("instruments")
