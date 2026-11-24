"""journal rule v2: ATR stop, trailing exit, size segment and sector mood

Revision ID: 0013
Revises: 0012
"""

import sqlalchemy as sa
from alembic import op

revision = "0013"
down_revision = "0012"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table("journal_entries") as b:
        b.add_column(sa.Column("cap", sa.String(6), nullable=False, server_default=""))
        b.add_column(sa.Column("bench", sa.String(20), nullable=False, server_default=""))
        b.add_column(sa.Column("sector", sa.String(20), nullable=False, server_default=""))
        b.add_column(sa.Column("sector_mood", sa.String(10), nullable=False, server_default=""))
        b.add_column(sa.Column("atr_pct", sa.Numeric(6, 2), nullable=True))
        b.add_column(sa.Column("trail_pct", sa.Numeric(6, 2), nullable=False, server_default="10"))
        b.add_column(sa.Column("exit_day", sa.Date(), nullable=True))
        b.add_column(sa.Column("exit_price", sa.BigInteger(), nullable=True))
        b.add_column(sa.Column("exit_ret", sa.Integer(), nullable=True))
        b.add_column(sa.Column("exit_reason", sa.String(8), nullable=True))
        b.add_column(sa.Column("held", sa.Integer(), nullable=True))
        b.alter_column("target_pct", existing_type=sa.Numeric(6, 2), nullable=True)
        b.drop_column("first_hit")
        b.drop_column("first_hit_day")


def downgrade() -> None:
    with op.batch_alter_table("journal_entries") as b:
        b.add_column(sa.Column("first_hit_day", sa.Date(), nullable=True))
        b.add_column(sa.Column("first_hit", sa.String(8), nullable=True))
        b.alter_column("target_pct", existing_type=sa.Numeric(6, 2), nullable=False)
        for col in (
            "held",
            "exit_reason",
            "exit_ret",
            "exit_price",
            "exit_day",
            "trail_pct",
            "atr_pct",
            "sector_mood",
            "sector",
            "bench",
            "cap",
        ):
            b.drop_column(col)
