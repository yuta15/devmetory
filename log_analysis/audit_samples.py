"""Local manual-label sample sheet. No prompt, command or tool-result bodies are exported."""
import argparse
import csv
from collections import defaultdict
from contextlib import closing
from pathlib import Path
import random
import sqlite3
from . import work

COMMAND_LABELS={'read','search','edit','test','git','external_tool','inspection','filesystem','execution','dependency','build','infrastructure','database','shell_control','other'}
USER_LABELS={'human','not_counted'}
AGENT_LABELS={'spawn','message','wait','status','followup','resume','interrupt','close','unknown'}
FIELDS=['domain','session_id','log_path','line_no','stratum','predicted','expected']

def samples(db, output, per_stratum=15, seed=26, work_only=False):
    if per_stratum<1: raise ValueError('per-stratum must be positive')
    buckets=defaultdict(list)
    with closing(sqlite3.connect(Path(db).resolve().as_uri()+'?mode=ro',uri=True)) as c:
        if work_only:
            for sid,log,n,op,path,category in c.execute("""SELECT w.session_id,s.path,w.line_no,w.operation,w.path,w.category FROM analysis_work_files w JOIN sessions s USING(session_id) ORDER BY w.session_id,w.line_no,w.operation,w.path"""):
                row=('file',sid,log,n,category,category,'',op+': '+path)
                buckets[('file',category)].append(row)
            hints=defaultdict(set)
            for sid,log,n,tag in c.execute("""SELECT b.session_id,s.path,b.line_no,b.target FROM analysis_behavior b JOIN sessions s USING(session_id) WHERE b.kind='work_intent_hint' ORDER BY b.session_id,b.line_no,b.target"""):
                hints[(sid,log,n)].add(tag)
            for (sid,log,n),tags in hints.items():
                label='|'.join(sorted(tags))
                row=('intent',sid,log,n,label,label,'','')
                buckets[('intent',label)].append(row)
        else:
            for sid,path,n,kind in c.execute("""SELECT a.session_id,s.path,a.line_no,a.kind FROM activity a JOIN sessions s USING(session_id)
                WHERE a.kind IN ('user_message','user_message_child','user_message_fallback') ORDER BY a.session_id,a.line_no"""):
                row=('user',sid,path,n,kind,'human' if kind=='user_message' else 'not_counted','')
                buckets[(row[0],kind)].append(row)
            # Canonical command and agent rows only; export labels, not arguments.
            grouped=defaultdict(list)
            for sid,n,k,t in c.execute("SELECT session_id,line_no,kind,target FROM analysis_behavior ORDER BY session_id,line_no,kind,target"):
                grouped[(sid,n)].append((k,t))
            for sid,path,n,typ in c.execute("""SELECT e.session_id,s.path,e.line_no,e.event_type FROM canonical_structured_events e JOIN sessions s USING(session_id)
                WHERE e.event_type IN ('CommandExecution','CollabAgentToolCall') ORDER BY e.session_id,e.line_no"""):
                rows=grouped[(sid,n)]
                if typ=='CommandExecution':
                    labels='|'.join(sorted({k for k,_ in rows if k in COMMAND_LABELS})) or 'other'
                    stratum=next((v for k,v in rows if k=='command_classification'),'missing')
                    row=('command',sid,path,n,stratum,labels,'')
                else:
                    op=next((v for k,v in rows if k=='agent_observed'),'unknown')
                    row=('agent',sid,path,n,op,op,'')
                buckets[(row[0],row[4])].append(row)
    rng=random.Random(seed)
    selected=[r for key,rows in sorted(buckets.items()) for r in rng.sample(rows,min(per_stratum,len(rows)))]
    with Path(output).open('x',newline='',encoding='utf-8') as f:
        w=csv.writer(f); w.writerow(FIELDS+['target'] if work_only else FIELDS); w.writerows(selected)
    return len(selected)

def score(path):
    allowed={'user':USER_LABELS,'command':COMMAND_LABELS,'agent':AGENT_LABELS,'file':set(work.FILE_CATEGORIES),'intent':set(work.INTENT_PATTERNS)|{'unclassified'}}
    totals=defaultdict(lambda:[0,0,0]); by_label=defaultdict(lambda:[0,0,0])
    with Path(path).open(newline='',encoding='utf-8') as f:
        for r in csv.DictReader(f):
            domain=r['domain']; raw=r['expected'].strip()
            totals[domain][0]+=1
            if not raw or raw=='?': continue
            expected=set(raw.split('|')); predicted=set(r['predicted'].split('|'))
            if domain not in allowed or not expected<=allowed[domain] or not predicted<=allowed[domain] or (domain not in ('command','intent') and len(expected)!=1):
                raise ValueError(f"Invalid label: {domain} line {r['line_no']}")
            totals[domain][1]+=1; totals[domain][2]+=predicted==expected
            for label in expected|predicted:
                k=(domain,label); a=by_label[k]
                a[0]+=label in expected and label in predicted
                a[1]+=label not in expected and label in predicted
                a[2]+=label in expected and label not in predicted
    return totals,by_label

def ratio(n,d): return f'{n/d:.1%}' if d else '—'
if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__); sp=p.add_subparsers(dest='action',required=True)
    a=sp.add_parser('sample'); a.add_argument('--db',default='analytics.sqlite3'); a.add_argument('--output',default='classification-samples.csv'); a.add_argument('--per-stratum',type=int,default=15); a.add_argument('--seed',type=int,default=26); a.add_argument('--work',action='store_true',help='Sample file categories and prompt intent hints instead')
    b=sp.add_parser('score'); b.add_argument('csv')
    x=p.parse_args()
    if x.action=='sample': print(f'Exported {samples(x.db,x.output,x.per_stratum,x.seed,x.work)} rows to {x.output}')
    else:
        totals,labels=score(x.csv)
        print('Manual labeled sample only (stratified; not a population accuracy estimate).')
        for k,(n,labeled,exact) in sorted(totals.items()): print(f'{k}: labeled={labeled}/{n}, exact={exact}/{labeled} ({ratio(exact,labeled)})')
        for (domain,label),(tp,fp,fn) in sorted(labels.items()): print(f'{domain}/{label}: precision={ratio(tp,tp+fp)}, recall={ratio(tp,tp+fn)} (TP={tp}, FP={fp}, FN={fn})')
