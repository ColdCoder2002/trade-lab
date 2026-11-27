"""pattern hits: candlestick patterns found by the nightly scan

Revision ID: 0017
Revises: 0016
"""

import sqlalchemy as sa
from alembic import op

revision = "0017"
down_revision = "0016"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "pattern_hits",
        sa.Column("day", sa.Date(), primary_key=True),
        sa.Column("token", sa.String(16), primary_key=True),
        sa.Column("pattern", sa.String(40), primary_key=True),
        sa.Column("side", sa.String(8), nullable=False),
        sa.Column("state", sa.String(10), nullable=False),
    )


def downgrade() -> None:
    op.drop_table("pattern_hits")
