import unittest,tempfile,json,sqlite3
from pathlib import Path
from ..collector import collect
from ..validate import validate
class StructuredTest(unittest.TestCase):
    def test_modern(self):
        with tempfile.TemporaryDirectory() as d:
            p=Path(d); log=p/'a.jsonl'; db=p/'db'; stamp='2026-12-29T00:00:00Z'
            def e(t,p): return {'type':t,'timestamp':stamp,'payload':p}
            def user(prov,time): return e('response_item',{'type':'message','role':'user','content':[{'text':'hello'}],'internal_chat_message_metadata_passthrough':{'turn_id':'t','create_time':time,'content_item_metadata':[{'provenance':{'type':prov}}]}})
            cmd=e('event_msg',{'type':'item_completed','thread_id':'a','turn_id':'t','started_at_ms':1,'completed_at_ms':10,'item':{'id':'c','type':'CommandExecution','command':'cat README.md','cwd':d,'status':'completed','exit_code':0,'parsed_cmd':[{'type':'unknown'}]}})
            log.write_text('\n'.join(map(json.dumps,[e('session_meta',{'id':'a','cwd':d}),user('user',1),user('user',1),user('agents_md',2),user('user',3),cmd,cmd]))+'\n')
            self.assertEqual(collect(p,db=db)['behavior_errors'],0)
            self.assertFalse(any(x[3]=='error' for x in validate(db,p)))
            with sqlite3.connect(db) as c:
                self.assertEqual(c.execute("SELECT COUNT(*) FROM activity WHERE kind='user_message'").fetchone()[0],2)
                self.assertEqual(c.execute('SELECT COUNT(*) FROM structured_events').fetchone()[0],1)
                self.assertEqual(c.execute("SELECT COUNT(*) FROM behavior WHERE kind='read'").fetchone()[0],1)
                c.execute('DELETE FROM structured_events')
            self.assertTrue(any(x[3]=='error' for x in validate(db,p)))
