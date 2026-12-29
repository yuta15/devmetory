"""Independent source inventory; no prompt contents persisted."""
import json
from collections import Counter
from pathlib import Path
from . import work
from . import behavior

def audit(c, candidates, check):
    missing_users=missing_calls=bad_partition=0
    explicit=fallback=0
    event_mismatch=0; observed_count=0; observed_mismatch=0
    for sid,(_,path,_) in candidates.items():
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
        explicit+=len(users); fallback+=generic
        actual_events=set(c.execute('SELECT line_no,thread_id,item_id,fingerprint,event_type FROM structured_events WHERE session_id=?',(sid,)))
        event_mismatch+=len(expected_events^actual_events); observed_count+=len(expected_events)
        expected_observed=Counter((n,kind) for n,_,_,_,kind in expected_events)
        actual_observed=Counter(c.execute("SELECT line_no,target FROM behavior WHERE session_id=? AND kind='observed_event'",(sid,)))
        observed_mismatch+=sum((expected_observed-actual_observed).values())+sum((actual_observed-expected_observed).values())
        actual={r[0] for r in c.execute("SELECT line_no FROM activity WHERE session_id=? AND kind='user_message'",(sid,))}
        missing_users+=len(users^actual)
        actual=Counter(r[0] for r in c.execute("SELECT line_no FROM behavior WHERE session_id=? AND kind='tool_call'",(sid,)))
        missing_calls+=sum((actual-Counter(calls)).values())+sum((Counter(calls)-actual).values())
        partition=Counter(r[0] for r in c.execute("SELECT line_no FROM behavior WHERE session_id=? AND kind IN ('classified_tool','unclassified_tool')",(sid,)))
        bad_partition+=sum((partition-Counter(calls)).values())+sum((Counter(calls)-partition).values())
    check('Structured event identity/content mismatch',0,event_mismatch)
    # Reconcile canonical identities independently of the SQL window view.
    # Within a directory-filtered run, compare the selected sources only;
    # global view checks also account for already collected other directories.
    all_rows=list(c.execute('SELECT session_id,line_no,thread_id,item_id,fingerprint,event_type FROM structured_events'))
    expected={}
    for row in all_rows:
        sid,n,thread,item,fp,kind=row
        key=(thread,item,fp) if thread and item else (sid,n,None)
        rank=(sid!=thread,sid,n)
        if key not in expected or rank<expected[key][0]:
            expected[key]=(rank,row)
    canonical={v[1] for v in expected.values()}
    actual=set(c.execute('SELECT session_id,line_no,thread_id,item_id,fingerprint,event_type FROM canonical_structured_events'))
    check('Canonical structured identity mismatch',0,len(canonical^actual))
    check('Structured behavior event mismatch',0,observed_mismatch)
    # Canonical behavior must have exactly one observed_event for each retained event.
    expected_behavior=Counter((sid,n,kind) for sid,n,_,_,_,kind in canonical)
    actual_behavior=Counter(c.execute("SELECT session_id,line_no,target FROM analysis_behavior WHERE kind='observed_event'"))
    check('Canonical behavior event mismatch',0,sum((expected_behavior-actual_behavior).values())+sum((actual_behavior-expected_behavior).values()))
    for typ,kind in [('CommandExecution','command_classification'),('CollabAgentToolCall','agent_observed'),('SubAgentActivity','agent_lifecycle')]:
        wanted=Counter((sid,n) for sid,n,_,_,_,t in canonical if t==typ)
        got=Counter(c.execute('SELECT session_id,line_no FROM analysis_behavior WHERE kind=?',(kind,)))
        check(typ+' classification partition mismatch',0,sum((wanted-got).values())+sum((got-wanted).values()))
    conflicts=c.execute("SELECT COUNT(*) FROM (SELECT thread_id,item_id FROM structured_events WHERE NULLIF(thread_id,'') IS NOT NULL AND NULLIF(item_id,'') IS NOT NULL GROUP BY thread_id,item_id HAVING COUNT(DISTINCT fingerprint)>1)").fetchone()[0]
    check('Conflicting structured identities',0,conflicts)
    duplicates=len(all_rows)-len(canonical)
    check('Duplicate structured copies excluded',duplicates,c.execute('SELECT COUNT(*) FROM structured_events').fetchone()[0]-c.execute('SELECT COUNT(*) FROM canonical_structured_events').fetchone()[0])
    check('Explicit user event line mismatch',0,missing_users)
    check('Tool call line mismatch',0,missing_calls)
    check('Tool classification partition mismatch',0,bad_partition)
    check('Explicit user events present',True,explicit>0,'warning')
    check('Behavior classification version mismatch',0,c.execute('SELECT COUNT(*) FROM behavior_meta WHERE version!=?',(behavior.VERSION,)).fetchone()[0])
    # Check partition/integrity separately from real-world semantic accuracy.
    all_file_rows=set(c.execute("SELECT session_id,line_no,timestamp,operation,path,category,scope,evidence FROM work_file_events"))
    expected_files=set()
    phase_errors=0
    for sid,cwd in c.execute("SELECT session_id,cwd FROM sessions"):
        actions=list(c.execute("SELECT line_no,timestamp,kind,target,amount FROM behavior WHERE session_id=?",(sid,)))
        expected_files.update((sid,*r) for r in work.file_rows(actions,cwd))
        expected_phases=Counter((n,t) for n,_,_,t,_ in work.phase_rows(actions))
        actual_phases=Counter((n,target) for n,_,k,target,_ in actions if k=='work_phase')
        phase_errors+=sum((expected_phases-actual_phases).values())+sum((actual_phases-expected_phases).values())
    check('Work file evidence mismatch',0,len(expected_files^all_file_rows))
    raw_event_keys={(sid,n) for sid,n,*_ in all_rows}
    canonical_keys={(sid,n) for sid,n,*_ in canonical}
    expected_canonical_files={r for r in expected_files if r[:2] not in raw_event_keys or r[:2] in canonical_keys}
    actual_canonical_files=set(c.execute("SELECT session_id,line_no,timestamp,operation,path,category,scope,evidence FROM analysis_work_files"))
    check('Canonical work file evidence mismatch',0,len(expected_canonical_files^actual_canonical_files))
    check('Work phase partition mismatch',0,phase_errors)
    confirmed_users=set(c.execute("SELECT session_id,line_no FROM activity WHERE kind='user_message'"))
    hints=list(c.execute("SELECT session_id,line_no,target FROM behavior WHERE kind='work_intent_hint'"))
    hinted_users={(sid,n) for sid,n,_ in hints}
    invalid_hints=sum(target not in set(work.INTENT_PATTERNS)|{'unclassified'} for _,_,target in hints)
    hint_groups=Counter((sid,n,target) for sid,n,target in hints)
    duplicate_hints=sum(v-1 for v in hint_groups.values())
    line_hint_counts=Counter((sid,n) for sid,n,_ in hints)
    mixed_unknown=sum(1 for sid,n,target in hints if target=='unclassified' and line_hint_counts[(sid,n)]>1)
    check('Work intent provenance mismatch',0,len(confirmed_users^hinted_users)+invalid_hints+duplicate_hints+mixed_unknown)
    expected_verify=set(c.execute("SELECT DISTINCT b.session_id,b.line_no FROM analysis_behavior b JOIN canonical_structured_events e ON e.session_id=b.session_id AND e.line_no=b.line_no WHERE b.kind='test' AND e.event_type='CommandExecution'"))
    signed_verify=Counter((sid,n) for sid,n in c.execute("SELECT b.session_id,b.line_no FROM analysis_behavior b JOIN canonical_structured_events e ON e.session_id=b.session_id AND e.line_no=b.line_no WHERE b.kind='work_verify_run' AND e.event_type='CommandExecution'"))
    result_verify=Counter((sid,n) for sid,n in c.execute("SELECT b.session_id,b.line_no FROM analysis_behavior b JOIN canonical_structured_events e ON e.session_id=b.session_id AND e.line_no=b.line_no WHERE b.kind='work_verify_result' AND e.event_type='CommandExecution'"))
    check('Observed verification evidence mismatch',0,sum((Counter(expected_verify)-signed_verify).values())+sum((signed_verify-Counter(expected_verify)).values())+sum((Counter(expected_verify)-result_verify).values())+sum((result_verify-Counter(expected_verify)).values()))

    # Counts are inventory, not accuracy estimates.
    # Inventory is displayed separately, not reported as a passing test.
    c.execute('CREATE TABLE IF NOT EXISTS classification_inventory(name TEXT PRIMARY KEY, count INTEGER)')
    c.execute('DELETE FROM classification_inventory')
    c.executemany('INSERT INTO classification_inventory VALUES (?,?)',[('explicit_user_events',explicit),('generic_user_role',fallback),('structured_events',observed_count),('structured_user_messages',sum(t=='UserMessage' for *_,t in canonical)),('canonical_structured_events',len(canonical)),('duplicate_structured_copies',duplicates),('conflicting_structured_identities',conflicts)])
