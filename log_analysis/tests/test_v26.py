import json
import sqlite3
import tempfile
import unittest
from pathlib import Path
from ..adapters.codex.behavior import extract
from ..classification import classify_shell as classify
from ..collector import collect
from ..validate import validate

STAMP='2026-12-29T00:00:00Z'
def event(t,p): return {'type':t,'timestamp':STAMP,'payload':p}
def item(thread,i,typ,**kwargs):
    return event('event_msg',{'type':'item_completed','thread_id':thread,'turn_id':'turn','item':{'type':typ,'id':i,**kwargs}})
def put(root,session,events,**meta):
    (root/(session+'.jsonl')).write_text(''.join(json.dumps(e)+'\n' for e in [event('session_meta',{'id':session,'cwd':str(root),**meta}),*events]))
def call(name,args=None):
    return event('response_item',{'type':'function_call','name':name,'arguments':json.dumps(args or {})})

class CanonicalEvents(unittest.TestCase):
    def test_dedup_owner_same_id_other_thread_and_missing_identity(self):
        with tempfile.TemporaryDirectory() as tmp:
            p=Path(tmp); db=p/'db'
            shared=item('z','c','CommandExecution',command='cat a.md',cwd=tmp,status='completed')
            missing=item(None,None,'CommandExecution',command='cat b.md',cwd=tmp,status='completed')
            put(p,'a',[shared,shared,missing])
            put(p,'z',[shared,item('z','different','CommandExecution',command='cat c.md',cwd=tmp,status='completed'),missing])
            put(p,'q',[item('q','c','CommandExecution',command='cat a.md',cwd=tmp,status='completed')])
            self.assertEqual(collect(p,db=db)['behavior_errors'],0)
            checks=validate(db,p)
            self.assertFalse([r for r in checks if r[3]=='error'],checks)
            with sqlite3.connect(db) as c:
                self.assertEqual(c.execute('SELECT COUNT(*) FROM structured_events').fetchone()[0],6)
                self.assertEqual(c.execute('SELECT COUNT(*) FROM canonical_structured_events').fetchone()[0],5)
                self.assertEqual(c.execute("SELECT session_id FROM canonical_structured_events WHERE thread_id='z' AND item_id='c'").fetchall(),[('z',)])
                self.assertEqual(c.execute("SELECT COUNT(*) FROM analysis_behavior WHERE kind='read'").fetchone()[0],5)
                self.assertEqual(c.execute("SELECT count FROM classification_inventory WHERE name='duplicate_structured_copies'").fetchone()[0],1)
                c.execute("DELETE FROM behavior WHERE session_id='z' AND kind='observed_event'")
            self.assertTrue(any(r[3]=='error' for r in validate(db,p)))
    def test_conflicts_block_publication(self):
        with tempfile.TemporaryDirectory() as tmp:
            p=Path(tmp); db=p/'db'
            put(p,'a',[item('b','same','CommandExecution',command='cat a')])
            put(p,'b',[item('b','same','CommandExecution',command='cat b')])
            collect(p,db=db)
            checks={r[0]:r for r in validate(db,p)}
            self.assertEqual(checks['Conflicting structured identities'][2:],('1','error'))
    def test_agent_sources_are_separate(self):
        with tempfile.TemporaryDirectory() as tmp:
            p=Path(tmp)
            events=[call('spawn_agent'),call('wait_agent'),call('followup_task'),call('send_message'),call('wait'),
                    item('a','s','CollabAgentToolCall',tool='SpawnAgent',status='completed'),
                    item('a','w','CollabAgentToolCall',tool='Wait',status='completed'),
                    item('a','m','CollabAgentToolCall',tool='SendInput',status='completed'),
                    item('a','u','CollabAgentToolCall',tool='Unexpected',status='completed'),
                    item('a','l','SubAgentActivity',kind='Started')]
            put(p,'a',events)
            rows=extract(p/'a.jsonl',tmp)
            self.assertEqual([r[3] for r in rows if r[2]=='agent_request'],['spawn','wait','followup','message'])
            self.assertEqual([r[3] for r in rows if r[2]=='agent_observed'],['spawn','wait','message','unknown'])
            self.assertEqual([r[3] for r in rows if r[2]=='agent_lifecycle'],['Started'])
            self.assertNotIn('agent_status',[r[2] for r in rows])
    def test_child_legacy_input_not_human(self):
        with tempfile.TemporaryDirectory() as tmp:
            p=Path(tmp); db=p/'db'
            put(p,'child',[event('event_msg',{'type':'user_message','message':'delegated'})],source={'subagent':{'thread_spawn':{'parent_thread_id':'parent'}}})
            collect(p,db=db)
            with sqlite3.connect(db) as c:
                self.assertEqual(c.execute("SELECT kind FROM activity").fetchall(),[('user_message_child',)])
            self.assertFalse(any(r[3]=='error' for r in validate(db,p)))

class ShellSubset(unittest.TestCase):
    def test_static_cases(self):
        cases={
            "cat 'x && y.md' | grep '>'":['read','search'],
            "cat a.md 2>/dev/null":['read'],
            "env FOO=bar command git status":['git'],
            "FOO=bar uv run pytest":['test'],
            "sed -n '1,20p' README.md":['read'],
            "sed -i '' 's/a/b/' README.md":['edit'],
            "python3.12 script.py":['execution'],
            "pnpm install":['dependency'],
            "npm run build":['build'],
            "docker compose ps":['infrastructure'],
            "sqlite3 test.db 'SELECT 1'":['database'],
            "echo '$(not executed)'":['shell_control'],
            "cat file # a comment\nrg x":['read','search'],
        }
        for code,expected in cases.items():
            with self.subTest(code=code):
                self.assertEqual([k for k,_ in classify(code,'/repo')],expected)
    def test_complex_unresolved(self):
        for code in ['cat $(echo a)','if true; then cat a; fi','cat <<EOF\na\nEOF','for x in a; do cat "$x"; done']:
            with self.subTest(code=code):
                details=[]
                self.assertEqual(classify(code,'/repo',details),[])
                self.assertTrue(details)
    def test_paths(self):
        self.assertEqual(classify("cat 'a && b.md' 2>/dev/null",'/repo'),[('read',['a && b.md'])])
        self.assertEqual(classify('cd sub && cat a.md','/repo'),[('read',['/repo/sub/a.md'])])
        self.assertEqual(classify('cat "$FILE"','/repo'),[('read',[])])

class ManualReview(unittest.TestCase):
    def test_sample_and_score(self):
        from ..audit_samples import samples,score
        import csv
        with tempfile.TemporaryDirectory() as tmp:
            p=Path(tmp); db=p/'db'; out=p/'sample.csv'
            put(p,'a',[event('event_msg',{'type':'user_message','message':'secret prompt'}),item('a','c','CommandExecution',command='cat private.md'),item('a','x','CollabAgentToolCall',tool='Wait')])
            collect(p,db=db)
            self.assertEqual(samples(db,out),3)
            self.assertNotIn('secret prompt',out.read_text())
            self.assertNotIn('private.md',out.read_text())
            with out.open(newline='') as f:
                reader=csv.DictReader(f); fields=reader.fieldnames; rows=list(reader)
            for row in rows: row['expected']=row['predicted']
            with out.open('w',newline='') as f:
                w=csv.DictWriter(f,fieldnames=fields);w.writeheader();w.writerows(rows)
            totals,labels=score(out)
            self.assertEqual(totals['user'],[1,1,1])
            self.assertEqual(labels[('agent','wait')],[1,0,0])
