import sqlite3
import os
from contextlib import contextmanager


def get_db_path(scan_path: str) -> str:
    return os.path.join(scan_path, ".photo-curator.db")


def init_db(db_path: str):
    with sqlite3.connect(db_path, timeout=30) as conn:
        conn.execute("PRAGMA journal_mode=WAL")
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS images (
                id              INTEGER PRIMARY KEY AUTOINCREMENT,
                file_path       TEXT UNIQUE NOT NULL,
                hash            TEXT,
                file_size       INTEGER,
                last_modified   REAL,
                exif_date       TEXT,
                review_status   TEXT NOT NULL DEFAULT 'unreviewed',
                width           INTEGER,
                height          INTEGER
            )
            """
        )
        conn.execute(
            """
            CREATE INDEX IF NOT EXISTS idx_images_hash ON images (hash)
            """
        )
        conn.execute(
            """
            CREATE INDEX IF NOT EXISTS idx_images_status ON images (review_status)
            """
        )
        conn.commit()


@contextmanager
def get_db(db_path: str):
    conn = sqlite3.connect(db_path, timeout=30)
    conn.execute("PRAGMA journal_mode=WAL")
    conn.row_factory = sqlite3.Row
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()
