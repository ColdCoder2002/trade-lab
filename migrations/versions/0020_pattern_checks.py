"""pattern hits: the 7 confirmations measured on the day the pattern formed

Revision ID: 0020
Revises: 0019
"""

import sqlalchemy as sa
from alembic import op

revision = "0020"
down_revision = "0019"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("pattern_hits", sa.Column("checks", sa.Text(), nullable=True))


def downgrade() -> None:
    op.drop_column("pattern_hits", "checks")
