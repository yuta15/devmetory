"""Local SQLite lifecycle, database lock and quality report persistence."""
from contextlib import closing, contextmanager
from pathlib import Path
import fcntl
import sqlite3
import uuid

from ._collection import CollectionStore
from ._read_model import open_read_model
from ._schema import LEGACY_ORIGIN, SCHEMA

DEFAULT_DB = Path(__file__).resolve().parents[2] / 'analytics.sqlite3'


@contextmanager
def _database_lock(db):
    with db.with_name(db.name + '.lock').open('a') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        yield


@contextmanager
def _connect(db):
    with closing(sqlite3.connect(db, timeout=30)) as connection:
        connection.execute('PRAGMA foreign_keys=ON')
        connection.executescript(SCHEMA)
        with connection:
            created = connection.execute(
                'INSERT OR IGNORE INTO collection_origin VALUES (1,?)', (str(uuid.uuid4()),)
            ).rowcount
            if created:
                connection.execute(LEGACY_ORIGIN)
        yield connection


class LocalDatabase:
    def __init__(self, path, connection):
        self._path = path
        self._connection = connection
        self.collection = CollectionStore(connection)

    def read(self):
        return open_read_model(self._path)

    def save_quality(self, checks, inventory):
        with self._connection as connection:
            connection.execute('CREATE TABLE IF NOT EXISTS classification_inventory(name TEXT PRIMARY KEY, count INTEGER)')
            connection.execute('CREATE TABLE IF NOT EXISTS quality_checks(name TEXT,expected TEXT,actual TEXT,status TEXT)')
            connection.execute('DELETE FROM classification_inventory')
            connection.executemany('INSERT INTO classification_inventory VALUES (?,?)', inventory)
            connection.execute('DELETE FROM quality_checks')
            connection.executemany('INSERT INTO quality_checks VALUES (?,?,?,?)', checks)

    def backup(self, target):
        with closing(sqlite3.connect(target)) as copy:
            self._connection.backup(copy)


@contextmanager
def open_database(db=DEFAULT_DB, *, create=False):
    path = Path(db).expanduser().resolve()
    if not create and not path.is_file():
        raise ValueError('Database does not exist. Run make collect first.')
    with _database_lock(path), _connect(path) as connection:
        yield LocalDatabase(path, connection)
