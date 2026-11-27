"""mtf margins: eligible stocks and margin % from the NSE VaR file

Revision ID: 0015
Revises: 0014
"""

import sqlalchemy as sa
from alembic import op

revision = "0015"
down_revision = "0014"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "mtf_margins",
        sa.Column("token", sa.String(16), primary_key=True),
        sa.Column("margin", sa.Numeric(6, 2), nullable=False),
        sa.Column("day", sa.Date(), nullable=False),
    )


def downgrade() -> None:
    op.drop_table("mtf_margins")
