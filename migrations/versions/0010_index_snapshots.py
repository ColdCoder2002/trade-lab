"""dated index member snapshots

Revision ID: 0010
Revises: 0009
"""

import sqlalchemy as sa
from alembic import op

revision = "0010"
down_revision = "0009"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "index_snapshots",
        sa.Column("index_symbol", sa.String(40), primary_key=True),
        sa.Column("as_of", sa.Date(), primary_key=True),
        sa.Column("symbols", sa.Text(), nullable=False),
    )


def downgrade() -> None:
    op.drop_table("index_snapshots")
