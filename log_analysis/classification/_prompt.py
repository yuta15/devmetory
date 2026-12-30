"""Local Japanese morphology + English lexical features. Only feature hashes persist."""
from collections import Counter
from functools import lru_cache
import hashlib, re, unicodedata

VERSION = 1
METHOD = 'janome-0.5.0-lemma+english-v1'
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

def extract(users):
    # Initial explicit human instruction only, never derived from later interventions or child copies.
    for n,(kind,text) in sorted(users.items()):
        if kind=='user_message':
            values=features(text) if isinstance(text,str) else {}
            return (n,sum(values.values()),METHOD),values
    return None,{}
