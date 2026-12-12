"""F&O market simulator: its own wallet, orders and fills, plus packed past days

Revision ID: 0027
Revises: 0026
"""

import sqlalchemy as sa
from alembic import op

revision = "0027"
down_revision = "0026"
branch_labels = None
depends_on = None


def _contract() -> list[sa.Column[object]]:
    return [
        sa.Column("token", sa.String(16), nullable=False),
        sa.Column("symbol", sa.String(40), nullable=False),
        sa.Column("opt", sa.String(2), nullable=False),
        sa.Column("strike", sa.Numeric(10, 2), nullable=False),
        sa.Column("expiry", sa.Date(), nullable=False),
        sa.Column("lot_size", sa.Integer(), nullable=False),
    ]


def _user() -> sa.Column[object]:
    return sa.Column(
        "user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )


def upgrade() -> None:
    op.create_table(
        "fno_sim_accounts",
        sa.Column(
            "user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
        ),
        sa.Column("opening", sa.Numeric(14, 2), nullable=False),
        sa.Column("checked_until", sa.BigInteger()),
        sa.Column("resets", sa.Integer(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("reset_at", sa.DateTime(timezone=True)),
        sa.Column("day", sa.Date()),
        sa.Column("clock_ts", sa.BigInteger()),
    )
    op.create_table(
        "fno_sim_orders",
        sa.Column("id", sa.Integer(), primary_key=True),
        _user(),
        *_contract(),
        sa.Column("side", sa.String(4), nullable=False),
        sa.Column("product", sa.String(4), nullable=False),
        sa.Column("kind", sa.String(6), nullable=False),
        sa.Column("role", sa.String(10), nullable=False),
        sa.Column("qty", sa.Integer(), nullable=False),
        sa.Column("price", sa.Numeric(12, 2)),
        sa.Column("trigger", sa.Numeric(12, 2)),
        sa.Column("target", sa.Numeric(12, 2)),
        sa.Column("stop", sa.Numeric(12, 2)),
        sa.Column("trail", sa.Numeric(12, 2)),
        sa.Column("ref_price", sa.Numeric(12, 2), nullable=False),
        sa.Column("status", sa.String(10), nullable=False),
        sa.Column("reason", sa.String(120), nullable=False),
        sa.Column(
            "parent_id", sa.Integer(), sa.ForeignKey("fno_sim_orders.id", ondelete="CASCADE")
        ),
        sa.Column("valid_day", sa.Date()),
        sa.Column("active_from", sa.BigInteger(), nullable=False),
        sa.Column("fill_price", sa.Numeric(12, 2)),
        sa.Column("fill_ts", sa.BigInteger()),
        sa.Column("source", sa.String(12), nullable=False),
        sa.Column("placed_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_fno_sim_orders_user_id", "fno_sim_orders", ["user_id"])
    op.create_index("ix_fno_sim_orders_status", "fno_sim_orders", ["status"])
    op.create_index("ix_fno_sim_orders_parent_id", "fno_sim_orders", ["parent_id"])
    op.create_table(
        "fno_sim_fills",
        sa.Column("id", sa.Integer(), primary_key=True),
        _user(),
        sa.Column(
            "order_id",
            sa.Integer(),
            sa.ForeignKey("fno_sim_orders.id", ondelete="CASCADE"),
            nullable=False,
        ),
        *_contract(),
        sa.Column("side", sa.String(4), nullable=False),
        sa.Column("product", sa.String(4), nullable=False),
        sa.Column("role", sa.String(10), nullable=False),
        sa.Column("qty", sa.Integer(), nullable=False),
        sa.Column("price", sa.Numeric(12, 2), nullable=False),
        sa.Column("ts", sa.BigInteger(), nullable=False),
        sa.Column("day", sa.Date(), nullable=False),
        sa.Column("charges", sa.Numeric(12, 2), nullable=False),
        sa.Column("charges_detail", sa.Text(), nullable=False),
    )
    op.create_index("ix_fno_sim_fills_user_id", "fno_sim_fills", ["user_id"])
    op.create_table(
        "fno_sim_days",
        sa.Column("day", sa.Date(), primary_key=True),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column("payload", sa.LargeBinary(), nullable=False),
        sa.Column("built_at", sa.DateTime(timezone=True), nullable=False),
    )


def downgrade() -> None:
    op.drop_table("fno_sim_days")
    op.drop_table("fno_sim_fills")
    op.drop_table("fno_sim_orders")
    op.drop_table("fno_sim_accounts")
