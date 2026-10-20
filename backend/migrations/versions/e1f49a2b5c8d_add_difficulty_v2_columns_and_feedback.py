"""add_difficulty_v2_columns_and_feedback

Revision ID: e1f49a2b5c8d
Revises: 40705711049b
Create Date: 2026-10-20 11:00:00.000000

"""
from typing import Sequence, Union
from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = 'e1f49a2b5c8d'
down_revision: Union[str, Sequence[str], None] = '40705711049b'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    conn = op.get_bind()
    insp = sa.inspect(conn)
    existing_cols = {c['name'] for c in insp.get_columns('issues')}

    if 'difficulty_score' not in existing_cols:
        op.add_column('issues', sa.Column('difficulty_score', sa.Float(), nullable=True))
    if 'difficulty_reasons' not in existing_cols:
        op.add_column('issues', sa.Column('difficulty_reasons', sa.Text(), nullable=True))
    if 'difficulty_confidence' not in existing_cols:
        op.add_column('issues', sa.Column('difficulty_confidence', sa.Float(), nullable=True))
    if 'difficulty_version' not in existing_cols:
        op.add_column('issues', sa.Column('difficulty_version', sa.Integer(), server_default='2', nullable=True))
    if 'reactions' not in existing_cols:
        op.add_column('issues', sa.Column('reactions', sa.Integer(), server_default='0', nullable=True))
    if 'author_association' not in existing_cols:
        op.add_column('issues', sa.Column('author_association', sa.String(length=32), nullable=True))

    existing_tables = set(insp.get_table_names())
    if 'issue_difficulty_feedback' not in existing_tables:
        op.create_table(
            'issue_difficulty_feedback',
            sa.Column('id', sa.Integer(), primary_key=True, autoincrement=True),
            sa.Column('issue_id', sa.BigInteger(), nullable=False),
            sa.Column('user_id', sa.BigInteger(), sa.ForeignKey('users.id', ondelete='SET NULL'), nullable=True),
            sa.Column('suggested_level', sa.String(length=20), nullable=False),
            sa.Column('created_at', sa.String(length=50), nullable=False)
        )


def downgrade() -> None:
    conn = op.get_bind()
    insp = sa.inspect(conn)
    existing_tables = set(insp.get_table_names())
    if 'issue_difficulty_feedback' in existing_tables:
        op.drop_table('issue_difficulty_feedback')

    existing_cols = {c['name'] for c in insp.get_columns('issues')}
    if 'author_association' in existing_cols:
        op.drop_column('issues', 'author_association')
    if 'reactions' in existing_cols:
        op.drop_column('issues', 'reactions')
    if 'difficulty_version' in existing_cols:
        op.drop_column('issues', 'difficulty_version')
    if 'difficulty_confidence' in existing_cols:
        op.drop_column('issues', 'difficulty_confidence')
    if 'difficulty_reasons' in existing_cols:
        op.drop_column('issues', 'difficulty_reasons')
    if 'difficulty_score' in existing_cols:
        op.drop_column('issues', 'difficulty_score')
