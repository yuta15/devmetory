"""Observed events, with source identity and no persisted prompt/output bodies."""
import json, hashlib, posixpath, re
from datetime import datetime, timezone
from collections import Counter
from ... import classification as work_analysis
def records(path):
    with path.open(encoding='utf-8') as f:
        for n,line in enumerate(f,1):
            try: yield n,json.loads(line)
            except ValueError:
                if not line.endswith('\n'): break
                raise

def item(e):
    p=e.get('payload') or {}; i=p.get('item')
    return (p,i) if e.get('type')=='event_msg' and p.get('type')=='item_completed' and isinstance(i,dict) else (None,None)
def stamp(e):
    return datetime.fromisoformat(e['timestamp'].replace('Z','+00:00')).astimezone(timezone.utc).isoformat()
def digest(x): return hashlib.sha256(json.dumps(x,sort_keys=True,ensure_ascii=False).encode()).hexdigest()
def extract(path):
    rows=[]; seen=set()
    for n,e in records(path):
        p,i=item(e)
        if i is None or not e.get('timestamp'): continue
        key=(p.get('thread_id'),i.get('id')); fp=digest(i)
        if all(key) and (*key,fp) in seen: continue
        seen.add((*key,fp))
        rows.append((n,*key,p.get('turn_id'),i.get('type'),stamp(e),p.get('started_at_ms'),p.get('completed_at_ms'),i.get('status'),i.get('exit_code'),fp))
    return rows

def user_rows(path):
    seen=set(); result={}; child=False
    for n,e in records(path):
        p=e.get('payload') or {}; t=e.get('type')
        if t=='session_meta':
            s=p.get('source'); child=bool(p.get('parent_thread_id') or (isinstance(s,dict) and 'subagent' in s) or s=='subagent')
        if not e.get('timestamp'): continue
        if t=='event_msg' and p.get('type')=='user_message':
            result[n]=('user_message_child' if child else 'user_message',p.get('message','')); continue
        if t!='response_item' or p.get('type')!='message' or p.get('role')!='user': continue
        m=p.get('internal_chat_message_metadata_passthrough'); m=m if isinstance(m,dict) else {}; c=p.get('content') or []; meta=m.get('content_item_metadata') or []
        if not isinstance(c,list) or not isinstance(meta,list) or len(c)!=len(meta) or not meta: continue
        texts=[x.get('text','') for x,y in zip(c,meta) if isinstance(x,dict) and isinstance(y,dict) and (y.get('provenance') or {}).get('type')=='user' and isinstance(x.get('text'),str)]
        if not texts: continue
        key=(m.get('turn_id'),m.get('create_time'),digest(texts))
        if key[0] and key[1] is not None and key in seen: continue
        seen.add(key); result[n]=('user_message_child' if child else 'user_message','\n'.join(texts))
    if any(e.get('type')=='event_msg' and (e.get('payload') or {}).get('type')=='user_message' for _,e in records(path)):
        # Legacy explicit events take precedence in mixed logs; avoid counting mirrors.
        explicit={n for n,e in records(path) if e.get('type')=='event_msg' and (e.get('payload') or {}).get('type')=='user_message'}
        result={n:v for n,v in result.items() if n in explicit}
    return result

# Keep distinct operations distinct. Unknown enum variants are inventoried, not
# assigned to status just because they are unfamiliar.
AGENT_OPS={
    'spawnagent':'spawn','spawn':'spawn','sendmessage':'message','sendinput':'message',
    'waitagent':'wait','wait':'wait','listagents':'status','getagentstatus':'status',
    'agentstatus':'status','followuptask':'followup','resumeagent':'resume',
    'interruptagent':'interrupt','closeagent':'close',
}
def agent_operation(value):
    if not isinstance(value,str): return 'unknown'
    return AGENT_OPS.get(re.sub(r'[^a-z0-9]', '',value.casefold()),'unknown')

def actions(path,cwd,classify):
    rows=[]; seen=set(); types=set(); commands={}
    for n,e in records(path):
        p,i=item(e)
        if i is None or not e.get('timestamp'): continue
        k=i.get('type'); key=(p.get('thread_id'),i.get('id'),digest(i))
        if all(key[:2]) and key in seen: continue
        seen.add(key); types.add(k); t=stamp(e)
        def add(kind,target=None,amount=None): rows.append((n,t,kind,target,amount))
        add('observed_event',k)
        if i.get('status') in ('completed','failed'): add('observed_'+i['status'],k)
        if isinstance(p.get('started_at_ms'),int) and isinstance(p.get('completed_at_ms'),int) and p['completed_at_ms']>=p['started_at_ms']: add('duration_ms',k,p['completed_at_ms']-p['started_at_ms'])
        if k=='CommandExecution':
            work=i.get('cwd') or cwd; details=[]; parsed=i.get('parsed_cmd'); ops=[]
            command=i.get('command')
            previous=work_analysis.previous_command(commands,command,work,n,p.get('thread_id'))
            if previous is not None: add('process_command_repeat',amount=previous)
            exit_code=i.get('exit_code')
            if type(exit_code) is int: add('process_exit_code',amount=exit_code)
            if isinstance(parsed,list) and parsed and all(isinstance(x,dict) and x.get('type') in ('read','list_files','search') for x in parsed):
                ops=[('read' if x['type']=='read' else 'search',[x['path']] if isinstance(x.get('path'),str) else []) for x in parsed]
                static = classify(command, work)
                if len(static) == len(ops):
                    # The structured path can be the first operand of a read with several paths.
                    for index, ((kind, targets), (static_kind, candidates)) in enumerate(zip(ops, static)):
                        if kind == static_kind == 'read' and targets:
                            paths = {posixpath.normpath(posixpath.join(work, name)) for name in candidates}
                            if posixpath.normpath(posixpath.join(work, targets[0])) in paths:
                                ops[index] = (kind, candidates)
            else: ops=classify(command,work,details)
            resolved=ops or [('other',[])]
            if any(kind=='git' for kind,_ in resolved): add('process_workdir',posixpath.normpath(work))
            signature=work_analysis.verification_evidence(command,work,resolved)
            if signature:
                add('work_verify_run',signature)
                result='failed' if i.get('status')=='failed' or (type(exit_code) is int and exit_code!=0) else 'exit_zero' if type(exit_code) is int and exit_code==0 else 'unknown'
                add('work_verify_result',result)
            has_unknown=any(a=='other' for a,_ in resolved)
            add('command_classification','partial' if has_unknown and any(a!='other' for a,_ in resolved) else 'unknown' if has_unknown else 'classified')
            for a,b in details: add(a,b)
            output = i.get('aggregated_output')
            if (i.get('status') == 'completed' and exit_code == 0 and isinstance(output, str)
                    and len(resolved) == 1 and resolved[0][0] == 'read' and len(resolved[0][1]) == 1):
                path = posixpath.normpath(posixpath.join(work, resolved[0][1][0]))
                add('read_bytes', path, len(output.encode('utf-8')))
            for a,targets in ops or [('other',[])]:
                add(a)
                if a in ('read','edit'):
                    paths = targets if a == 'read' else dict.fromkeys(targets)
                    for name in paths:
                        add(a + '_file', posixpath.normpath(posixpath.join(work, name)))
        elif k=='FileChange':
            add('edit'); changes=i.get('changes');
            if isinstance(changes,dict):
                for x in changes: add('edit_file',posixpath.normpath(posixpath.join(cwd,x)))
        elif k=='McpToolCall': add('external_tool',i.get('tool'))
        elif k in ('WebSearch','ImageView'): add('external_docs')
        elif k=='CollabAgentToolCall':
            tool=i.get('tool')
            op=agent_operation(tool)
            add('collab_tool',tool if isinstance(tool,str) else 'unknown')
            add('agent_observed',op)
            add('agent_'+op); add('agent')
            receivers=i.get('receiver_thread_ids')
            if isinstance(receivers,list):
                for receiver in dict.fromkeys(value for value in receivers if isinstance(value,str)
                                              and re.fullmatch(r'[a-fA-F0-9-]{36}',value)):
                    add('process_agent_target',receiver)
            if op=='unknown': add('unknown_detail','CollabAgentToolCall | 操作種別未対応')
        elif k=='SubAgentActivity':
            # Lifecycle notifications are not equivalent to a tool call.
            kind=i.get('kind')
            add('agent_lifecycle',kind if isinstance(kind,str) else 'unknown')
    return types,rows
