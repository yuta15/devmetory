import argparse
import traceback
from . import activity
from . import behavior
from . import structured
from . import work
from . import prompt_features
import json
import sqlite3
from pathlib import Path
from datetime import datetime, timezone
from contextlib import closing

FIELDS = ('input_tokens','cached_input_tokens','cache_write_input_tokens','output_tokens','reasoning_output_tokens','total_tokens')
DEFAULT_DB = Path(__file__).resolve().parents[1] / 'analytics.sqlite3'
SCHEMA = '''CREATE TABLE IF NOT EXISTS sessions (session_id TEXT PRIMARY KEY, path TEXT UNIQUE NOT NULL, cwd TEXT NOT NULL, repository TEXT, branch TEXT, started_at TEXT, mtime_ns INTEGER, size INTEGER);
CREATE TABLE IF NOT EXISTS token_usage_events (session_id TEXT REFERENCES sessions(session_id) ON DELETE CASCADE, event_no INTEGER, timestamp TEXT NOT NULL, input_tokens INTEGER, cached_input_tokens INTEGER, cache_write_input_tokens INTEGER, output_tokens INTEGER, reasoning_output_tokens INTEGER, total_tokens INTEGER, source TEXT, mismatch INTEGER, PRIMARY KEY(session_id,event_no));
CREATE INDEX IF NOT EXISTS event_time ON token_usage_events(timestamp);
CREATE VIEW IF NOT EXISTS analysis_events AS SELECT e.*,s.cwd,s.repository,DATE(e.timestamp,'+9 hours') AS local_day FROM token_usage_events e JOIN sessions s USING(session_id);'''

def connect(db=DEFAULT_DB):
    conn=sqlite3.connect(db, timeout=30)
    conn.execute('PRAGMA foreign_keys=ON')
    conn.executescript(SCHEMA + activity.SCHEMA + behavior.SCHEMA + structured.SCHEMA + work.SCHEMA + prompt_features.SCHEMA)
    return conn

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

def collect(root='~/.codex/sessions',target=None,db=DEFAULT_DB,force=False):
    try: prompt_features.tokenizer()
    except ImportError as exc: raise SystemExit('Janome is required. Run make setup first (uv sync).') from exc
    root=Path(root).expanduser().resolve(); target=Path(target).expanduser().resolve() if target else None
    if not root.is_dir(): raise ValueError(f'Log directory does not exist: {root}')
    stats=dict.fromkeys(('scanned','matched','inserted','updated','unchanged','excluded','duplicates','errors','warnings','activity_errors','behavior_errors','analysis_errors'),0)
    with closing(connect(db)) as conn:
        for path in sorted(root.rglob('*.jsonl')):
            stats['scanned']+=1
            try:
                path=path.resolve(); stat=path.stat(); key=str(path)
                old=conn.execute('SELECT session_id,cwd,mtime_ns,size FROM sessions WHERE path=?',(key,)).fetchone()
                if not force and old and conn.execute("SELECT 1 FROM agent_meta WHERE session_id=?",(old[0],)).fetchone() and conn.execute("SELECT 1 FROM behavior_meta WHERE session_id=? AND version=?",(old[0],behavior.VERSION)).fetchone() and conn.execute("SELECT 1 FROM analysis_meta WHERE session_id=? AND version=? AND profile_hash=? AND method=?",(old[0],prompt_features.VERSION,work.profile_hash(),prompt_features.METHOD)).fetchone() and old[2:]==(stat.st_mtime_ns,stat.st_size):
                    matched=not target or Path(old[1]).is_relative_to(target)
                    stats['matched']+=int(matched); stats['unchanged' if matched else 'excluded']+=1; continue
                meta,rows,warnings=parse(path)
                if not meta or not meta.get('id') or not meta.get('cwd'): stats['excluded']+=1; continue
                cwd=Path(meta['cwd']).expanduser().resolve()
                if target and not cwd.is_relative_to(target): stats['excluded']+=1; continue
                stats['matched']+=1; sid=meta['id']; git=meta.get('git') or {}
                existing=conn.execute('SELECT path,size,mtime_ns FROM sessions WHERE session_id=?',(sid,)).fetchone()
                if existing and existing[0]!=key and existing[1:] >= (stat.st_size,stat.st_mtime_ns): stats['duplicates']+=1; continue
                with conn:
                    conn.execute('DELETE FROM sessions WHERE session_id=? OR path=?',(sid,key))
                    conn.execute('INSERT INTO sessions VALUES (?,?,?,?,?,?,?,?)',(sid,key,str(cwd),git.get('repository_url'),git.get('branch'),meta.get('timestamp'),stat.st_mtime_ns,stat.st_size))
                    conn.executemany('INSERT INTO token_usage_events VALUES (?,?,?,?,?,?,?,?,?,?,?)',[(sid,*row) for row in rows])
                # Commit core usage independently; failed optional stages remain retryable.
                for stage in ('activity','behavior','analysis'):
                    try:
                        if stage == 'activity':
                            agent, events = activity.extract(path)
                            with conn:
                                conn.execute('INSERT INTO agent_meta VALUES (?,?,?,?)',(sid,*agent))
                                conn.executemany('INSERT INTO activity VALUES (?,?,?,?,?,?,?,?)',[(sid,*r) for r in events])
                        elif stage == 'behavior':
                            actions = behavior.extract(path,str(cwd))
                            observed = structured.extract(path)
                            with conn:
                                conn.executemany('INSERT INTO structured_events VALUES (?,?,?,?,?,?,?,?,?,?,?,?)',[(sid,*r) for r in observed])
                                conn.execute('INSERT INTO behavior_meta VALUES (?,?)',(sid,behavior.VERSION))
                                conn.executemany('INSERT INTO behavior VALUES (?,?,?,?,?,?)',[(sid,*r) for r in actions])
                                conn.executemany('INSERT INTO work_file_events VALUES (?,?,?,?,?,?,?,?)',[(sid,*r) for r in work.file_rows(actions,str(cwd))])
                        else:
                            with conn: prompt_features.store(conn,sid,path)
                    except Exception:
                        stats[stage+'_errors']+=1
                        print(f'{path}: {stage} failed; core usage saved')
                        traceback.print_exc()
                stats['updated' if existing or old else 'inserted']+=1; stats['warnings']+=warnings
            except (ValueError,OSError,TypeError,KeyError,AttributeError,sqlite3.Error) as exc:
                stats['errors']+=1; print(f'{path}: {type(exc).__name__}: {exc}'); traceback.print_exc()
    return stats

if __name__=='__main__':
    p=argparse.ArgumentParser(); p.add_argument('directory',nargs='?'); p.add_argument('--root',default='~/.codex/sessions'); p.add_argument('--db',default=str(DEFAULT_DB)); p.add_argument('--force',action='store_true'); a=p.parse_args()
    for k,v in collect(a.root,a.directory,a.db,a.force).items(): print(f'{k:12}: {v}')
