"""F&O data: contracts from the scrip master and recorded candle / OI series

Revision ID: 0023
Revises: 0022
"""

import sqlalchemy as sa
from alembic import op

revision = "0023"
down_revision = "0022"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "fno_contracts",
        sa.Column("token", sa.String(16), primary_key=True),
        sa.Column("exchange", sa.String(8), nullable=False),
        sa.Column("underlying", sa.String(20), nullable=False, index=True),
        sa.Column("symbol", sa.String(40), nullable=False),
        sa.Column("kind", sa.String(3), nullable=False),
        sa.Column("expiry", sa.Date(), nullable=False, index=True),
        sa.Column("strike", sa.Numeric(10, 2), nullable=True),
        sa.Column("lot_size", sa.Integer(), nullable=False),
        sa.Column("tick", sa.Numeric(6, 2), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_table(
        "fno_series",
        sa.Column("token", sa.String(16), primary_key=True),
        sa.Column("interval", sa.String(8), primary_key=True),
        sa.Column("exchange", sa.String(8), nullable=False),
        sa.Column("data", sa.LargeBinary(), nullable=False),
        sa.Column("oi", sa.LargeBinary(), nullable=True),
        sa.Column("count", sa.Integer(), nullable=False),
        sa.Column("first_ts", sa.BigInteger(), nullable=True),
        sa.Column("last_ts", sa.BigInteger(), nullable=True),
        sa.Column("filled_to", sa.Date(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )


def downgrade() -> None:
    op.drop_table("fno_series")
    op.drop_table("fno_contracts")
