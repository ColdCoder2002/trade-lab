"""paper trading: wallet, orders, fills

Revision ID: 0014
Revises: 0013
"""

import sqlalchemy as sa
from alembic import op

revision = "0014"
down_revision = "0013"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "paper_accounts",
        sa.Column(
            "user_id",
            sa.Integer(),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column("opening", sa.Numeric(14, 2), nullable=False),
        sa.Column("broker", sa.String(30), nullable=False),
        sa.Column("checked_until", sa.BigInteger(), nullable=True),
        sa.Column("resets", sa.Integer(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("reset_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.create_table(
        "paper_orders",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column(
            "user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False
        ),
        sa.Column("token", sa.String(16), nullable=False),
        sa.Column("symbol", sa.String(40), nullable=False),
        sa.Column("side", sa.String(4), nullable=False),
        sa.Column("product", sa.String(3), nullable=False),
        sa.Column("kind", sa.String(6), nullable=False),
        sa.Column("role", sa.String(10), nullable=False),
        sa.Column("qty", sa.Integer(), nullable=False),
        sa.Column("price", sa.Numeric(12, 2), nullable=True),
        sa.Column("trigger", sa.Numeric(12, 2), nullable=True),
        sa.Column("target", sa.Numeric(12, 2), nullable=True),
        sa.Column("stop", sa.Numeric(12, 2), nullable=True),
        sa.Column("ref_price", sa.Numeric(12, 2), nullable=False),
        sa.Column("status", sa.String(10), nullable=False),
        sa.Column("reason", sa.String(120), nullable=False),
        sa.Column(
            "parent_id",
            sa.Integer(),
            sa.ForeignKey("paper_orders.id", ondelete="CASCADE"),
            nullable=True,
        ),
        sa.Column("amo", sa.Boolean(), nullable=False),
        sa.Column("valid_day", sa.Date(), nullable=True),
        sa.Column("active_from", sa.BigInteger(), nullable=False),
        sa.Column("fill_price", sa.Numeric(12, 2), nullable=True),
        sa.Column("fill_ts", sa.BigInteger(), nullable=True),
        sa.Column("source", sa.String(12), nullable=False),
        sa.Column(
            "journal_entry_id",
            sa.Integer(),
            sa.ForeignKey("journal_entries.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("placed_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_paper_orders_user_id", "paper_orders", ["user_id"])
    op.create_index("ix_paper_orders_status", "paper_orders", ["status"])
    op.create_index("ix_paper_orders_parent_id", "paper_orders", ["parent_id"])
    op.create_table(
        "paper_fills",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column(
            "user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False
        ),
        sa.Column(
            "order_id",
            sa.Integer(),
            sa.ForeignKey("paper_orders.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("token", sa.String(16), nullable=False),
        sa.Column("symbol", sa.String(40), nullable=False),
        sa.Column("side", sa.String(4), nullable=False),
        sa.Column("product", sa.String(3), nullable=False),
        sa.Column("qty", sa.Integer(), nullable=False),
        sa.Column("price", sa.Numeric(12, 2), nullable=False),
        sa.Column("ts", sa.BigInteger(), nullable=False),
        sa.Column("day", sa.Date(), nullable=False),
        sa.Column("charges", sa.Numeric(12, 2), nullable=False),
        sa.Column("charges_detail", sa.Text(), nullable=False),
    )
    op.create_index("ix_paper_fills_user_id", "paper_fills", ["user_id"])


def downgrade() -> None:
    op.drop_index("ix_paper_fills_user_id", table_name="paper_fills")
    op.drop_table("paper_fills")
    op.drop_index("ix_paper_orders_parent_id", table_name="paper_orders")
    op.drop_index("ix_paper_orders_status", table_name="paper_orders")
    op.drop_index("ix_paper_orders_user_id", table_name="paper_orders")
    op.drop_table("paper_orders")
    op.drop_table("paper_accounts")
