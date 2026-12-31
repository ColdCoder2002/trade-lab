"""F&O pair signals (straddle / strangle): the put beside the call, the best combined price, and
each user's second order

Revision ID: 0038
Revises: 0037
"""

import sqlalchemy as sa
from alembic import op

revision = "0038"
down_revision = "0037"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("fno_watch_signals", sa.Column("token2", sa.String(16)))
    op.add_column("fno_watch_signals", sa.Column("strike2", sa.Numeric(10, 2)))
    op.add_column("fno_watch_signals", sa.Column("peak", sa.Numeric(12, 2)))
    # batch: SQLite (tests) cannot add a foreign key to an existing table any other way
    with op.batch_alter_table("fno_watch_sends") as b:
        b.add_column(sa.Column("order2_id", sa.Integer(), nullable=True))
        b.add_column(sa.Column("sold", sa.Boolean(), nullable=False, server_default=sa.false()))
        b.create_foreign_key(
            "fk_fno_watch_sends_order2",
            "fno_paper_orders",
            ["order2_id"],
            ["id"],
            ondelete="SET NULL",
        )


def downgrade() -> None:
    with op.batch_alter_table("fno_watch_sends") as b:
        b.drop_constraint("fk_fno_watch_sends_order2", type_="foreignkey")
        b.drop_column("sold")
        b.drop_column("order2_id")
    op.drop_column("fno_watch_signals", "peak")
    op.drop_column("fno_watch_signals", "strike2")
    op.drop_column("fno_watch_signals", "token2")
