"""Deterministic local work evidence. No contents, external calls or execution."""
import hashlib
import json
import posixpath
import re
from collections import defaultdict
from pathlib import PurePosixPath

SCHEMA = """
CREATE TABLE IF NOT EXISTS work_file_events(
    session_id TEXT NOT NULL REFERENCES sessions(session_id) ON DELETE CASCADE,
    line_no INTEGER NOT NULL, timestamp TEXT NOT NULL,
    operation TEXT NOT NULL CHECK(operation IN ('read','edit')),
    path TEXT NOT NULL, category TEXT NOT NULL, scope TEXT NOT NULL,
    evidence TEXT NOT NULL CHECK(evidence IN ('observed','static')),
    PRIMARY KEY(session_id,line_no,operation,path)
);
CREATE INDEX IF NOT EXISTS work_file_time ON work_file_events(timestamp);
CREATE VIEW IF NOT EXISTS analysis_work_files AS
SELECT w.* FROM work_file_events w
LEFT JOIN structured_events e ON e.session_id=w.session_id AND e.line_no=w.line_no
LEFT JOIN canonical_structured_events c ON c.session_id=w.session_id AND c.line_no=w.line_no
WHERE e.line_no IS NULL OR c.line_no IS NOT NULL;
"""
FILE_CATEGORIES = (
    'agent_guide','skill','agent_definition','specification','design','adr','test',
    'ci','infrastructure','build_config','dependency','config','source','documentation',
    'generated','data','unknown'
)
# Ordered declarative rules, optional site-specific overrides; category IDs stay stable.
import os
from pathlib import Path
from fnmatch import fnmatchcase
from functools import lru_cache

@lru_cache(maxsize=8)
def load_profile(override=''):
    default=json.loads((Path(__file__).parent/'profiles/default.json').read_text())
    if override:
        custom=json.loads(Path(override).expanduser().read_text())
        if set(custom)-{'file_rules','intent_patterns'}: raise ValueError('Unknown profile field')
        default['file_rules']=custom.get('file_rules',[])+default['file_rules']
        for k,v in custom.get('intent_patterns',{}).items():
            if k not in default['intent_patterns']: raise ValueError('Unknown intent: '+k)
            default['intent_patterns'][k]='(?:'+v+')|(?:'+default['intent_patterns'][k]+')'
    for r in default['file_rules']:
        if r.get('category') not in FILE_CATEGORIES or set(r)-{'category','scope','names','suffixes','parents','pairs','name_regex','path_glob'} or len(r)<2:
            raise ValueError('Invalid file classification rule: '+repr(r))
        if 'name_regex' in r: re.compile(r['name_regex'])
    for v in default['intent_patterns'].values(): re.compile(v)
    return default

def profile():
    return load_profile(os.environ.get('CODEX_ANALYTICS_PROFILE',''))

def profile_hash():
    return hashlib.sha256(json.dumps(profile(),sort_keys=True,ensure_ascii=False).encode()).hexdigest()

INTENT_PATTERNS = profile()['intent_patterns']

def classify_path(path,cwd):
    normalized=posixpath.normpath(path)
    try:
        parts=PurePosixPath(normalized).relative_to(PurePosixPath(cwd)).parts
        scope='inside_cwd'
    except ValueError:
        parts=PurePosixPath(normalized).parts[-8:]
        scope='outside_cwd'
    parts=tuple(x.casefold() for x in parts)
    if not parts: return 'unknown',scope
    name=parts[-1]; parents=set(parts[:-1]); suffix=PurePosixPath(name).suffix
    pairs=set(zip(parts,parts[1:])); relative='/'.join(parts)
    for rule in profile()['file_rules']:
        if 'scope' in rule and rule['scope']!=scope: continue
        if 'names' in rule and name not in rule['names']: continue
        if 'suffixes' in rule and suffix not in rule['suffixes']: continue
        if 'parents' in rule and not parents.intersection(rule['parents']): continue
        if 'pairs' in rule and not any(tuple(x) in pairs for x in rule['pairs']): continue
        if 'name_regex' in rule and not re.search(rule['name_regex'],name): continue
        if 'path_glob' in rule and not fnmatchcase(relative,rule['path_glob']): continue
        return rule['category'],scope
    return 'unknown',scope

def intent_hints(text):
    if not isinstance(text,str): return ('unclassified',)
    cleaned=[]; fence=False
    for line in text.splitlines():
        if re.match(r'^\s*(?:```|~~~)',line):
            fence=not fence; continue
        if fence or line.lstrip().startswith('>'): continue
        cleaned.append(re.sub(r'https?://\S+',' ',line).replace('`',''))
    text='\n'.join(cleaned)
    hints=tuple(k for k,pattern in profile()['intent_patterns'].items() if re.search(pattern,text,re.I))
    return hints or ('unclassified',)

def verification_signature(command,cwd):
    if not isinstance(command,(str,list)) or not command: return None
    # exact normalized event representation, not a semantic test-suite id
    if isinstance(command,list) and not all(isinstance(x,str) for x in command): return None
    return hashlib.sha256(json.dumps([posixpath.normpath(cwd),command],ensure_ascii=False,separators=(',',':')).encode()).hexdigest()

def verification_family(args):
    """Identify narrow, known verification CLI forms (not arbitrary arguments)."""
    args=list(args)
    while args and (re.match(r'^[A-Za-z_][A-Za-z0-9_]*=',args[0]) or args[0] in ('command','env')): args.pop(0)
    if args[:2]==['uv','run']: args=args[2:]
    if not args: return None
    exe=posixpath.basename(args[0]); rest=args[1:]
    if exe in ('pytest','vitest','jest') or (re.fullmatch(r'python(?:[0-9]+(?:\.[0-9]+)*)?',exe) and rest[:2] in (['-m','unittest'],['-m','pytest'])) or (exe in ('make','npm','pnpm','yarn','go','cargo') and (rest[:1]==['test'] or rest[:2]==['run','test'])):
        return 'test'
    if exe in ('ruff','eslint','flake8','pylint','lint-imports','pre-commit','depcruise') or (exe in ('npm','pnpm','yarn','make') and (rest[:1]==['lint'] or rest[:2]==['run','lint'])):
        if '--fix' in rest or '--fix-only' in rest or (exe=='ruff' and rest[:1]==['format'] and '--check' not in rest): return None
        return 'lint'
    if exe in ('mypy','pyright') or (exe=='tsc' and '--noEmit' in rest): return 'typecheck'
    if exe in ('npm','pnpm','yarn','make') and (rest[:1]==['check'] or rest[:2]==['run','check']): return 'verification'
    return None

def verification_evidence(command,cwd,operations):
    if not any(kind=='test' for kind,_ in operations): return None
    sig=verification_signature(command,cwd)
    if not sig: return None
    from .shell_scan import split_commands
    import shlex
    try:
        if isinstance(command,list):
            command=command[2] if len(command)>=3 and posixpath.basename(command[0]) in ('bash','sh','zsh') and command[1] in ('-c','-lc') else shlex.join(command)
        parsed=split_commands(command)
    except (ValueError,TypeError): return 'verification:'+sig
    families={family for g in parsed if (family:=verification_family(g))}
    # Whole compound command, not individually executed branches.
    family=next(iter(families)) if len(families)==1 else 'verification'
    return family+':'+sig

def file_rows(actions,cwd):
    """Dedup paths within a source line; retain repetitions across lines."""
    observed={n for n,_,k,_,_ in actions if k=='observed_event'}
    result={}
    for n,stamp,kind,path,_ in actions:
        if kind not in ('read_file','edit_file') or not isinstance(path,str) or not path: continue
        path=posixpath.normpath(path)
        category,scope=classify_path(path,cwd)
        op=kind.split('_')[0]
        result[(n,op,path)]=(n,stamp,op,path,category,scope,'observed' if n in observed else 'static')
    return list(result.values())

PHASES = ('investigate','review','change','verify','build','environment','git_management','execution','unknown','mixed')
def phase_rows(actions):
    grouped=defaultdict(list)
    for row in actions: grouped[row[0]].append(row)
    out=[]
    for n,rows in grouped.items():
        kinds={k for _,_,k,_,_ in rows}; git={v for _,_,k,v,_ in rows if k=='git_detail'}; phases=set()
        if kinds & {'read','search','external_docs','inspection'}: phases.add('investigate')
        if git & {'diff','show','log','blame'}: phases.add('review')
        if git & {'status','rev-parse','ls-files','branch','remote'}: phases.add('investigate')
        if 'git' in kinds and (git-{'diff','show','log','blame','status','rev-parse','ls-files','branch','remote'} or not git): phases.add('git_management')
        if 'edit' in kinds or 'edit_file' in kinds: phases.add('change')
        if 'test' in kinds: phases.add('verify')
        if 'build' in kinds: phases.add('build')
        if kinds & {'dependency','infrastructure'}: phases.add('environment')
        if kinds & {'execution','database','filesystem','external_tool'}: phases.add('execution')
        if 'other' in kinds: phases.add('unknown')
        if phases:
            phase=next(iter(phases)) if len(phases)==1 else 'mixed'
            out.append((n,rows[0][1],'work_phase',phase,None))
    return out
