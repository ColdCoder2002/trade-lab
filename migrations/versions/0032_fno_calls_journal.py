"""F&O live calls, strategy alert switches, paper journal notes; paper wallet Rs 10 lakh

Revision ID: 0032
Revises: 0031
"""

import sqlalchemy as sa
from alembic import op

revision = "0032"
down_revision = "0031"
branch_labels = None
depends_on = None

# The paper wallet grows from Rs 5 to 10 lakh; the new 5 lakh stays locked


def _user() -> sa.Column:  # type: ignore[type-arg]
    return sa.Column(
        "user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )


def upgrade() -> None:
    op.execute("UPDATE fno_paper_accounts SET opening = opening + 500000")
    op.create_table(
        "fno_paper_notes",
        sa.Column("id", sa.Integer(), primary_key=True),
        _user(),
        sa.Column(
            "order_id",
            sa.Integer(),
            sa.ForeignKey("fno_paper_orders.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("why", sa.Text(), nullable=False),
        sa.Column("review", sa.Text(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("user_id", "order_id", name="uq_fno_paper_notes_order"),
    )
    op.create_index("ix_fno_paper_notes_user_id", "fno_paper_notes", ["user_id"])
    op.create_table(
        "fno_strategy_alerts",
        sa.Column("strategy", sa.String(40), primary_key=True),
        sa.Column("alerts", sa.Boolean(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_table(
        "fno_call_settings",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("shadow", sa.Boolean(), nullable=False),
        sa.Column("last_bar_ts", sa.BigInteger()),
        sa.Column("notices", sa.String(200), nullable=False),
    )
    op.create_table(
        "fno_calls",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("day", sa.Date(), nullable=False),
        sa.Column("strategy", sa.String(40), nullable=False),
        sa.Column("side", sa.String(2), nullable=False),
        sa.Column("token", sa.String(16), nullable=False),
        sa.Column("symbol", sa.String(40), nullable=False),
        sa.Column("strike", sa.Numeric(10, 2), nullable=False),
        sa.Column("expiry", sa.Date(), nullable=False),
        sa.Column("lot_size", sa.Integer(), nullable=False),
        sa.Column("reason", sa.String(160), nullable=False),
        sa.Column("at_ts", sa.BigInteger(), nullable=False),
        sa.Column("valid_till", sa.BigInteger(), nullable=False),
        sa.Column("spot", sa.Numeric(10, 2), nullable=False),
        sa.Column("stop_level", sa.Numeric(10, 2), nullable=False),
        sa.Column("target_level", sa.Numeric(10, 2), nullable=False),
        sa.Column("entry", sa.Numeric(12, 2), nullable=False),
        sa.Column("max_entry", sa.Numeric(12, 2), nullable=False),
        sa.Column("stop", sa.Numeric(12, 2), nullable=False),
        sa.Column("target", sa.Numeric(12, 2), nullable=False),
        sa.Column("status", sa.String(8), nullable=False),
        sa.Column("exit_ts", sa.BigInteger()),
        sa.Column("exit_spot", sa.Numeric(10, 2)),
        sa.Column("exit_price", sa.Numeric(12, 2)),
        sa.Column("r", sa.Numeric(8, 2)),
        sa.Column("test", sa.Boolean(), nullable=False),
    )
    op.create_index("ix_fno_calls_day", "fno_calls", ["day"])
    op.create_index("ix_fno_calls_status", "fno_calls", ["status"])
    op.create_table(
        "fno_call_sends",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column(
            "call_id",
            sa.Integer(),
            sa.ForeignKey("fno_calls.id", ondelete="CASCADE"),
            nullable=False,
        ),
        _user(),
        sa.Column("lots", sa.Integer(), nullable=False),
        sa.Column("skip", sa.String(80), nullable=False),
        sa.Column("chat_id", sa.BigInteger()),
        sa.Column("message_id", sa.BigInteger()),
        sa.Column(
            "order_id",
            sa.Integer(),
            sa.ForeignKey("fno_paper_orders.id", ondelete="SET NULL"),
        ),
        sa.UniqueConstraint("call_id", "user_id", name="uq_fno_call_sends_user"),
    )
    op.create_index("ix_fno_call_sends_call_id", "fno_call_sends", ["call_id"])
    op.create_index("ix_fno_call_sends_user_id", "fno_call_sends", ["user_id"])
    op.create_table(
        "fno_call_pauses",
        sa.Column(
            "user_id",
            sa.Integer(),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column("paused_on", sa.Date()),
    )


def downgrade() -> None:
    op.drop_table("fno_call_pauses")
    op.drop_index("ix_fno_call_sends_user_id", "fno_call_sends")
    op.drop_index("ix_fno_call_sends_call_id", "fno_call_sends")
    op.drop_table("fno_call_sends")
    op.drop_index("ix_fno_calls_status", "fno_calls")
    op.drop_index("ix_fno_calls_day", "fno_calls")
    op.drop_table("fno_calls")
    op.drop_table("fno_call_settings")
    op.drop_table("fno_strategy_alerts")
    op.drop_index("ix_fno_paper_notes_user_id", "fno_paper_notes")
    op.drop_table("fno_paper_notes")
    op.execute("UPDATE fno_paper_accounts SET opening = opening - 500000")
