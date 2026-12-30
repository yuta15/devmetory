import unittest,json,tempfile
from pathlib import Path
from ..classification import classify_shell as classify
from ..adapters.codex.activity import extract

class GoldenClassification(unittest.TestCase):
    def test_commands(self):
        cases={'cat README.md':['read'],'rg --files':['search'],'git diff':['git'],'uv run pytest':['test'],'pnpm test':['test'],'gh pr view 1':['external_tool'],'wc -l':['inspection'],'mv a b':['filesystem'],'command git status':['git'],'cat a\nrg x':['read','search'],'if true; then cat a; fi':[],'python3 script.py':['execution']}
        for cmd,expected in cases.items():
            with self.subTest(cmd=cmd): self.assertEqual([k for k,_ in classify(cmd,'/repo')],expected)
    def test_user_events(self):
        with tempfile.TemporaryDirectory() as d:
            p=Path(d)/'log'; stamp='2026-12-29T00:00:00Z'
            events=[('event_msg',{'type':'user_message','message':'hello'}),('response_item',{'type':'message','role':'user','content':[{'type':'input_text','text':'context'}]}),('event_msg',{'type':'inter_agent_communication'}),('event_msg',{'type':'user_message','message':'again'})]
            p.write_text(''.join(json.dumps({'type':t,'timestamp':stamp,'payload':v})+'\n' for t,v in events))
            _,rows=extract(p)
            self.assertEqual([r[0] for r in rows if r[2]=='user_message'],[1,4])
            self.assertEqual([r[0] for r in rows if r[2]=='user_message_fallback'],[2])
