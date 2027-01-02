import unittest,tempfile,json,sqlite3
from pathlib import Path
from ..collector import collect
from ..display_evidence import read_evidence
from ..validate import validate
class StructuredTest(unittest.TestCase):
    def test_modern(self):
        with tempfile.TemporaryDirectory() as d:
            p=Path(d); log=p/'a.jsonl'; db=p/'db'; stamp='2026-12-29T00:00:00Z'
            def e(t,p): return {'type':t,'timestamp':stamp,'payload':p}
            def user(prov,time): return e('response_item',{'type':'message','role':'user','content':[{'text':'hello'}],'internal_chat_message_metadata_passthrough':{'turn_id':'t','create_time':time,'content_item_metadata':[{'provenance':{'type':prov}}]}})
            cmd=e('event_msg',{'type':'item_completed','thread_id':'a','turn_id':'t','started_at_ms':1,'completed_at_ms':10,'item':{'id':'c','type':'CommandExecution','command':'cat README.md','cwd':d,'status':'completed','exit_code':0,'aggregated_output':'読込','parsed_cmd':[{'type':'unknown'}]}})
            repeated = e('event_msg', {'type': 'item_completed', 'thread_id': 'a', 'turn_id': 't', 'item': {
                'type': 'CommandExecution', 'id': 'repeated', 'status': 'completed', 'exit_code': 0,
                'command': 'cat twice.txt twice.txt', 'parsed_cmd': [{'type': 'read', 'path': 'twice.txt'}],
                'aggregated_output': 'repeat', 'cwd': d,
            }})
            log.write_text('\n'.join(map(json.dumps,[e('session_meta',{'id':'a','cwd':d}),user('user',1),user('user',1),user('agents_md',2),user('user',3),cmd,cmd,repeated]))+'\n')
            self.assertEqual(collect(p,db=db)['behavior_errors'],0)
            self.assertFalse(any(x[3]=='error' for x in validate(db,p)))
            with sqlite3.connect(db) as c:
                self.assertEqual(c.execute("SELECT COUNT(*) FROM activity WHERE kind='user_message'").fetchone()[0],2)
                self.assertEqual(c.execute('SELECT COUNT(*) FROM structured_events').fetchone()[0],2)
                self.assertEqual(c.execute("SELECT COUNT(*) FROM behavior WHERE kind='read'").fetchone()[0],2)
                self.assertEqual(c.execute("SELECT COUNT(*) FROM analysis_behavior WHERE kind='read_file' AND line_no=8").fetchone()[0], 2)
                self.assertEqual(c.execute("SELECT target,amount FROM analysis_behavior WHERE kind='read_bytes'").fetchall(),
                                 [(str(p / 'README.md'), len('読込'.encode('utf-8')))])
                self.assertNotIn('読込', ''.join(c.iterdump()))
                path_status = log.stat()
                source = {'path': str(log), 'size': path_status.st_size, 'mtime': str(path_status.st_mtime_ns),
                          'agent': 'codex', 'commands': [6], 'prompt': 2}
                self.assertEqual(read_evidence([source], 0), {
                    'commands': [{'command': 'cat README.md', 'count': 1}], 'count': 1,
                    'page': 0, 'prompt': 'hello', 'unavailable': 0,
                })
                self.assertEqual(read_evidence([{**source, 'mtime': '0'}], 0)['unavailable'], 1)
                c.execute('DELETE FROM structured_events')
            self.assertTrue(any(x[3]=='error' for x in validate(db,p)))
