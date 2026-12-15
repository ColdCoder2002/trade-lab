"""F&O watch signals: today's signals from every strategy (app only) and each user's lots /
paper order on them

Revision ID: 0034
Revises: 0033
"""

import sqlalchemy as sa
from alembic import op

revision = "0034"
down_revision = "0033"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "fno_watch_signals",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("day", sa.Date(), nullable=False),
        sa.Column("at_ts", sa.BigInteger(), nullable=False),
        sa.Column("side", sa.String(2), nullable=False),
        sa.Column("strategies", sa.Text(), nullable=False),
        sa.Column("skipped", sa.Boolean(), nullable=False),
        sa.Column(
            "call_id",
            sa.Integer(),
            sa.ForeignKey("fno_calls.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("valid_till", sa.BigInteger(), nullable=False),
        sa.Column("spot", sa.Numeric(10, 2), nullable=False),
        sa.Column("stop_level", sa.Numeric(10, 2), nullable=False),
        sa.Column("target_level", sa.Numeric(10, 2), nullable=False),
        sa.Column("token", sa.String(16), nullable=True),
        sa.Column("symbol", sa.String(40), nullable=True),
        sa.Column("strike", sa.Numeric(10, 2), nullable=True),
        sa.Column("expiry", sa.Date(), nullable=True),
        sa.Column("lot_size", sa.Integer(), nullable=True),
        sa.Column("entry", sa.Numeric(12, 2), nullable=True),
        sa.Column("max_entry", sa.Numeric(12, 2), nullable=True),
        sa.Column("stop", sa.Numeric(12, 2), nullable=True),
        sa.Column("target", sa.Numeric(12, 2), nullable=True),
        sa.UniqueConstraint("at_ts", "side", name="uq_fno_watch_close_side"),
    )
    op.create_index("ix_fno_watch_signals_day", "fno_watch_signals", ["day"])
    op.create_table(
        "fno_watch_sends",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column(
            "signal_id",
            sa.Integer(),
            sa.ForeignKey("fno_watch_signals.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "user_id",
            sa.Integer(),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("lots", sa.Integer(), nullable=False),
        sa.Column("skip", sa.String(80), nullable=False),
        sa.Column(
            "order_id",
            sa.Integer(),
            sa.ForeignKey("fno_paper_orders.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.UniqueConstraint("signal_id", "user_id", name="uq_fno_watch_sends_user"),
    )
    op.create_index("ix_fno_watch_sends_signal_id", "fno_watch_sends", ["signal_id"])
    op.create_index("ix_fno_watch_sends_user_id", "fno_watch_sends", ["user_id"])


def downgrade() -> None:
    op.drop_table("fno_watch_sends")
    op.drop_table("fno_watch_signals")
