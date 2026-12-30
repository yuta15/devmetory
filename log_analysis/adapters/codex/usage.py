import json
from datetime import datetime, timezone

from ...source import FIELDS, Session, UsageEvidence
from .structured import records

CALLS = {'function_call', 'custom_tool_call'}
RESULTS = {'function_call_output', 'custom_tool_call_output'}
TURN_START = {'task_started', 'turn_started'}
TURN_END = {'task_complete', 'turn_complete', 'turn_aborted', 'user_message', 'context_compacted'}
NON_TOOL_ITEMS = {'UserMessage', 'AgentMessage', 'Reasoning', 'SubAgentActivity', 'Plan'}


def activity_links(path, session, usage):
    """Associate one ordered, corroborated tool window with an intact usage update."""
    eligible = {line: total for line, _stamp, *_components, total, source, mismatch in usage
                if source == 'delta' and not mismatch and total is not None}
    if not eligible:
        return []
    links = []
    turn = None
    calls, results, completed = [], [], []
    for line, event in records(path):
        payload = event.get('payload') or {}
        kind = payload.get('type')
        event_type = event.get('type')
        if event_type == 'event_msg':
            if kind in TURN_START | TURN_END or kind == 'token_count':
                if kind in TURN_START:
                    turn = payload.get('turn_id')
                elif kind == 'token_count':
                    last = (payload.get('info') or {}).get('last_token_usage')
                    if (turn and line in eligible and isinstance(last, dict)
                            and type(last.get('total_tokens')) is int
                            and last.get('total_tokens') == eligible[line]
                            and len(calls) == len(results) == 1 and completed):
                        call_line, call_id, call_turn = calls[0]
                        result_line, result_id, result_turn = results[0]
                        if (call_id and call_id == result_id and result_line == line - 1
                                and call_turn in (None, turn) and result_turn in (None, turn)
                                and all(call_line < n < result_line and owner == session.native_id
                                        and item_turn == turn and item_id
                                        for n, owner, item_turn, item_id in completed)):
                            links.extend((line, n, 'codex_window') for n, *_ in completed)
                    # An update, including a missing or duplicate one, ends the window.
                elif kind != 'user_message':
                    turn = None
                calls.clear()
                results.clear()
                completed.clear()
            elif kind == 'item_completed':
                item = payload.get('item')
                if isinstance(item, dict) and item.get('type') not in NON_TOOL_ITEMS:
                    completed.append((line, payload.get('thread_id'), payload.get('turn_id'),
                                      item.get('id') if event.get('timestamp') else None))
        elif event_type == 'response_item' and kind in CALLS | RESULTS:
            metadata = payload.get('internal_chat_message_metadata_passthrough')
            response_turn = metadata.get('turn_id') if isinstance(metadata, dict) else None
            (calls if kind in CALLS else results).append((line, payload.get('call_id'), response_turn))
        elif event_type == 'compacted':
            turn = None
            calls.clear()
            results.clear()
            completed.clear()
    return links

def counts(obj):
    return {k: obj[k] if type(obj.get(k)) is int and obj[k]>=0 else None for k in FIELDS}

def parse(path):
    meta=None; previous={k:0 for k in FIELDS}; rows=[]; warnings=0
    with path.open(encoding='utf-8') as f:
        for n,line in enumerate(f,1):
            try: event=json.loads(line)
            except json.JSONDecodeError:
                if not line.endswith('\n'): break
                raise
            p=event.get('payload') or {}
            if event.get('type')=='session_meta': meta=p
            if event.get('type')!='event_msg' or p.get('type')!='token_count': continue
            info=p.get('info') or {}; total=info.get('total_token_usage'); last=info.get('last_token_usage')
            if not isinstance(total,dict):
                warnings+=1; continue
            current=counts(total)
            if current==previous: continue
            reset=any(current[k] is not None and previous[k] is not None and current[k]<previous[k] for k in ('input_tokens','output_tokens','total_tokens'))
            delta={k: current[k]-previous[k] if current[k] is not None and previous[k] is not None and current[k]>=previous[k] and not reset else None for k in FIELDS}
            reported=counts(last) if isinstance(last,dict) else dict.fromkeys(FIELDS)
            mismatch=any(delta[k] is not None and reported[k] is not None and delta[k]!=reported[k] for k in FIELDS)
            # Cumulative differences preserve totals even if an intermediate event is absent.
            values={k: delta[k] if delta[k] is not None else reported[k] for k in FIELDS}
            source='reset/last' if reset else ('mixed' if any(delta[k] is None and reported[k] is not None for k in FIELDS) else 'delta')
            previous=current
            if values['total_tokens'] is None and values['input_tokens'] is not None and values['output_tokens'] is not None: values['total_tokens']=values['input_tokens']+values['output_tokens']
            if reset or mismatch or values['input_tokens'] is None: warnings+=1
            stamp=datetime.fromisoformat(event['timestamp'].replace('Z','+00:00'))
            if stamp.tzinfo is None: raise ValueError('Timestamp lacks timezone')
            rows.append((n,stamp.astimezone(timezone.utc).isoformat(),*(values[k] for k in FIELDS),source,int(mismatch)))
    return meta,rows,warnings


def evidence(path):
    meta=None; totals=[]
    with path.open(encoding="utf-8") as f:
        for line in f:
            try: e=json.loads(line)
            except json.JSONDecodeError:
                if not line.endswith('\n'): break
                raise
            payload=e.get('payload') or {}
            if e.get('type')=='session_meta': meta=payload
            if e.get('type')=='event_msg' and payload.get('type')=='token_count':
                u=(payload.get('info') or {}).get('total_token_usage')
                if isinstance(u,dict) and type(u.get('total_tokens')) is int: totals.append(u['total_tokens'])
    session = session_metadata(meta)
    if session is None:
        return None
    reset = any(b < a for a, b in zip(totals, totals[1:]))
    return UsageEvidence(session, totals[-1] if totals else 0, reset, zero_equals_missing=True)


def session_metadata(meta):
    if not meta or not meta.get('id') or not meta.get('cwd'):
        return None
    git = meta.get('git') or {}
    return Session(meta['id'], meta['cwd'], meta.get('timestamp'),
                   git.get('repository_url'), git.get('branch'))
