"""F&O paper wallet: keep trading after 3 stop-losses in a row (off unless switched on)

Revision ID: 0037
Revises: 0036
"""

import sqlalchemy as sa
from alembic import op

revision = "0037"
down_revision = "0036"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "fno_paper_accounts",
        sa.Column("keep_trading", sa.Boolean(), nullable=False, server_default=sa.false()),
    )


def downgrade() -> None:
    op.drop_column("fno_paper_accounts", "keep_trading")
