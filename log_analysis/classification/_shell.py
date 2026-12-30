"""Classify literal shell commands into static operation candidates."""
import posixpath
import re
import shlex

from . import _work as work_analysis
from ._shell_tokens import split_commands

def classify(cmd,work,details=None):
    if details is None: details=[]
    if isinstance(cmd,list) and all(isinstance(x,str) for x in cmd):
        if len(cmd)>=3 and posixpath.basename(cmd[0]) in ('bash','sh','zsh') and cmd[1] in ('-c','-lc'): cmd=cmd[2]
        else: cmd=shlex.join(cmd)
    if not isinstance(cmd,str) or not cmd.strip():
        details.append(('unknown_detail','shell | 引数なし・動的引数')); return []
    try: groups=split_commands(cmd)
    except ValueError:
        details.append(('unknown_detail','shell | 複雑な構文')); return []
    out=[]
    original_work=work
    for group in groups:
        parts=list(group)
        while parts and re.match(r'^[A-Za-z_][A-Za-z0-9_]*=',parts[0]): parts.pop(0)
        if not parts:
            out.append(('shell_control',[])); continue
        exe=posixpath.basename(parts[0]); rest=parts[1:]; kind='other'; targets=[]
        if exe in ('bash','sh','zsh') and len(rest)>=2 and rest[0] in ('-c','-lc'):
            out.extend(classify(rest[1],work,details)); continue
        if exe=='cd':
            # Relative paths after cd cannot be resolved safely here.
            work=posixpath.normpath(posixpath.join(work,rest[0])) if work and len(rest)==1 and not re.search(r'[$*?~]',rest[0]) else None; continue
        if exe=='command' and rest and rest[0] in ('-v','-V'):
            out.append(('inspection',[])); continue
        if exe in ('command','env'):
            if exe=='command' and rest and rest[0]=='--': rest=rest[1:]
            if exe=='env':
                if rest and rest[0] in ('-i','--ignore-environment'): rest=rest[1:]
                while rest and re.match(r'^[A-Za-z_][A-Za-z0-9_]*=',rest[0]): rest=rest[1:]
            if rest and not rest[0].startswith('-'):
                nested=classify(shlex.join(rest),work,details)
                out.extend((k,[posixpath.normpath(posixpath.join(work,x)) for x in paths] if work and work!=original_work else paths) for k,paths in nested); continue
            if not rest: out.append(('inspection',[])); continue
        if exe in ('cat','head','tail','less','nl','sed'):
            kind='read'
            if exe=='cat': targets=[x for x in rest if not x.startswith('-')]
            elif exe=='sed' and len(rest)>=2 and rest[0]=='-n' and re.fullmatch(r'(?:[0-9]+|\$)(?:,(?:[0-9]+|\$))?p',rest[1]): targets=rest[2:]
            elif exe=='sed' and rest and (rest[0]=='-i' or rest[0].startswith('-i.')): kind='edit'; targets=[]
            elif exe=='sed': kind='execution'
            elif len(rest)==1: targets=rest
            elif len(rest)==3 and rest[0] in ('-n','-c') and rest[1].isdigit(): targets=[rest[2]]
            targets=[x for x in targets if x and not x.startswith('-') and not re.search(r'[$*?\[~\n]',x) and (work is not None or x.startswith('/'))]
        elif exe in ('rg','grep','find','ls','fd'): kind='search'
        elif work_analysis.verification_family(parts): kind='test'
        elif exe=='gh' and rest:
            kind='external_tool'
        elif exe in ('sort','wc','cut','uniq','awk','test','which','ps','du','date'): kind='inspection'
        elif exe in ('mv','cp','mkdir','rmdir'): kind='filesystem'
        elif exe=='git':
            kind='git'
            sub=next((x for x in rest if x in ('status','diff','show','log','commit','push','pull','fetch','branch','checkout','switch','add','restore','reset','merge','rebase','rev-parse','ls-files','remote','stash','tag','clone','worktree','blame')), 'その他')
            details.append(('git_detail',sub))
        elif exe in ('uv','npm','pnpm','yarn','pip','pip3') and any(x in ('install','add','remove','sync','lock','update','uninstall') for x in rest[:2]): kind='dependency'
        elif exe in ('npm','pnpm','yarn','make','uv','go','cargo') and any(x in ('build','compile') for x in rest[:3]): kind='build'
        elif exe in ('ruff','eslint','prettier','tsc','uv','npm','pnpm','yarn','make','go','cargo') or re.fullmatch(r'python(?:[0-9]+(?:\.[0-9]+)*)?',exe) or exe in ('node','ruby','codex','xargs','bash','sh','zsh','chrome-headless-shell'): kind='execution'
        elif exe in ('docker','docker-compose','kubectl','terraform'): kind='infrastructure'
        elif exe in ('curl','wget'): kind='external_tool'
        elif exe=='sqlite3': kind='database'
        elif exe=='jq': kind='inspection'
        elif exe in ('export','unset','exit','set','source','.'): kind='shell_control'
        elif exe in ('rm','trash','touch','chmod','chown','ln'): kind='filesystem'
        elif exe=='pwd': kind='inspection'
        elif exe in ('echo','printf','true','false'): kind='shell_control'
        if kind=='other': details.append(('unknown_detail',(exe if re.fullmatch(r'[A-Za-z0-9_.+-]{1,80}',exe) else 'shell') + ' | 未対応コマンド・引数'))
        if work and work!=original_work:
            targets=[posixpath.normpath(posixpath.join(work,x)) for x in targets]
        out.append((kind,targets))
    return out
