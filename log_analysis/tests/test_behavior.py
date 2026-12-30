import unittest,tempfile,json
from pathlib import Path
from ..adapters.codex.behavior import extract
class BehaviorTest(unittest.TestCase):
    def test_actions(self):
        with tempfile.TemporaryDirectory() as d:
            p=Path(d)/'log'; stamp='2026-12-29T00:00:00Z'
            def call(cmd): return {'type':'response_item','timestamp':stamp,'payload':{'type':'function_call','name':'exec_command','arguments':json.dumps({'cmd':cmd})}}
            p.write_text('\n'.join(map(json.dumps,[call('cat docs/a.md'),call('cat docs/a.md'),call('cat a | grep x'),call('uv run pytest'),{'type':'event_msg','timestamp':stamp,'payload':{'type':'user_message','message':'abc'}}]))+'\n')
            rows=extract(p,'/repo'); self.assertEqual([r[3] for r in rows if r[2]=='read_file'],['/repo/docs/a.md']*2+['/repo/a']); self.assertEqual(sum(r[2]=='other' for r in rows),0);self.assertEqual(sum(r[2]=='test' for r in rows),1);self.assertIn(3,[r[4] for r in rows if r[2]=='prompt_chars'])
    def test_exec_and_agents(self):
        with tempfile.TemporaryDirectory() as d:
            p=Path(d)/'log'; stamp='2026-12-29T00:00:00Z'
            p.write_text('\n'.join(json.dumps({'type':'response_item','timestamp':stamp,'payload':{'type':'function_call','name':name,'arguments':json.dumps(args)}}) for name,args in [('exec',{'command':'git status && cat README.md | head -10'}),('wait_agent',{}),('send_message',{}),('exec',{'unknown':1})])+'\n')
            rows=extract(p,'/repo'); kinds=[r[2] for r in rows]
            for k in ('git','read','agent_wait','agent_message','unclassified_tool'): self.assertIn(k,kinds)
            self.assertEqual([r[3] for r in rows if r[2]=='read_file'],['/repo/README.md'])
    def test_js_wrapper(self):
        with tempfile.TemporaryDirectory() as d:
            p=Path(d)/'log'; code='const r=await Promise.allSettled([tools.exec_command({cmd:"cat README.md && rg --files",workdir:"/other"}),tools.exec_command({cmd:"git status"})]); tools.mcp__context7__query_docs({query:"x"});'
            p.write_text(json.dumps({'type':'response_item','timestamp':'2026-12-29T00:00:00Z','payload':{'type':'custom_tool_call','name':'exec','input':code}})+'\n')
            rows=extract(p,'/repo'); self.assertIn('/other/README.md',[r[3] for r in rows if r[2]=='read_file']); self.assertEqual(sum(r[2]=='inner_tool' for r in rows),3); self.assertIn('external_docs',[r[2] for r in rows])

    def test_js_argument_variants(self):
        with tempfile.TemporaryDirectory() as d:
            p=Path(d)/'log'
            code='tools.apply_patch("*** Begin Patch\\n*** Update File: a.py\\n*** End Patch"); tools.exec_command("cat README.md"); tools.exec_command(["git","status"]); tools.exec_command(dynamic); tools.exec_command({cmd:"cat b.md"}); tools.mcp__context7__query_docs("query");'
            p.write_text(json.dumps({'type':'response_item','timestamp':'2026-12-29T00:00:00Z','payload':{'type':'custom_tool_call','name':'exec','input':code}})+'\n')
            rows=extract(p,'/repo'); kinds=[r[2] for r in rows]
            self.assertIn('other',kinds); self.assertIn('git',kinds); self.assertIn('external_docs',kinds)
            self.assertIn('/repo/a.py',[r[3] for r in rows if r[2]=='edit_file'])
            self.assertEqual([r[3] for r in rows if r[2]=='read_file'],['/repo/README.md','/repo/b.md'])

    def test_unknown_and_cd(self):
        from ..classification import classify_shell as classify
        details=[]
        self.assertEqual(classify('unknown_command foo','/repo',details),[('other',[])])
        self.assertEqual(details,[('unknown_detail','unknown_command | 未対応コマンド・引数')])
        self.assertEqual(classify('cd sub && cat a.md','/repo'),[('read',['/repo/sub/a.md'])])
