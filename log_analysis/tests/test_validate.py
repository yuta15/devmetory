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
