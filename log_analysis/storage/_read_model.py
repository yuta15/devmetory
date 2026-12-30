"""Read access to the local analysis tables and views."""
from contextlib import closing, contextmanager
from pathlib import Path
import re
import sqlite3


class AnalysisReader:
    def __init__(self, connection):
        self._connection = connection

    def _select(self, query, parameters):
        if not re.match(r'\s*SELECT\b', query, re.IGNORECASE):
            raise ValueError('Analysis queries must use SELECT')
        return self._connection.execute(query, parameters)

    def rows(self, query, parameters=()):
        yield from self._select(query, parameters)

    def first(self, query, parameters=()):
        return self._select(query, parameters).fetchone()

    def integrity(self):
        return self._connection.execute('PRAGMA integrity_check').fetchone()[0]

    def foreign_key_violations(self):
        return len(self._connection.execute('PRAGMA foreign_key_check').fetchall())


@contextmanager
def open_read_model(db):
    uri = Path(db).resolve().as_uri() + '?mode=ro'
    with closing(sqlite3.connect(uri, uri=True)) as connection:
        connection.execute('PRAGMA query_only=ON')
        connection.execute('BEGIN')
        yield AnalysisReader(connection)
