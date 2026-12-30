"""Independent inventory of Codex source evidence."""
import json
from pathlib import Path

from ...source import SourceInventory


def inventory(path):
    users=set(); calls=set(); generic=0; modern={}; event_keys=set(); expected_events=set(); child=False; legacy=set()
    with Path(path).open(encoding="utf-8") as stream:
        for n,line in enumerate(stream,1):
            try: e=json.loads(line)
            except ValueError:
                if not line.endswith('\n'): break
                raise
            p=e.get('payload') or {}; typ=e.get('type'); k=p.get('type')
            if typ=='session_meta':
                src=p.get('source'); child=bool(p.get('parent_thread_id') or (isinstance(src,dict) and 'subagent' in src) or src=='subagent')
            if not e.get('timestamp'): continue
            if typ=='event_msg' and k=='item_completed' and isinstance(p.get('item'),dict):
                i=p['item']; import hashlib
                fp=hashlib.sha256(json.dumps(i,sort_keys=True,ensure_ascii=False).encode()).hexdigest(); key=(p.get('thread_id'),i.get('id'),fp)
                if not all(key[:2]) or key not in event_keys:
                    expected_events.add((n,*key,i.get('type')))
                event_keys.add(key)
            if typ=='response_item' and k=='message' and p.get('role')=='user' and not child:
                m=p.get('internal_chat_message_metadata_passthrough') or {}; m=m if isinstance(m,dict) else {}; content=p.get('content') or []; md=m.get('content_item_metadata') or []
                if isinstance(content,list) and isinstance(md,list) and len(content)==len(md) and md:
                    texts=[x.get('text') for x,y in zip(content,md) if isinstance(x,dict) and isinstance(y,dict) and (y.get('provenance') or {}).get('type')=='user' and isinstance(x.get('text'),str)]
                    if texts:
                        key=(m.get('turn_id'),m.get('create_time'),tuple(texts)) if m.get('turn_id') and m.get('create_time') is not None else (n,)
                        modern.setdefault(key,n)
            if typ=='event_msg' and k=='user_message':
                legacy.add(n)
                if not child: users.add(n)
            if typ=='response_item' and k=='message' and p.get('role')=='user': generic+=1
            if typ=='response_item' and k in ('function_call','custom_tool_call'): calls.add(n)
    if not legacy: users=set(modern.values())
    return SourceInventory(users, {n: 1 for n in calls}, generic, expected_events)
