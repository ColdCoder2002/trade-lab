"""NSE F&O bhavcopy days for the simulator; simulator runs start at a fill / order id

Revision ID: 0029
Revises: 0028
"""

import sqlalchemy as sa
from alembic import op

revision = "0029"
down_revision = "0028"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "fno_bhav_days",
        sa.Column("day", sa.Date(), primary_key=True),
        sa.Column("payload", sa.LargeBinary(), nullable=False),
        sa.Column("built_at", sa.DateTime(timezone=True), nullable=False),
    )
    for col in ("fill_from", "order_from"):
        op.add_column(
            "fno_sim_accounts",
            sa.Column(col, sa.Integer(), nullable=False, server_default="0"),
        )


def downgrade() -> None:
    op.drop_column("fno_sim_accounts", "order_from")
    op.drop_column("fno_sim_accounts", "fill_from")
    op.drop_table("fno_bhav_days")
