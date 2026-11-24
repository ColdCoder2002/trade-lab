"""signal board: proven stats per stock, board days and rows

Revision ID: 0011
Revises: 0010
"""

import sqlalchemy as sa
from alembic import op

revision = "0011"
down_revision = "0010"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "strategy_proven",
        sa.Column("token", sa.String(16), primary_key=True),
        sa.Column("data", sa.Text(), nullable=False),
        sa.Column("first_ts", sa.BigInteger(), nullable=False),
        sa.Column("last_ts", sa.BigInteger(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_table(
        "board_days",
        sa.Column("day", sa.Date(), primary_key=True),
        sa.Column("score_version", sa.Integer(), nullable=False),
        sa.Column("stocks", sa.Integer(), nullable=False),
        sa.Column("done", sa.Boolean(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_table(
        "board_rows",
        sa.Column("day", sa.Date(), primary_key=True),
        sa.Column("token", sa.String(16), primary_key=True),
        sa.Column("side", sa.String(4), primary_key=True),
        sa.Column("score", sa.SmallInteger(), nullable=False),
        sa.Column("families", sa.String(80), nullable=False),
        sa.Column("hits", sa.Text(), nullable=False),
        sa.Column("close", sa.BigInteger(), nullable=False),
        sa.Column("change_bp", sa.Integer(), nullable=False),
    )


def downgrade() -> None:
    op.drop_table("board_rows")
    op.drop_table("board_days")
    op.drop_table("strategy_proven")
