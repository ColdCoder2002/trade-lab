"""telegram alert links and strategy auto paper-trading settings

Revision ID: 0016
Revises: 0015
"""

import sqlalchemy as sa
from alembic import op

revision = "0016"
down_revision = "0015"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "telegram_links",
        sa.Column(
            "user_id",
            sa.Integer(),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column("chat_id", sa.BigInteger(), nullable=True),
        sa.Column("code", sa.String(16), nullable=True, unique=True),
        sa.Column("code_expires", sa.BigInteger(), nullable=True),
        sa.Column("alerts", sa.String(80), nullable=False),
        sa.Column("linked_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.create_table(
        "paper_auto",
        sa.Column(
            "user_id",
            sa.Integer(),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column("enabled", sa.Boolean(), nullable=False),
        sa.Column("strategies", sa.Text(), nullable=False),
        sa.Column("universe", sa.String(20), nullable=False),
        sa.Column("per_trade", sa.Numeric(14, 2), nullable=False),
        sa.Column("last_run", sa.Date(), nullable=True),
        sa.Column("last_note", sa.String(200), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )


def downgrade() -> None:
    op.drop_table("paper_auto")
    op.drop_table("telegram_links")
