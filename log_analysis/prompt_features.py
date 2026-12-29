"""Local Japanese morphology + English lexical features. Only feature hashes persist."""
from collections import Counter
from functools import lru_cache
from pathlib import Path
import hashlib, re, unicodedata
from . import structured
from . import work

VERSION = 1
METHOD = 'janome-0.5.0-lemma+english-v1'
SCHEMA = """
CREATE TABLE IF NOT EXISTS analysis_meta(session_id TEXT PRIMARY KEY REFERENCES sessions(session_id) ON DELETE CASCADE, version INTEGER NOT NULL, profile_hash TEXT NOT NULL, method TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS prompt_meta(session_id TEXT PRIMARY KEY REFERENCES sessions(session_id) ON DELETE CASCADE,line_no INTEGER NOT NULL,feature_count INTEGER NOT NULL,method TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS prompt_features(session_id TEXT NOT NULL REFERENCES prompt_meta(session_id) ON DELETE CASCADE,feature TEXT NOT NULL,count INTEGER NOT NULL CHECK(count>0),PRIMARY KEY(session_id,feature));
"""
STOP = set('する ある いる なる できる でき こと もの ため よう これ それ あれ ここ そこ どこ ない いう 言う お願い いただく くださる 下さい ほしい 欲しい 今回 現在 以下 上記 this that the and for with from into can could would should please want need you your our are was were have has will not but then also'.split())
@lru_cache(maxsize=1)
def tokenizer():
    from janome.tokenizer import Tokenizer
    return Tokenizer()

def clean(text):
    # Avoid quoted examples, pasted logs/code and obvious secrets/identifiers.
    text=re.sub(r'(?ms)^\s*(?:```|~~~).*?(?:^\s*(?:```|~~~)[^\n]*$|\Z)',' ',text)
    text=re.sub(r'(?m)^\s*>.*$',' ',text)
    text=re.sub(r'https?://\S+|\b[\w.+-]+@[\w.-]+\.[a-zA-Z]{2,}\b',' ',text)
    text=re.sub(r'(?i)\b(?:api[_-]?key|token|password|secret|authorization)\s*[:=]\s*\S+',' ',text)
    text=re.sub(r'(?i)\b[0-9a-f]{12,}\b|\b[A-Za-z0-9_-]{24,}\b',' ',text)
    return unicodedata.normalize('NFKC',text).casefold()

def terms(text):
    counts=Counter()
    for segment in re.findall(r'[一-龯々〆ヵヶぁ-ゖァ-ヺー]+|[a-z][a-z0-9_+-]*',clean(text)):
        if segment.isascii():
            if len(segment)>=2 and segment not in STOP: counts[segment]+=1
            continue
        for token in tokenizer().tokenize(segment):
            pos=token.part_of_speech.split(',')[0]
            lemma=token.base_form if token.base_form!='*' else token.surface
            if pos in {'名詞','動詞','形容詞'} and lemma not in STOP and not lemma.isdecimal():
                counts[lemma]+=1
    return counts

def features(text):
    return {hashlib.sha256(word.encode()).hexdigest():count for word,count in terms(text).items()}

def extract(path):
    # Initial explicit human instruction only, never derived from later interventions or child copies.
    for n,(kind,text) in sorted(structured.user_rows(path).items()):
        if kind=='user_message':
            values=features(text) if isinstance(text,str) else {}
            return (n,sum(values.values()),METHOD),values
    return None,{}

def store(conn,sid,path):
    meta,values=extract(path)
    conn.execute('INSERT INTO analysis_meta VALUES (?,?,?,?)',(sid,VERSION,work.profile_hash(),METHOD))
    if meta:
        conn.execute('INSERT INTO prompt_meta VALUES (?,?,?,?)',(sid,*meta))
        conn.executemany('INSERT INTO prompt_features VALUES (?,?,?)',[(sid,f,n) for f,n in values.items()])

def audit(conn,candidates,check):
    missing=conn.execute('SELECT COUNT(*) FROM sessions s LEFT JOIN analysis_meta m USING(session_id) WHERE m.version IS NULL OR m.version!=? OR m.profile_hash!=? OR m.method!=?',(VERSION,work.profile_hash(),METHOD)).fetchone()[0]
    check('Analysis profile or tokenizer mismatch',0,missing)
    mismatches=0
    for sid,(_,path,_) in candidates.items():
        meta,values=extract(Path(path))
        actual=conn.execute('SELECT line_no,feature_count,method FROM prompt_meta WHERE session_id=?',(sid,)).fetchone()
        saved=dict(conn.execute('SELECT feature,count FROM prompt_features WHERE session_id=?',(sid,)))
        mismatches+=int(meta!=actual or values!=saved)
    check('Initial human prompt feature mismatch',0,mismatches)
    check('Prompt feature provenance mismatch',0,conn.execute("SELECT COUNT(*) FROM prompt_meta p LEFT JOIN activity a ON a.session_id=p.session_id AND a.line_no=p.line_no AND a.kind='user_message' WHERE a.line_no IS NULL").fetchone()[0])
    conn.executemany('INSERT OR REPLACE INTO classification_inventory VALUES (?,?)',[('initial_human_prompt_sessions',conn.execute('SELECT COUNT(*) FROM prompt_meta').fetchone()[0]),('nonempty_prompt_sessions',conn.execute('SELECT COUNT(*) FROM prompt_meta WHERE feature_count>0').fetchone()[0])])
    check('Prompt feature count mismatch',0,conn.execute('SELECT COUNT(*) FROM prompt_meta p WHERE feature_count!=COALESCE((SELECT SUM(count) FROM prompt_features f WHERE p.session_id=f.session_id),0)').fetchone()[0])

