"""add_user_profile_columns_and_indices

Revision ID: f2a3b4c5d6e7
Revises: e1f49a2b5c8d
Create Date: 2026-11-06 12:00:00.000000

"""
from typing import Sequence, Union
from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = 'f2a3b4c5d6e7'
down_revision: Union[str, Sequence[str], None] = 'e1f49a2b5c8d'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    conn = op.get_bind()
    insp = sa.inspect(conn)

    # 1. Add missing profile columns to user_profiles
    existing_profile_cols = {c['name'] for c in insp.get_columns('user_profiles')} if 'user_profiles' in insp.get_table_names() else set()
    
    cols_to_add = [
        ('domains', sa.Column('domains', sa.Text(), server_default='[]', nullable=True)),
        ('experience', sa.Column('experience', sa.String(length=50), server_default='beginner', nullable=True)),
        ('goal', sa.Column('goal', sa.String(length=50), server_default='gsoc', nullable=True)),
        ('hours_per_week', sa.Column('hours_per_week', sa.String(length=50), server_default='5-10', nullable=True)),
        ('timeline', sa.Column('timeline', sa.String(length=50), server_default='3_months', nullable=True)),
        ('org_size', sa.Column('org_size', sa.String(length=50), server_default='any', nullable=True)),
        ('roles', sa.Column('roles', sa.Text(), server_default='["code"]', nullable=True)),
        ('onboarding_completed', sa.Column('onboarding_completed', sa.Integer(), server_default='0', nullable=True)),
    ]

    for name, col in cols_to_add:
        if name not in existing_profile_cols:
            op.add_column('user_profiles', col)

    # 2. Add performance indices
    indices = [
        ('idx_repo_history_user', 'user_repo_history', ['user_id']),
        ('idx_issue_claims_user', 'issue_claims', ['user_id']),
        ('idx_files_repo', 'files', ['repo_id']),
        ('idx_edges_repo', 'edges', ['repo_id']),
        ('idx_issues_repo', 'issues', ['repo_id']),
        ('idx_mappings_repo_issue', 'mappings', ['repo_id', 'issue_id']),
    ]

    for idx_name, tbl, cols in indices:
        if tbl in insp.get_table_names():
            existing_idx = {i['name'] for i in insp.get_indexes(tbl)}
            if idx_name not in existing_idx:
                try:
                    op.create_index(idx_name, tbl, cols)
                except Exception:
                    pass


def downgrade() -> None:
    conn = op.get_bind()
    insp = sa.inspect(conn)

    indices = [
        ('idx_mappings_repo_issue', 'mappings'),
        ('idx_issues_repo', 'issues'),
        ('idx_edges_repo', 'edges'),
        ('idx_files_repo', 'files'),
        ('idx_issue_claims_user', 'issue_claims'),
        ('idx_repo_history_user', 'user_repo_history'),
    ]
    for idx_name, tbl in indices:
        if tbl in insp.get_table_names():
            existing_idx = {i['name'] for i in insp.get_indexes(tbl)}
            if idx_name in existing_idx:
                op.drop_index(idx_name, table_name=tbl)

    if 'user_profiles' in insp.get_table_names():
        existing_profile_cols = {c['name'] for c in insp.get_columns('user_profiles')}
        for col in ['onboarding_completed', 'roles', 'org_size', 'timeline', 'hours_per_week', 'goal', 'experience', 'domains']:
            if col in existing_profile_cols:
                op.drop_column('user_profiles', col)
