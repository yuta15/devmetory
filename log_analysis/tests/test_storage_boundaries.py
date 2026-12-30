from contextlib import closing, redirect_stdout
from io import StringIO
from pathlib import Path
import sqlite3
import tempfile
import unittest
from unittest.mock import patch

from ..collector import collect
from ..local_sources import sources
from ..snapshot import snapshot
from ..storage import StorageError, open_database, open_read_model
from .test_adapters_and_hooks import codex_rows, write_rows


class StorageBoundariesTest(unittest.TestCase):
    def test_partial_activity_write_rolls_back_but_usage_is_kept(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            db = root / 'data.sqlite3'
            write_rows(root / 'a.jsonl', codex_rows(root))
            row = (2, '2026-12-29T00:00:00+00:00', 'token_count', None, None, None, None)
            with patch('log_analysis.adapters.codex.activity.extract', return_value=((None, None, 'cli'), [row, row])):
                with redirect_stdout(StringIO()):
                    self.assertEqual(collect(root, db=db)['activity_errors'], 1)
            with open_read_model(db) as reader:
                self.assertEqual(reader.first('SELECT total_tokens FROM token_usage_events'), (5,))
                self.assertEqual(reader.first('SELECT COUNT(*) FROM activity'), (0,))
                self.assertEqual(reader.first('SELECT COUNT(*) FROM agent_meta'), (0,))
            self.assertEqual(collect(root, db=db)['updated'], 1)

    def test_quality_report_is_atomic_and_reader_cannot_update(self):
        with tempfile.TemporaryDirectory() as tmp:
            db = Path(tmp) / 'data.sqlite3'
            checks = [('first', '0', '0', 'pass')]
            with open_database(db, create=True) as database:
                database.save_quality(checks, [('users', 0)])
                with self.assertRaises(StorageError):
                    database.save_quality([], [('duplicate', 0), ('duplicate', 1)])
                with database.read() as reader:
                    self.assertEqual(list(reader.rows('SELECT * FROM quality_checks')), checks)
                    self.assertEqual(list(reader.rows('SELECT * FROM classification_inventory')), [('users', 0)])
                    with self.assertRaises(ValueError):
                        reader.first('DELETE FROM quality_checks RETURNING name')

    def test_snapshot_keeps_previous_copy_when_validation_rejects_source_db(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            db = root / 'data.sqlite3'
            frontend = root / 'frontend'
            write_rows(root / 'a.jsonl', codex_rows(root))
            collect(root, db=db)
            selected = sources('codex', root)
            with redirect_stdout(StringIO()):
                self.assertEqual(snapshot(db, frontend, selected), 0)
            published = frontend / 'public' / 'analytics.sqlite3'
            before = published.read_bytes()
            with closing(sqlite3.connect(db)) as connection, connection:
                connection.execute('UPDATE token_usage_events SET total_tokens=6')
            with redirect_stdout(StringIO()):
                self.assertEqual(snapshot(db, frontend, selected), 1)
            self.assertEqual(published.read_bytes(), before)
            with open_read_model(db) as reader:
                self.assertEqual(reader.first("SELECT status FROM quality_checks WHERE name='Monotonic session total mismatch'"),
                                 ('error',))
