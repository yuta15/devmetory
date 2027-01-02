"""Conservative, local-only extraction. Never execute logged commands."""
import json, re, shlex, posixpath, subprocess, atexit
from pathlib import Path
from datetime import datetime, timezone
from . import structured
from ... import classification as work_analysis
from ...classification import classify_shell as classify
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
    rows=[]; calls={}; commands={}; user_map=structured.user_rows(path)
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
            if (e.get('type')=='event_msg' and k in ('task_started','turn_started','task_complete',
                    'turn_complete','turn_aborted','context_compacted')) or e.get('type')=='compacted' or n in user_map:
                add(n,t,'process_boundary')
            if n in user_map:
                cue=work_analysis.process_cue(user_map[n][1],instruction=True)
                if cue: add(n,t,'process_cue',cue)
            elif e.get('type')=='response_item' and k=='message' and p.get('role')=='assistant' and p.get('phase')=='commentary':
                content=p.get('content')
                if isinstance(content,list):
                    first=next((part['text'] for part in content if isinstance(part,dict) and isinstance(part.get('text'),str)),None)
                    cue=work_analysis.process_cue(first)
                    if cue: add(n,t,'process_cue',cue)
            if e.get('type')=='event_msg' and k=='user_message':
                text=p.get('message');
                if isinstance(text,str):
                    add(n,t,'prompt_chars',amount=len(text)); add(n,t,'prompt_lines',amount=len(text.splitlines())); add(n,t,'prompt_code_blocks',amount=text.count('```')//2)
            if e.get('type')!='response_item': continue
            if k in ('function_call_output','custom_tool_call_output'):
                output=p.get('output'); cid=p.get('call_id')
                if isinstance(output,str):
                    add(n,t,'output_chars',amount=len(output)); m=re.search(r'(?m)^(?:Process exited with code|Exit code):?\s*(-?\d+)\b',output)
                    if m and cid in calls:
                        call_line,operation=calls[cid]
                        code=int(m[1])
                        add(n,t,'exit_failure' if code else 'exit_success',operation)
                        add(call_line,t,'process_result','failed' if code else 'exit_zero',n)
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
                previous=work_analysis.previous_command(commands,cmd,work,n)
                if previous is not None: add(n,t,'process_command_repeat',amount=previous)
                if any(kind=='git' for kind,_ in actions): add(n,t,'process_workdir',posixpath.normpath(work))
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
            if p.get('call_id'):
                calls[p['call_id']]=(n,actions[0][0])
            for kind,targets in actions:
                add(n,t,kind)
                if kind.startswith('agent_'): add(n,t,'agent')
                for target in targets if kind=='read' else dict.fromkeys(targets):
                    if kind in ('read','edit'): add(n,t,'read_file' if kind=='read' else 'edit_file',normalize(target,work or cwd))
    types, observed = structured.actions(path,cwd,classify)
    # Keep outer-call inventory separate from observed operations. For modern logs,
    # do not mix static inner references with completed operation counts.
    if types:
        keep={'tool_call','classified_tool','unclassified_tool','inner_tool','output_chars','user_request','sleep','tool_discovery','tool_control','agent_request','agent_inner_reference','process_cue','process_boundary'}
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


