"""signal journal entries and review change log

Revision ID: 0012
Revises: 0011
"""

import sqlalchemy as sa
from alembic import op

revision = "0012"
down_revision = "0011"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "journal_entries",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column(
            "user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=True
        ),
        sa.Column("user_key", sa.Integer(), nullable=False),
        sa.Column("source", sa.String(8), nullable=False),
        sa.Column("side", sa.String(4), nullable=False),
        sa.Column("day", sa.Date(), nullable=False),
        sa.Column("token", sa.String(16), nullable=False),
        sa.Column("symbol", sa.String(40), nullable=False),
        sa.Column("score", sa.SmallInteger(), nullable=True),
        sa.Column("strategies", sa.Text(), nullable=False),
        sa.Column("reason", sa.Text(), nullable=False),
        sa.Column("mood", sa.String(10), nullable=False),
        sa.Column("score_version", sa.SmallInteger(), nullable=True),
        sa.Column("rule_version", sa.SmallInteger(), nullable=False),
        sa.Column("signal_close", sa.BigInteger(), nullable=False),
        sa.Column("sl_pct", sa.Numeric(6, 2), nullable=False),
        sa.Column("target_pct", sa.Numeric(6, 2), nullable=False),
        sa.Column("entry_day", sa.Date(), nullable=True),
        sa.Column("entry_price", sa.BigInteger(), nullable=True),
        sa.Column("r5", sa.Integer(), nullable=True),
        sa.Column("r10", sa.Integer(), nullable=True),
        sa.Column("r20", sa.Integer(), nullable=True),
        sa.Column("n5", sa.Integer(), nullable=True),
        sa.Column("n10", sa.Integer(), nullable=True),
        sa.Column("n20", sa.Integer(), nullable=True),
        sa.Column("max_up", sa.Integer(), nullable=True),
        sa.Column("max_down", sa.Integer(), nullable=True),
        sa.Column("first_hit", sa.String(8), nullable=True),
        sa.Column("first_hit_day", sa.Date(), nullable=True),
        sa.Column("status", sa.String(8), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("source", "day", "token", "side", "user_key", name="uq_journal_signal"),
    )
    op.create_index("ix_journal_entries_user_id", "journal_entries", ["user_id"])
    op.create_index("ix_journal_entries_day", "journal_entries", ["day"])
    op.create_table(
        "journal_changes",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column(
            "user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False
        ),
        sa.Column("title", sa.String(120), nullable=False),
        sa.Column("before", sa.Text(), nullable=False),
        sa.Column("after", sa.Text(), nullable=False),
        sa.Column("note", sa.Text(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_journal_changes_user_id", "journal_changes", ["user_id"])


def downgrade() -> None:
    op.drop_index("ix_journal_changes_user_id", table_name="journal_changes")
    op.drop_table("journal_changes")
    op.drop_index("ix_journal_entries_day", table_name="journal_entries")
    op.drop_index("ix_journal_entries_user_id", table_name="journal_entries")
    op.drop_table("journal_entries")
