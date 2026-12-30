import csv
import sqlite3
import tempfile
import unittest
from pathlib import Path

from .. import classification as work
from ..adapters.codex.behavior import extract
from ..classification import classify_shell as classify
from ..collector import collect
from ..validate import validate
from .test_v26 import event,item,put,call

class WorkClassification(unittest.TestCase):
    def test_file_category_paths(self):
        cases={
            'AGENTS.md':'agent_guide','.github/instructions/python.instructions.md':'agent_guide',
            '.agents/skills/create-adr/SKILL.md':'skill','.agents/skills/create-adr/references/example.md':'skill',
            '.agents/agents/reviewer.toml':'agent_definition','.codex/agents/coder.md':'agent_definition',
            'docs/specification/project/create.md':'specification','docs/design/system/overview.md':'design',
            'docs/adr/application/0001.md':'adr','src/design/service.py':'source',
            'frontend/src/charts/chart.tsx':'source','tests/test_service.py':'test','frontend/src/App.test.tsx':'test',
            '.github/workflows/test.yml':'ci','Dockerfile':'infrastructure','docker-compose.yaml':'infrastructure',
            'terraform/main.tf':'infrastructure','charts/app/Chart.yaml':'infrastructure','Makefile':'build_config',
            'uv.lock':'dependency','package.json':'dependency','.env.example':'config','README.md':'documentation',
            'node_modules/pkg/index.js':'generated','data/data.jsonl':'data','a.unknown':'unknown',
            'src/skills/registry.py':'source'
        }
        for path,expected in cases.items():
            with self.subTest(path=path): self.assertEqual(work.classify_path('/repo/'+path,'/repo'),(expected,'inside_cwd'))
        self.assertEqual(work.classify_path('/other/AGENTS.md','/repo'),('agent_guide','outside_cwd'))
        self.assertEqual(work.classify_path('/repo2/tests/module.py','/repo')[1],'outside_cwd')
    def test_lexical_intent_hints(self):
        self.assertEqual(work.intent_hints('設計を作成して、実装して'),('design','implementation'))
        self.assertIn('review',work.intent_hints('Review the PR'))
        self.assertIn('investigation',work.intent_hints('エラーの原因を調査して'))
        self.assertEqual(work.intent_hints('ありがとう\n> 実装して\n```py\nレビューして\n```'),('unclassified',))
        self.assertEqual(work.intent_hints('設計'),('unclassified',))
    def test_verification_signature(self):
        command='uv run pytest tests/test_api.py'
        signature=work.verification_evidence(command,'/repo',classify(command,'/repo'))
        self.assertTrue(signature.startswith('test:'))
        self.assertEqual(signature,work.verification_evidence(command,'/repo',classify(command,'/repo')))
        self.assertNotEqual(signature,work.verification_evidence(command,'/other',classify(command,'/other')))
        self.assertTrue(work.verification_evidence('uv run ruff check','/repo',classify('uv run ruff check','/repo')).startswith('lint:'))
        self.assertTrue(work.verification_evidence('python3.12 -m unittest','/repo',classify('python3.12 -m unittest','/repo')).startswith('test:'))
        self.assertIsNone(work.verification_evidence('npm install test','/repo',classify('npm install test','/repo')))
        self.assertIsNone(work.verification_evidence('ruff format','/repo',classify('ruff format','/repo')))
    def test_phase_mixed_and_unknown(self):
        actions=[(1,'t','read',None,None),(1,'t','search',None,None),(2,'t','edit',None,None),(2,'t','test',None,None),(3,'t','other',None,None)]
        self.assertEqual([r[3] for r in work.phase_rows(actions)],['investigate','mixed','unknown'])
    def test_legacy_static_evidence(self):
        with tempfile.TemporaryDirectory() as tmp:
            p=Path(tmp)
            put(p,'legacy',[call('exec_command',{'cmd':'cat AGENTS.md'}),call('exec_command',{'cmd':'make test'}),call('exec_command',{'cmd':'make test'}),event('event_msg',{'type':'user_message','message':'実装して'})],source='cli')
            rows=extract(p/'legacy.jsonl',tmp)
            self.assertEqual(len([r for r in rows if r[2]=='work_verify_run']),2)
            self.assertFalse([r for r in rows if r[2]=='work_verify_result'])
            self.assertEqual([r[5:] for r in work.file_rows(rows,tmp)],[('inside_cwd','static')])
    def test_modern_canonical_and_audit(self):
        with tempfile.TemporaryDirectory() as tmp:
            p=Path(tmp); db=p/'db'
            shared=item('z','r','CommandExecution',command='cat AGENTS.md',cwd=tmp,status='completed',exit_code=0)
            put(p,'a',[shared],source={'subagent':{'thread_spawn':{'parent_thread_id':'z'}}})
            put(p,'z',[
                event('event_msg',{'type':'user_message','message':'実装して。テストを実行して。'}),
                shared,shared,item('z','t1','CommandExecution',command='uv run pytest',cwd=tmp,status='failed',exit_code=1),
                item('z','c','FileChange',changes={'src/api.py':{}},status='completed'),
                item('z','t2','CommandExecution',command='uv run pytest',cwd=tmp,status='completed',exit_code=0)
            ],source='cli')
            self.assertEqual(collect(p,db=db)['behavior_errors'],0)
            validation=validate(db,p)
            self.assertFalse([r for r in validation if r[3]=='error'],validation)
            with sqlite3.connect(db) as c:
                self.assertEqual(c.execute("SELECT count(*) FROM work_file_events WHERE category='agent_guide'").fetchone()[0],2)
                self.assertEqual(c.execute("SELECT session_id,category,evidence FROM analysis_work_files ORDER BY line_no").fetchall(),[('z','agent_guide','observed'),('z','source','observed')])
                self.assertEqual(c.execute("SELECT target FROM analysis_behavior WHERE kind='work_verify_result' ORDER BY line_no").fetchall(),[('failed',),('exit_zero',)])
                signatures=c.execute("SELECT target FROM analysis_behavior WHERE kind='work_verify_run'").fetchall()
                self.assertEqual(len(signatures),2);self.assertEqual(signatures[0],signatures[1])
                self.assertEqual(c.execute("SELECT target FROM analysis_behavior WHERE kind='work_intent_hint' ORDER BY target").fetchall(),[('implementation',),('verification',)])
                # Mutated classification has to be caught by the validation gate.
                c.execute("UPDATE work_file_events SET category='test' WHERE category='source'")
            checks=validate(db,p)
            self.assertEqual(next(r[3] for r in checks if r[0]=='Work file evidence mismatch'),'error')
    def test_manual_samples(self):
        from ..audit_samples import samples,score
        with tempfile.TemporaryDirectory() as tmp:
            p=Path(tmp); db=p/'db'; out=p/'work.csv'
            put(p,'a',[event('event_msg',{'type':'user_message','message':'実装して。秘匿文字列 xyz'}),item('a','c','CommandExecution',command='cat AGENTS.md',cwd=tmp)])
            collect(p,db=db)
            self.assertEqual(samples(db,out,work_only=True),2)
            self.assertNotIn('秘匿文字列',out.read_text())
            with out.open(newline='') as f:
                r=csv.DictReader(f);fields=r.fieldnames;rows=list(r)
            self.assertEqual({r['domain'] for r in rows},{'file','intent'})
            for row in rows: row['expected']=row['predicted']
            with out.open('w',newline='') as f:
                w=csv.DictWriter(f,fieldnames=fields);w.writeheader();w.writerows(rows)
            totals,labels=score(out)
            self.assertEqual(totals['file'],[1,1,1]);self.assertEqual(totals['intent'],[1,1,1])
