"""Collect metadata only; never persist prompts, arguments or tool output."""
import json
from . import structured
from datetime import datetime, timezone
SCHEMA='''CREATE TABLE IF NOT EXISTS agent_meta(session_id TEXT PRIMARY KEY REFERENCES sessions(session_id) ON DELETE CASCADE,parent_id TEXT,role TEXT,source TEXT);
CREATE TABLE IF NOT EXISTS activity(session_id TEXT REFERENCES sessions(session_id) ON DELETE CASCADE,line_no INTEGER,timestamp TEXT,kind TEXT,name TEXT,call_id TEXT,model TEXT,effort TEXT,PRIMARY KEY(session_id,line_no));'''
def extract(path):
    users=structured.user_rows(path)
    model=effort=None; parent=role=source=None; rows=[]
    with path.open(encoding='utf-8') as f:
        for n,line in enumerate(f,1):
            try: e=json.loads(line)
            except json.JSONDecodeError:
                if not line.endswith('\n'): break
                raise
            p=e.get('payload') or {}; t=e.get('type'); k=p.get('type'); name=cid=None
            if t=='session_meta':
                s=p.get('source'); source=s if isinstance(s,str) else 'structured' if isinstance(s,dict) else None
                sub=s.get('subagent',{}) if isinstance(s,dict) else {}; source='subagent' if isinstance(s,dict) and 'subagent' in s else source; spawn=sub.get('thread_spawn',{}) if isinstance(sub,dict) else {}; spawn=spawn if isinstance(spawn,dict) else {}
                parent=p.get('parent_thread_id') or spawn.get('parent_thread_id'); role=p.get('agent_role') or spawn.get('agent_role'); model=p.get('model') or model
            if t=='turn_context':
                model=p.get('model'); effort=p.get('effort') or p.get('reasoning_effort'); k='context'
            elif t=='response_item' and k=='message' and p.get('role')=='user':
                # Generic user-role records are not evidence of human authorship.
                k=users.get(n,('user_message_fallback',None))[0]
            elif t=='response_item' and k in ('function_call','custom_tool_call','function_call_output','custom_tool_call_output'):
                name=p.get('name'); cid=p.get('call_id'); k='tool_result' if k.endswith('output') else 'tool_call'
            elif t=='event_msg' and k=='user_message':
                k=users.get(n,('user_message_fallback',None))[0]
            elif t=='event_msg' and k in ('agent_message','task_started','task_complete','turn_started','turn_complete','turn_aborted','context_compacted','inter_agent_communication','token_count'): pass
            elif t=='compacted': k='compacted'
            else: continue
            stamp=e.get('timestamp');
            if not stamp: continue
            stamp=datetime.fromisoformat(stamp.replace('Z','+00:00')).astimezone(timezone.utc).isoformat()
            rows.append((n,stamp,k,name,cid,model if isinstance(model,str) else None,effort if isinstance(effort,str) else None))
    # Prefer explicit user events for the entire session. Generic user-role
    # messages may include injected context; retain separately, not as human input.
    return (parent if isinstance(parent,str) else None,role if isinstance(role,str) else None,source),rows
