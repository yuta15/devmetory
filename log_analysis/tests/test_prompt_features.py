import os
import sqlite3
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from .. import classification as pf
from .. import classification as work
from ..collector import collect
from ..validate import validate
from .test_v26 import put,event

class AnalysisFeatures(unittest.TestCase):
    def test_morphology(self):
        a=pf.terms('設計書を作成しました。APIを修正してください。')
        self.assertIn('作成',a)
        self.assertIn('修正',a)
        self.assertIn('api',a)
        self.assertNotIn('する',a)
        self.assertIn('設計',a)
        b=pf.terms('設計書を作成する。')
        self.assertIn('作成',set(a)&set(b))
        self.assertEqual(pf.terms('> secretword\n```\nsecretcode\n```\nhttps://example.com/secreturl'),{})
        self.assertTrue(all(len(x)==64 for x in pf.features('設計してください')))
    def test_profile_override_recollection(self):
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp); db=root/'db'; custom=root/'profile.json'
            custom.write_text('{"file_rules":[{"category":"design","scope":"inside_cwd","path_glob":"plans/*.md"}],"intent_patterns":{"design":"青写真を描く"}}')
            self.assertEqual(work.classify_path(str(root/'plans/a.md'),tmp)[0],'documentation')
            put(root,'a',[event('event_msg',{'type':'user_message','message':'青写真を描く'})])
            collect(root,db=db)
            self.assertEqual(collect(root,db=db)['unchanged'],1)
            with patch.dict(os.environ,{'CODEX_ANALYTICS_PROFILE':str(custom)}):
                self.assertEqual(work.classify_path(str(root/'plans/a.md'),tmp)[0],'design')
                self.assertIn('design',work.intent_hints('青写真を描く'))
                self.assertEqual(collect(root,db=db)['updated'],1)
                self.assertFalse([r for r in validate(db,root) if r[3]=='error'])
    def test_initial_prompt_and_child(self):
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp);db=root/'db'
            put(root,'a',[event('event_msg',{'type':'user_message','message':'設計書を作成'}),event('event_msg',{'type':'user_message','message':'後続の追加指示 keywordneverpersist'})],source='cli')
            put(root,'b',[event('event_msg',{'type':'user_message','message':'設計書を作成'})],source={'subagent':{'thread_spawn':{'parent_thread_id':'a'}}})
            self.assertEqual(collect(root,db=db)['behavior_errors'],0)
            with sqlite3.connect(db) as c:
                self.assertEqual(c.execute('SELECT session_id,line_no FROM prompt_meta').fetchall(),[('a',2)])
                self.assertEqual(dict(c.execute('SELECT feature,count FROM prompt_features')),pf.features('設計書を作成'))
                self.assertNotIn(b'keywordneverpersist',db.read_bytes())
                c.execute('UPDATE prompt_features SET count=count+1')
            self.assertEqual(next(r[3] for r in validate(db,root) if r[0]=='Initial human prompt feature mismatch'),'error')
