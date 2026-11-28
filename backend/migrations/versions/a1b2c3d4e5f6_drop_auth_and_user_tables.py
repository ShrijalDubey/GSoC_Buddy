"""drop_auth_and_user_tables

Revision ID: a1b2c3d4e5f6
Revises: f2a3b4c5d6e7
Create Date: 2026-11-27 23:45:00.000000

"""
from typing import Sequence, Union
from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = 'a1b2c3d4e5f6'
down_revision: Union[str, Sequence[str], None] = 'f2a3b4c5d6e7'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

TABLES_TO_DROP = [
    'user_preferences',
    'user_repo_history',
    'beginner_issue_feedback',
    'issue_difficulty_feedback',
    'issue_claims',
    'mapping_feedback',
    'user_profiles',
    'users',
]


def upgrade() -> None:
    conn = op.get_bind()
    insp = sa.inspect(conn)
    existing = set(insp.get_table_names())

    for tbl in TABLES_TO_DROP:
        if tbl in existing:
            op.drop_table(tbl)


def downgrade() -> None:
    # Account tables are preserved on the `with-auth` branch.
    pass
