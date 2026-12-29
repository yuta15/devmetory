import json, tempfile, unittest
from pathlib import Path
from contextlib import closing
from ..collector import collect, connect
class CollectorTest(unittest.TestCase):
    def test_events(self):
        with tempfile.TemporaryDirectory() as tmp:
            p=Path(tmp); log=p/'a.jsonl'; db=p/'db.sqlite'; cwd=str(p/'project')
            def event(i,reason):
                usage={'input_tokens':i*100,'cached_input_tokens':i*80,'output_tokens':i*10,'total_tokens':i*110}
                if reason is not None: usage['reasoning_output_tokens']=reason
                return {'type':'event_msg','timestamp':f'2026-12-29T0{i}:00:00Z','payload':{'type':'token_count','info':{'total_token_usage':usage}}}
            events=[{'type':'session_meta','payload':{'id':'s','cwd':cwd}},event(1,0),event(2,15),event(2,15),event(3,None)]
            log.write_text('\n'.join(map(json.dumps,events))+'\n')
            self.assertEqual(collect(p,cwd,db)['inserted'],1)
            self.assertEqual(collect(p,cwd,db)['unchanged'],1)
            self.assertEqual(collect(p,p/'other',db)['excluded'],1)
            with closing(connect(db)) as c:
                self.assertEqual(c.execute('SELECT reasoning_output_tokens FROM token_usage_events ORDER BY event_no').fetchall(),[(0,),(15,),(None,)])
                self.assertEqual(c.execute('SELECT sum(total_tokens) FROM token_usage_events').fetchone()[0],330)
            with log.open('a') as f: f.write(json.dumps(event(4,20))+'\n')
            self.assertEqual(collect(p,cwd,db)['updated'],1)
            with closing(connect(db)) as c: self.assertEqual(c.execute('SELECT sum(total_tokens) FROM token_usage_events').fetchone()[0],440)

    def test_optional_failure_preserves_usage(self):
        from unittest.mock import patch
        with tempfile.TemporaryDirectory() as tmp:
            p=Path(tmp); db=p/'db.sqlite'; log=p/'a.jsonl'
            log.write_text('\n'.join(map(json.dumps,[{'type':'session_meta','payload':{'id':'s','cwd':tmp}},{'type':'event_msg','timestamp':'2026-12-29T00:00:00Z','payload':{'type':'token_count','info':{'total_token_usage':{'input_tokens':100,'output_tokens':10,'total_tokens':110}}}}]))+'\n')
            from contextlib import redirect_stdout, redirect_stderr
            from io import StringIO
            with patch('log_analysis.behavior.extract',side_effect=TypeError('test')), redirect_stdout(StringIO()), redirect_stderr(StringIO()):
                stats=collect(p,db=db)
            self.assertEqual(stats['behavior_errors'],1)
            with closing(connect(db)) as c:
                self.assertEqual(c.execute('SELECT sum(total_tokens) FROM token_usage_events').fetchone()[0],110)
                self.assertEqual(c.execute('SELECT count(*) FROM behavior_meta').fetchone()[0],0)
            self.assertEqual(collect(p,db=db)['updated'],1)
