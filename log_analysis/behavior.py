"""Conservative, local-only extraction. Never execute logged commands."""
import json, re, shlex, posixpath, subprocess, atexit
from pathlib import Path
from datetime import datetime, timezone
SCHEMA='''CREATE TABLE IF NOT EXISTS behavior_meta(session_id TEXT PRIMARY KEY REFERENCES sessions(session_id) ON DELETE CASCADE,version INTEGER);
CREATE TABLE IF NOT EXISTS behavior(session_id TEXT REFERENCES sessions(session_id) ON DELETE CASCADE,line_no INTEGER,timestamp TEXT,kind TEXT,target TEXT,amount INTEGER);
CREATE INDEX IF NOT EXISTS behavior_session ON behavior(session_id,timestamp);'''
VERSION=10
from . import structured
from . import work as work_analysis
_parser=None
def js_calls(code):
    global _parser
    if _parser is None:
        _parser=subprocess.Popen(["node",str(Path(__file__).with_name("js_extract.cjs"))],stdin=subprocess.PIPE,stdout=subprocess.PIPE,text=True,encoding="utf-8")
        atexit.register(_parser.terminate)
    _parser.stdin.write(json.dumps(code)+"\n"); _parser.stdin.flush()
    line=_parser.stdout.readline()
    if not line: raise ValueError("JavaScript parser unavailable: run make setup")
    return json.loads(line)

def normalize_inner_args(tool, value):
    if isinstance(value, dict):
        return value
    if isinstance(value, str):
        try:
            decoded = json.loads(value)
        except ValueError:
            decoded = None
        if isinstance(decoded, dict):
            return decoded
        if tool in ('exec_command', 'shell_command', 'shell'):
            return {'cmd': value}
        if tool == 'apply_patch':
            return {'patch': value}
    if isinstance(value, list) and tool in ('exec_command', 'shell_command', 'shell') and all(isinstance(x, str) for x in value):
        return {'cmd': value}
    return {}

def extract(path,cwd):
    rows=[]; calls={}; user_map=structured.user_rows(path)
    def add(n,t,k,target=None,amount=None): rows.append((n,t,k,target,amount))
    def normalize(p,work): return posixpath.normpath(posixpath.join(work,p))
    with path.open(encoding="utf-8") as stream:
        for n,line in enumerate(stream,1):
            try: e=json.loads(line)
            except json.JSONDecodeError:
                if not line.endswith('\n'): break
                raise
            p=e.get('payload') or {}; k=p.get('type'); t=e.get('timestamp')
            if not t: continue
            t=datetime.fromisoformat(t.replace('Z','+00:00')).astimezone(timezone.utc).isoformat()
            if e.get('type')=='event_msg' and k=='user_message':
                text=p.get('message');
                if isinstance(text,str):
                    add(n,t,'prompt_chars',amount=len(text)); add(n,t,'prompt_lines',amount=len(text.splitlines())); add(n,t,'prompt_code_blocks',amount=text.count('```')//2)
            if e.get('type')!='response_item': continue
            if k in ('function_call_output','custom_tool_call_output'):
                output=p.get('output'); cid=p.get('call_id')
                if isinstance(output,str):
                    add(n,t,'output_chars',amount=len(output)); m=re.search(r'(?m)^(?:Process exited with code|Exit code):?\s*(-?\d+)\b',output)
                    if m and cid in calls: add(n,t,'exit_failure' if int(m[1]) else 'exit_success',calls[cid])
                continue
            if k not in ('function_call','custom_tool_call'): continue
            name=p.get('name') or ''; args=p.get('arguments',p.get('input','')); obj={}
            if isinstance(args,str):
                try: obj=json.loads(args)
                except ValueError: pass
            elif isinstance(args,dict): obj=args
            if not isinstance(obj,dict): obj={}
            work=obj.get('workdir') or cwd
            if not isinstance(work,str): work=cwd
            raw_name=name
            name=name.split('.')[-1].split('__')[-1]
            add(n,t,'tool_call',name)
            actions=[]
            agent={name: 'agent_'+structured.agent_operation(name) for name in ('spawn_agent','followup_task','send_message','send_input','wait_agent','list_agents','interrupt_agent','close_agent','resume_agent')}
            def shell(cmd,w):
                details=[]
                result=classify(cmd,w,details)
                for kind,target in details: add(n,t,kind,target)
                evidence=work_analysis.verification_evidence(cmd,w,result)
                if evidence: add(n,t,'work_verify_run',evidence)
                return result
            if name=='exec' and k=='custom_tool_call' and isinstance(args,str) and not obj:
                inners=js_calls(args)
                if not inners: add(n,t,'unknown_detail','exec | 静的ツール参照なし・構文未対応')
                for inner in inners:
                    if not isinstance(inner,dict) or not isinstance(inner.get('name'),str):
                        actions.append(('other',[])); continue
                    tool=inner['name']; a=normalize_inner_args(tool,inner.get('args')); w=a.get('workdir') or cwd
                    if not isinstance(w,str): w=cwd
                    add(n,t,'inner_tool',tool)
                    if tool in ('exec_command','shell_command','shell'):
                        parsed=shell(a.get('cmd',a.get('command')),w) or [('other',[])]
                        actions.extend((kind,[normalize(x,w) for x in targets]) for kind,targets in parsed)
                    elif tool=='apply_patch':
                        patch=a.get('patch') or ''
                        actions.append(('edit',[normalize(x,w) for x in re.findall(r'^\*\*\* (?:Add|Update|Delete) File: (.+)$',patch,re.M)]) if isinstance(patch,str) and patch else ('other',[]))
                    elif tool in agent:
                        add(n,t,'agent_inner_reference',structured.agent_operation(tool)); actions.append((agent[tool],[]))
                    elif tool=='tool_discovery': actions.append(('tool_discovery',[]))
                    elif tool in ('web__run','view_image'): actions.append(('external_docs',[]))
                    elif tool in ('write_stdin','clock__curr_time','wait'): actions.append(('tool_control',[]))
                    elif tool.startswith('mcp__context7__'): actions.append(('external_docs',[]))
                    elif tool.startswith('mcp__'): actions.append(('external_tool',[]))
                    else: actions.append(('other',[])); add(n,t,'unknown_detail',tool+' | 未対応内部ツール')
            elif name=='apply_patch':
                patch=obj.get('patch',args if isinstance(args,str) else '')
                actions=[('edit',re.findall(r'^\*\*\* (?:Add|Update|Delete) File: (.+)$',patch,re.M) if isinstance(patch,str) else [])]
            elif name in ('exec','exec_command','shell_command','shell'):
                cmd=next((obj[x] for x in ('cmd','command','script','code') if x in obj),None)
                if cmd is None and isinstance(args,str) and not obj: cmd=args
                actions=shell(cmd,work)
            elif name in agent:
                add(n,t,'agent_request',structured.agent_operation(name)); actions=[(agent[name],[])]
            elif name=='request_user_input_async': actions=[('user_request',[])]
            elif name=='sleep': actions=[('sleep',[])]
            elif name in ('wait','write_stdin','curr_time'): actions=[('tool_control',[])]
            elif name in ('web_run','web_search','view_image') or raw_name=='web__run' or 'context7' in raw_name: actions=[('external_docs',[])]
            elif raw_name.startswith('mcp__'): actions=[('external_tool',[])]
            if not actions: actions=[('other',[])]
            if any(k=='other' for k,_ in actions) and not any(r[0]==n and r[2]=='unknown_detail' for r in rows[-max(1,len(actions)*5+10):]): add(n,t,'unknown_detail',name+' | 操作未特定')
            if all(k=='other' for k,_ in actions): add(n,t,'unclassified_tool',name)
            else: add(n,t,'classified_tool',name)
            calls[p.get('call_id')]=actions[0][0]
            for kind,targets in actions:
                add(n,t,kind)
                if kind.startswith('agent_'): add(n,t,'agent')
                for target in set(targets):
                    if kind in ('read','edit'): add(n,t,'read_file' if kind=='read' else 'edit_file',normalize(target,work or cwd))
    types, observed = structured.actions(path,cwd,classify)
    # Keep outer-call inventory separate from observed operations. For modern logs,
    # do not mix static inner references with completed operation counts.
    if types:
        keep={'tool_call','classified_tool','unclassified_tool','inner_tool','output_chars','user_request','sleep','tool_discovery','tool_control','agent_request','agent_inner_reference'}
        rows=[r for r in rows if r[2] in keep]
    rows=[r for r in rows if not r[2].startswith('prompt_')]
    for n,e in structured.records(path):
        if n in user_map:
            kind,text=user_map[n]
            if kind=='user_message':
                for hint in work_analysis.intent_hints(text): rows.append((n,structured.stamp(e),'work_intent_hint',hint,None))
            if kind=='user_message' and isinstance(text,str):
                for k,v in [('prompt_chars',len(text)),('prompt_lines',len(text.splitlines())),('prompt_code_blocks',text.count('```')//2)]: rows.append((n,structured.stamp(e),k,None,v))
    combined=rows+observed
    return combined+work_analysis.phase_rows(combined)


def classify(cmd,work,details=None):
    if details is None: details=[]
    if isinstance(cmd,list) and all(isinstance(x,str) for x in cmd):
        if len(cmd)>=3 and posixpath.basename(cmd[0]) in ('bash','sh','zsh') and cmd[1] in ('-c','-lc'): cmd=cmd[2]
        else: cmd=shlex.join(cmd)
    if not isinstance(cmd,str) or not cmd.strip():
        details.append(('unknown_detail','shell | 引数なし・動的引数')); return []
    from .shell_scan import split_commands
    try: groups=split_commands(cmd)
    except ValueError:
        details.append(('unknown_detail','shell | 複雑な構文')); return []
    out=[]
    original_work=work
    for group in groups:
        parts=list(group)
        while parts and re.match(r'^[A-Za-z_][A-Za-z0-9_]*=',parts[0]): parts.pop(0)
        if not parts:
            out.append(('shell_control',[])); continue
        exe=posixpath.basename(parts[0]); rest=parts[1:]; kind='other'; targets=[]
        if exe in ('bash','sh','zsh') and len(rest)>=2 and rest[0] in ('-c','-lc'):
            out.extend(classify(rest[1],work,details)); continue
        if exe=='cd':
            # Relative paths after cd cannot be resolved safely here.
            work=posixpath.normpath(posixpath.join(work,rest[0])) if work and len(rest)==1 and not re.search(r'[$*?~]',rest[0]) else None; continue
        if exe=='command' and rest and rest[0] in ('-v','-V'):
            out.append(('inspection',[])); continue
        if exe in ('command','env'):
            if exe=='command' and rest and rest[0]=='--': rest=rest[1:]
            if exe=='env':
                if rest and rest[0] in ('-i','--ignore-environment'): rest=rest[1:]
                while rest and re.match(r'^[A-Za-z_][A-Za-z0-9_]*=',rest[0]): rest=rest[1:]
            if rest and not rest[0].startswith('-'):
                nested=classify(shlex.join(rest),work,details)
                out.extend((k,[posixpath.normpath(posixpath.join(work,x)) for x in paths] if work and work!=original_work else paths) for k,paths in nested); continue
            if not rest: out.append(('inspection',[])); continue
        if exe in ('cat','head','tail','less','nl','sed'):
            kind='read'
            if exe=='cat': targets=[x for x in rest if not x.startswith('-')]
            elif exe=='sed' and len(rest)>=2 and rest[0]=='-n' and re.fullmatch(r'(?:[0-9]+|\$)(?:,(?:[0-9]+|\$))?p',rest[1]): targets=rest[2:]
            elif exe=='sed' and rest and (rest[0]=='-i' or rest[0].startswith('-i.')): kind='edit'; targets=[]
            elif exe=='sed': kind='execution'
            elif len(rest)==1: targets=rest
            elif len(rest)==3 and rest[0] in ('-n','-c') and rest[1].isdigit(): targets=[rest[2]]
            targets=[x for x in targets if x and not x.startswith('-') and not re.search(r'[$*?\[~\n]',x) and (work is not None or x.startswith('/'))]
        elif exe in ('rg','grep','find','ls','fd'): kind='search'
        elif work_analysis.verification_family(parts): kind='test'
        elif exe=='gh' and rest:
            kind='external_tool'
        elif exe in ('sort','wc','cut','uniq','awk','test','which','ps','du','date'): kind='inspection'
        elif exe in ('mv','cp','mkdir','rmdir'): kind='filesystem'
        elif exe=='git':
            kind='git'
            sub=next((x for x in rest if x in ('status','diff','show','log','commit','push','pull','fetch','branch','checkout','switch','add','restore','reset','merge','rebase','rev-parse','ls-files','remote','stash','tag','clone','worktree','blame')), 'その他')
            details.append(('git_detail',sub))
        elif exe in ('uv','npm','pnpm','yarn','pip','pip3') and any(x in ('install','add','remove','sync','lock','update','uninstall') for x in rest[:2]): kind='dependency'
        elif exe in ('npm','pnpm','yarn','make','uv','go','cargo') and any(x in ('build','compile') for x in rest[:3]): kind='build'
        elif exe in ('ruff','eslint','prettier','tsc','uv','npm','pnpm','yarn','make','go','cargo') or re.fullmatch(r'python(?:[0-9]+(?:\.[0-9]+)*)?',exe) or exe in ('node','ruby','codex','xargs','bash','sh','zsh','chrome-headless-shell'): kind='execution'
        elif exe in ('docker','docker-compose','kubectl','terraform'): kind='infrastructure'
        elif exe in ('curl','wget'): kind='external_tool'
        elif exe=='sqlite3': kind='database'
        elif exe=='jq': kind='inspection'
        elif exe in ('export','unset','exit','set','source','.'): kind='shell_control'
        elif exe in ('rm','trash','touch','chmod','chown','ln'): kind='filesystem'
        elif exe=='pwd': kind='inspection'
        elif exe in ('echo','printf','true','false'): kind='shell_control'
        if kind=='other': details.append(('unknown_detail',(exe if re.fullmatch(r'[A-Za-z0-9_.+-]{1,80}',exe) else 'shell') + ' | 未対応コマンド・引数'))
        if work and work!=original_work:
            targets=[posixpath.normpath(posixpath.join(work,x)) for x in targets]
        out.append((kind,targets))
    return out
