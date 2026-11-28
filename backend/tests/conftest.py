"""Test session setup: ensures database tables exist on fresh engines (e.g. sqlite:///:memory:)."""
import pytest
from backend.db import init_db


@pytest.fixture(scope="session", autouse=True)
def _init_test_database():
    init_db()
