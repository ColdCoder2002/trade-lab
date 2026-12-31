"""F&O strategies: the ones a user hides from testing on the Calls page

Revision ID: 0036
Revises: 0035
"""

import sqlalchemy as sa
from alembic import op

revision = "0036"
down_revision = "0035"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "fno_test_offs",
        sa.Column(
            "user_id",
            sa.Integer(),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column("strategy", sa.String(40), primary_key=True),
    )


def downgrade() -> None:
    op.drop_table("fno_test_offs")
