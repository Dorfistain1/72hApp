import sqlite3
from pathlib import Path

import pytest

from litcrawler import db

MIGRATIONS_DIR = Path(__file__).resolve().parents[1] / "migrations"


@pytest.fixture
def conn(tmp_path) -> sqlite3.Connection:
    c = db.connect(tmp_path / "test.db", migrations_dir=MIGRATIONS_DIR)
    yield c
    c.close()
