import sqlite3
from pathlib import Path
from contextlib import closing
import os
root=Path(__file__).resolve().parents[1]
src=root/'analytics.sqlite3'
if not src.exists(): raise SystemExit('Run make collect first')
for folder in ('public','dist'):
    dest=root/'frontend'/folder
    if folder=='dist' and not dest.exists(): continue
    dest.mkdir(exist_ok=True)
    tmp=dest/'analytics.tmp'
    with closing(sqlite3.connect(src)) as a, closing(sqlite3.connect(tmp)) as b: a.backup(b)
    os.replace(tmp,dest/'analytics.sqlite3')
