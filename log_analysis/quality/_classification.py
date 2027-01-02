"""Independent source inventory; no prompt contents persisted."""
from collections import Counter
from .. import classification as work

def audit(reader, candidates, check):
    missing_users=missing_calls=bad_partition=0
    explicit=fallback=0
    event_mismatch=0; observed_count=0; observed_mismatch=0
    for sid, candidate in candidates.items():
        inventory = candidate.adapter.inventory(candidate.path)
        users, calls = inventory.users, Counter(inventory.calls)
        generic, expected_events = inventory.generic_users, inventory.structured_events
        explicit+=len(users); fallback+=generic
        actual_events=set(reader.rows('SELECT line_no,thread_id,item_id,fingerprint,event_type FROM structured_events WHERE session_id=?',(sid,)))
        event_mismatch+=len(expected_events^actual_events); observed_count+=len(expected_events)
        expected_observed=Counter((n,kind) for n,_,_,_,kind in expected_events)
        actual_observed=Counter(reader.rows("SELECT line_no,target FROM behavior WHERE session_id=? AND kind='observed_event'",(sid,)))
        observed_mismatch+=sum((expected_observed-actual_observed).values())+sum((actual_observed-expected_observed).values())
        actual={r[0] for r in reader.rows("SELECT line_no FROM activity WHERE session_id=? AND kind='user_message'",(sid,))}
        missing_users+=len(users^actual)
        actual=Counter(r[0] for r in reader.rows("SELECT line_no FROM behavior WHERE session_id=? AND kind='tool_call'",(sid,)))
        missing_calls+=sum((actual-calls).values())+sum((calls-actual).values())
        partition=Counter(r[0] for r in reader.rows("SELECT line_no FROM behavior WHERE session_id=? AND kind IN ('classified_tool','unclassified_tool')",(sid,)))
        bad_partition+=sum((partition-calls).values())+sum((calls-partition).values())
    check('Structured event identity/content mismatch',0,event_mismatch)
    # Reconcile canonical identities independently of the SQL window view.
    # Within a directory-filtered run, compare the selected sources only;
    # global view checks also account for already collected other directories.
    all_rows=list(reader.rows('SELECT session_id,line_no,thread_id,item_id,fingerprint,event_type FROM structured_events'))
    expected={}
    for row in all_rows:
        sid,n,thread,item,fp,kind=row
        key=(thread,item,fp) if thread and item else (sid,n,None)
        rank=(sid!=thread,sid,n)
        if key not in expected or rank<expected[key][0]:
            expected[key]=(rank,row)
    canonical={v[1] for v in expected.values()}
    actual=set(reader.rows('SELECT session_id,line_no,thread_id,item_id,fingerprint,event_type FROM canonical_structured_events'))
    check('Canonical structured identity mismatch',0,len(canonical^actual))
    check('Structured behavior event mismatch',0,observed_mismatch)
    # Canonical behavior must have exactly one observed_event for each retained event.
    expected_behavior=Counter((sid,n,kind) for sid,n,_,_,_,kind in canonical)
    actual_behavior=Counter(reader.rows("SELECT session_id,line_no,target FROM analysis_behavior WHERE kind='observed_event'"))
    check('Canonical behavior event mismatch',0,sum((expected_behavior-actual_behavior).values())+sum((actual_behavior-expected_behavior).values()))
    for typ,kind in [('CommandExecution','command_classification'),('CollabAgentToolCall','agent_observed'),('SubAgentActivity','agent_lifecycle')]:
        wanted=Counter((sid,n) for sid,n,_,_,_,t in canonical if t==typ)
        got=Counter(reader.rows('SELECT session_id,line_no FROM analysis_behavior WHERE kind=?',(kind,)))
        check(typ+' classification partition mismatch',0,sum((wanted-got).values())+sum((got-wanted).values()))
    conflicts=reader.first("SELECT COUNT(*) FROM (SELECT thread_id,item_id FROM structured_events WHERE NULLIF(thread_id,'') IS NOT NULL AND NULLIF(item_id,'') IS NOT NULL GROUP BY thread_id,item_id HAVING COUNT(DISTINCT fingerprint)>1)")[0]
    check('Conflicting structured identities',0,conflicts)
    duplicates=len(all_rows)-len(canonical)
    check('Duplicate structured copies excluded',duplicates,reader.first('SELECT COUNT(*) FROM structured_events')[0]-reader.first('SELECT COUNT(*) FROM canonical_structured_events')[0])
    check('Explicit user event line mismatch',0,missing_users)
    check('Tool call line mismatch',0,missing_calls)
    check('Tool classification partition mismatch',0,bad_partition)
    check('Explicit user events present',True,explicit>0,'warning')
    check('Behavior classification version mismatch',0,reader.first('SELECT COUNT(*) FROM behavior_meta WHERE version!=?',(work.BEHAVIOR_VERSION,))[0])
    # Check partition/integrity separately from real-world semantic accuracy.
    all_file_rows=set(reader.rows("SELECT session_id,line_no,timestamp,operation,path,category,scope,evidence FROM work_file_events"))
    expected_files=set()
    phase_errors=cue_errors=reference_errors=read_errors=0
    for sid,cwd in reader.rows("SELECT session_id,cwd FROM sessions"):
        actions=list(reader.rows("SELECT line_no,timestamp,kind,target,amount FROM behavior WHERE session_id=?",(sid,)))
        expected_files.update((sid,*r) for r in work.file_rows(actions,cwd))
        expected_phases=Counter((n,t) for n,_,_,t,_ in work.phase_rows(actions))
        actual_phases=Counter((n,target) for n,_,k,target,_ in actions if k=='work_phase')
        phase_errors+=sum((expected_phases-actual_phases).values())+sum((actual_phases-expected_phases).values())
        tool_lines={n for n,_,k,target,_ in actions if k=='tool_call' or (k=='observed_event' and target=='CommandExecution')}
        file_reads={(line,path) for line,_,kind,path,_ in actions if kind=='read_file'}
        byte_rows=Counter((line,path) for line,_,kind,path,_ in actions if kind=='read_bytes')
        for n,_,kind,target,amount in actions:
            if kind=='read_bytes':
                read_errors+=not ((n,target) in file_reads and byte_rows[(n,target)]==1
                                  and type(amount) is int and amount>=0)
            elif kind=='process_cue':
                cue_errors+=target not in work.PROCESS_PHASES
            elif kind=='process_command_repeat':
                reference_errors+=not (amount in tool_lines and 0<amount<n)
            elif kind=='process_result':
                reference_errors+=not (n in tool_lines and isinstance(amount,int) and amount>n
                                        and target in ('failed','exit_zero','completed'))
    check('File read byte evidence mismatch',0,read_errors)
    check('Work file evidence mismatch',0,len(expected_files^all_file_rows))
    raw_event_keys={(sid,n) for sid,n,*_ in all_rows}
    canonical_keys={(sid,n) for sid,n,*_ in canonical}
    expected_canonical_files={r for r in expected_files if r[:2] not in raw_event_keys or r[:2] in canonical_keys}
    actual_canonical_files=set(reader.rows("SELECT session_id,line_no,timestamp,operation,path,category,scope,evidence FROM analysis_work_files"))
    check('Canonical work file evidence mismatch',0,len(expected_canonical_files^actual_canonical_files))
    check('Work phase partition mismatch',0,phase_errors)
    check('Process cue category mismatch',0,cue_errors)
    check('Process evidence reference mismatch',0,reference_errors)
    invalid_links=reader.first("""
        SELECT COUNT(*) FROM usage_activity_links l
        JOIN session_sources s USING(session_id)
        JOIN token_usage_events u USING(session_id,event_no)
        WHERE (l.method='codex_window' AND
            (s.agent!='codex' OR l.line_no>=l.event_no OR u.source!='delta'
             OR u.mismatch!=0 OR u.total_tokens IS NULL OR NOT EXISTS (
                SELECT 1 FROM structured_events e WHERE e.session_id=l.session_id AND e.line_no=l.line_no
             )))
          OR (l.method='assistant_response' AND
            (s.agent!='claude-code' OR u.source!='request' OR NOT EXISTS (
                SELECT 1 FROM behavior b WHERE b.session_id=l.session_id AND b.line_no=l.line_no
                  AND b.kind='tool_call'
            )))
        """)[0]
    check('Usage activity link evidence mismatch',0,invalid_links)
    confirmed_users=set(reader.rows("SELECT session_id,line_no FROM activity WHERE kind='user_message'"))
    hints=list(reader.rows("SELECT session_id,line_no,target FROM behavior WHERE kind='work_intent_hint'"))
    hinted_users={(sid,n) for sid,n,_ in hints}
    invalid_hints=sum(target not in set(work.INTENT_PATTERNS)|{'unclassified'} for _,_,target in hints)
    hint_groups=Counter((sid,n,target) for sid,n,target in hints)
    duplicate_hints=sum(v-1 for v in hint_groups.values())
    line_hint_counts=Counter((sid,n) for sid,n,_ in hints)
    mixed_unknown=sum(1 for sid,n,target in hints if target=='unclassified' and line_hint_counts[(sid,n)]>1)
    check('Work intent provenance mismatch',0,len(confirmed_users^hinted_users)+invalid_hints+duplicate_hints+mixed_unknown)
    expected_verify=set(reader.rows("SELECT DISTINCT b.session_id,b.line_no FROM analysis_behavior b JOIN canonical_structured_events e ON e.session_id=b.session_id AND e.line_no=b.line_no WHERE b.kind='test' AND e.event_type='CommandExecution'"))
    signed_verify=Counter((sid,n) for sid,n in reader.rows("SELECT b.session_id,b.line_no FROM analysis_behavior b JOIN canonical_structured_events e ON e.session_id=b.session_id AND e.line_no=b.line_no WHERE b.kind='work_verify_run' AND e.event_type='CommandExecution'"))
    result_verify=Counter((sid,n) for sid,n in reader.rows("SELECT b.session_id,b.line_no FROM analysis_behavior b JOIN canonical_structured_events e ON e.session_id=b.session_id AND e.line_no=b.line_no WHERE b.kind='work_verify_result' AND e.event_type='CommandExecution'"))
    check('Observed verification evidence mismatch',0,sum((Counter(expected_verify)-signed_verify).values())+sum((signed_verify-Counter(expected_verify)).values())+sum((Counter(expected_verify)-result_verify).values())+sum((result_verify-Counter(expected_verify)).values()))

    # Counts are inventory, not accuracy estimates.
    # Inventory is displayed separately, not reported as a passing test.
    return [
        ('explicit_user_events', explicit),
        ('generic_user_role', fallback),
        ('structured_events', observed_count),
        ('structured_user_messages', sum(t == 'UserMessage' for *_, t in canonical)),
        ('canonical_structured_events', len(canonical)),
        ('duplicate_structured_copies', duplicates),
        ('conflicting_structured_identities', conflicts),
    ]
