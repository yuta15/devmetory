import tempfile, unittest, json, sqlite3
from pathlib import Path
from ..collector import collect
from ..validate import validate
class QualityTest(unittest.TestCase):
    def test_reconciliation_and_corruption(self):
        with tempfile.TemporaryDirectory() as d:
            p=Path(d); db=p/'db.sqlite'; log=p/'a.jsonl'
            meta={'type':'session_meta','payload':{'id':'a','cwd':d}}
            def event(n): return {'type':'event_msg','timestamp':'2026-12-28T16:00:00Z','payload':{'type':'token_count','info':{'total_token_usage':{'input_tokens':n,'output_tokens':0,'total_tokens':n}}}}
            log.write_text('\n'.join(map(json.dumps,[meta,event(10),event(30)]))+'\n'); collect(p,db=db)
            self.assertFalse(any(x[3]=='error' for x in validate(db,p)))
            with sqlite3.connect(db) as c:
                self.assertEqual(c.execute('SELECT local_day,SUM(total_tokens) FROM analysis_events GROUP BY local_day').fetchone(),('2026-12-29',30))
                c.execute('UPDATE token_usage_events SET total_tokens=0')
            self.assertTrue(any(x[3]=='error' for x in validate(db,p)))

    def test_snapshot_refreshes_log_appended_after_collection(self):
        from ..local_sources import sources
        from ..snapshot import snapshot
        from .test_activity_attribution import command
        from .test_adapters_and_hooks import codex_rows, write_rows

        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            log = root / 'run.jsonl'
            db = root / 'analytics.sqlite3'
            frontend = root / 'frontend'
            rows = codex_rows(root)
            write_rows(log, rows)
            self.assertEqual(collect(root, db=db)['inserted'], 1)
            write_rows(log, [*rows, command('later')])
            errors = {name: actual for name, _, actual, status in validate(db, root) if status == 'error'}
            self.assertEqual(errors, {'Source changed since collection': '1'})
            selected = sources('codex', root)
            self.assertEqual(snapshot(db, frontend, selected, retry_changed=True), 0)
            published = frontend / 'public' / 'analytics.sqlite3'
            with sqlite3.connect(published) as connection:
                self.assertEqual(connection.execute('SELECT COUNT(*) FROM structured_events').fetchone(), (1,))
            with sqlite3.connect(db) as connection:
                connection.execute('DELETE FROM structured_events')
            self.assertEqual(snapshot(db, frontend, selected, retry_changed=True), 1)
            with sqlite3.connect(published) as connection:
                self.assertEqual(connection.execute('SELECT COUNT(*) FROM structured_events').fetchone(), (1,))
