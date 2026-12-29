"""Independent reconciliation of source files, normalized events and SQL totals."""
import argparse, json, sqlite3
from .classification_quality import audit
from . import prompt_features
from pathlib import Path
from contextlib import closing

def validate(db, root='~/.codex/sessions', target=None):
    root=Path(root).expanduser().resolve(); target=Path(target).expanduser().resolve() if target else None
    if not root.is_dir(): raise ValueError('Missing source directory')
    checks=[]
    def check(name, expected, actual, severity='error'):
        checks.append((name,str(expected),str(actual),'pass' if expected==actual else severity))
    candidates={}; bad=0; excluded=0
    for p in sorted(root.rglob('*.jsonl')):
        try:
            meta=None; totals=[]; stat=p.stat()
            with p.open() as f:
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
            if not meta or not meta.get('id') or not meta.get('cwd'): excluded+=1; continue
            if target and not Path(meta['cwd']).expanduser().resolve().is_relative_to(target): continue
            sid=meta['id']; rank=(stat.st_size,stat.st_mtime_ns)
            if sid not in candidates or rank>candidates[sid][0]: candidates[sid]=(rank,str(p.resolve()),totals)
        except (ValueError,OSError,TypeError,AttributeError): bad+=1
    with closing(sqlite3.connect(db)) as c:
        c.execute('PRAGMA foreign_keys=ON')
        check('SQLite integrity','ok',c.execute('PRAGMA integrity_check').fetchone()[0]); check('Foreign key violations',0,len(c.execute('PRAGMA foreign_key_check').fetchall()))
        check('Source parse errors',0,bad); check('Source metadata missing',0,excluded,'warning')
        rows=c.execute('SELECT s.session_id,s.path,s.cwd, SUM(t.total_tokens),COUNT(t.event_no) FROM sessions s LEFT JOIN token_usage_events t USING(session_id) GROUP BY s.session_id').fetchall()
        actual={sid:(path,total,n) for sid,path,cwd,total,n in rows if not target or Path(cwd).is_relative_to(target)}
        check('Missing source sessions',0,len(candidates.keys()-actual.keys())); check('Extra DB sessions',0,len(actual.keys()-candidates.keys()),'warning')
        wrong=0; mismatch=0; resets=0; expected=observed=0
        for sid,(_,path,totals) in candidates.items():
            if sid not in actual: continue
            ap,total,n=actual[sid]; wrong+=ap!=path
            if any(b<a for a,b in zip(totals,totals[1:])): resets+=1; continue
            expected+=totals[-1] if totals else 0; observed+=total or 0
            mismatch+=(totals[-1] if totals else 0)!=(total or 0)
        check('Canonical path mismatch',0,wrong); check('Monotonic session total mismatch',0,mismatch); check('Monotonic source tokens',expected,observed); check('Reset sessions (manual review)',0,resets,'warning')
        check('Invalid token arithmetic',0,c.execute('SELECT COUNT(*) FROM token_usage_events WHERE total_tokens!=input_tokens+output_tokens OR cached_input_tokens>input_tokens OR reasoning_output_tokens>output_tokens OR min(input_tokens,output_tokens,total_tokens)<0').fetchone()[0],'warning')
        for table in ('agent_meta','behavior_meta'):
            check('Missing '+table,0,c.execute(f'SELECT COUNT(*) FROM sessions WHERE session_id NOT IN (SELECT session_id FROM {table})').fetchone()[0],'warning')
        audit(c,candidates,check)
        prompt_features.audit(c,candidates,check)
        c.execute('CREATE TABLE IF NOT EXISTS quality_checks(name TEXT,expected TEXT,actual TEXT,status TEXT)'); c.execute('DELETE FROM quality_checks'); c.executemany('INSERT INTO quality_checks VALUES (?,?,?,?)',checks); c.commit()
    return checks

if __name__=='__main__':
    p=argparse.ArgumentParser(); p.add_argument('--db',default='analytics.sqlite3'); p.add_argument('--root',default='~/.codex/sessions'); p.add_argument('--directory'); a=p.parse_args(); checks=validate(a.db,a.root,a.directory)
    for name,expected,actual,status in checks: print(f'{status:7} {name}: expected={expected} actual={actual}')
    raise SystemExit(any(r[3]=='error' for r in checks))
