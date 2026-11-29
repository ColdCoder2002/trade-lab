"""pattern journal: top pattern signals, their 4 paper trades, and their Telegram messages

Revision ID: 0022
Revises: 0021
"""

import sqlalchemy as sa
from alembic import op

revision = "0022"
down_revision = "0021"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "pattern_signals",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("token", sa.String(16), nullable=False, index=True),
        sa.Column("symbol", sa.String(40), nullable=False),
        sa.Column("pattern", sa.String(40), nullable=False),
        sa.Column("formed", sa.Date(), nullable=False, index=True),
        sa.Column("rank", sa.SmallInteger(), nullable=False),
        sa.Column("edge_avg", sa.Numeric(7, 2), nullable=False),
        sa.Column("edge_trades", sa.SmallInteger(), nullable=False),
        sa.Column("edge_win", sa.Numeric(5, 1), nullable=False),
        sa.Column("checks", sa.Text(), nullable=True),
        sa.Column("done", sa.Boolean(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("token", "pattern", "formed", name="uq_pattern_signal"),
    )
    op.create_table(
        "pattern_trades",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column(
            "signal_id",
            sa.Integer(),
            sa.ForeignKey("pattern_signals.id", ondelete="CASCADE"),
            nullable=False,
            index=True,
        ),
        sa.Column("code", sa.String(2), nullable=False),
        sa.Column("status", sa.String(12), nullable=False),
        sa.Column("skip", sa.String(16), nullable=True),
        sa.Column("qty", sa.Integer(), nullable=True),
        sa.Column("entry_day", sa.Date(), nullable=True),
        sa.Column("entry", sa.BigInteger(), nullable=True),
        sa.Column("stop", sa.BigInteger(), nullable=True),
        sa.Column("target", sa.BigInteger(), nullable=True),
        sa.Column("cur_stop", sa.BigInteger(), nullable=True),
        sa.Column("exit_day", sa.Date(), nullable=True),
        sa.Column("exit", sa.BigInteger(), nullable=True),
        sa.Column("gross_bp", sa.Integer(), nullable=True),
        sa.Column("cost_bp", sa.Integer(), nullable=True),
        sa.Column("days", sa.SmallInteger(), nullable=True),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("signal_id", "code", name="uq_pattern_trade"),
    )
    op.create_table(
        "pattern_alerts",
        sa.Column(
            "signal_id",
            sa.Integer(),
            sa.ForeignKey("pattern_signals.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column(
            "user_id",
            sa.Integer(),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column("chat_id", sa.BigInteger(), nullable=False),
        sa.Column("message_id", sa.BigInteger(), nullable=False),
        sa.Column("status", sa.String(40), nullable=False),
        sa.Column("sent_at", sa.DateTime(timezone=True), nullable=False),
    )


def downgrade() -> None:
    op.drop_table("pattern_alerts")
    op.drop_table("pattern_trades")
    op.drop_table("pattern_signals")
