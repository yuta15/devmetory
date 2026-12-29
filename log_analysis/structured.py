"""Observed events, with source identity and no persisted prompt/output bodies."""
import json, hashlib, posixpath, re
from datetime import datetime, timezone
from collections import Counter
from . import work as work_analysis
SCHEMA='''CREATE TABLE IF NOT EXISTS structured_events(session_id TEXT REFERENCES sessions(session_id) ON DELETE CASCADE,line_no INTEGER,thread_id TEXT,item_id TEXT,turn_id TEXT,event_type TEXT,timestamp TEXT,started_ms INTEGER,completed_ms INTEGER,status TEXT,exit_code INTEGER,fingerprint TEXT,PRIMARY KEY(session_id,line_no));
CREATE INDEX IF NOT EXISTS structured_identity ON structured_events(thread_id,item_id);
-- Keep the source rows; only the analysis views choose a canonical copy.
CREATE VIEW IF NOT EXISTS canonical_structured_events AS
SELECT session_id,line_no,thread_id,item_id,turn_id,event_type,timestamp,started_ms,completed_ms,status,exit_code,fingerprint
FROM (
 SELECT e.*,ROW_NUMBER() OVER (
  PARTITION BY CASE WHEN NULLIF(thread_id,'') IS NULL OR NULLIF(item_id,'') IS NULL THEN session_id END,
               CASE WHEN NULLIF(thread_id,'') IS NULL OR NULLIF(item_id,'') IS NULL THEN line_no END,
               thread_id,item_id,fingerprint
  ORDER BY CASE WHEN session_id=thread_id THEN 0 ELSE 1 END,session_id,line_no
 ) AS copy_rank FROM structured_events e
) WHERE copy_rank=1;
CREATE VIEW IF NOT EXISTS analysis_behavior AS
SELECT b.* FROM behavior b
LEFT JOIN structured_events e ON e.session_id=b.session_id AND e.line_no=b.line_no
LEFT JOIN canonical_structured_events c ON c.session_id=b.session_id AND c.line_no=b.line_no
WHERE e.line_no IS NULL OR c.line_no IS NOT NULL;
'''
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
    rows=[]; seen=set(); types=set()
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
            if isinstance(parsed,list) and parsed and all(isinstance(x,dict) and x.get('type') in ('read','list_files','search') for x in parsed):
                ops=[('read' if x['type']=='read' else 'search',[x['path']] if isinstance(x.get('path'),str) else []) for x in parsed]
            else: ops=classify(i.get('command'),work,details)
            resolved=ops or [('other',[])]
            signature=work_analysis.verification_evidence(i.get('command'),work,resolved)
            if signature:
                add('work_verify_run',signature)
                exit_code=i.get('exit_code')
                result='failed' if i.get('status')=='failed' or (type(exit_code) is int and exit_code!=0) else 'exit_zero' if type(exit_code) is int and exit_code==0 else 'unknown'
                add('work_verify_result',result)
            has_unknown=any(a=='other' for a,_ in resolved)
            add('command_classification','partial' if has_unknown and any(a!='other' for a,_ in resolved) else 'unknown' if has_unknown else 'classified')
            for a,b in details: add(a,b)
            for a,targets in ops or [('other',[])]:
                add(a)
                if a in ('read','edit'):
                    for x in set(targets): add(a+'_file',posixpath.normpath(posixpath.join(work,x)))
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
            if op=='unknown': add('unknown_detail','CollabAgentToolCall | 操作種別未対応')
        elif k=='SubAgentActivity':
            # Lifecycle notifications are not equivalent to a tool call.
            kind=i.get('kind')
            add('agent_lifecycle',kind if isinstance(kind,str) else 'unknown')
    return types,rows
