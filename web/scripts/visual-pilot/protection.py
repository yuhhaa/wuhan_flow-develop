"""Compare protected resources to the P1.1 ledgers without rewriting them."""
import csv
from hashlib import sha256
from pathlib import Path

repo = Path(__file__).resolve().parents[3]
old = repo/'docs/3d-city-sandbox/nature-p11'
out = repo/'docs/3d-city-sandbox/visual-realism-pilot/protected.csv'

def digest(path):
    h = sha256()
    with path.open('rb') as f:
        while block := f.read(1024*1024):
            h.update(block)
    return h.hexdigest()

rows = []
for row in csv.DictReader((old/'frozen-after.csv').open()):
    target = repo/row['path']
    files = [target] if target.is_file() else sorted(f for f in target.rglob('*') if f.is_file() and '__pycache__' not in f.parts)
    h = sha256()
    for f in files:
        h.update((f.relative_to(repo).as_posix()+'\t'+digest(f)+'\n').encode())
    rows.append([row['path'],len(files),row['sha256'],h.hexdigest()])
for row in csv.DictReader((old/'sha256.csv').open()):
    if row['path'].startswith(('tmp/nature-p11-context-build/','tmp/nature-p11-build/')):
        rows.append([row['path'],1,row['sha256'],digest(repo/row['path'])])
archive='docs/algorithm-correction/evidence/experiment.json'
rows.append([archive,1,'cf1326d5c2df8978501838ef1264a621b10965296209ebf4e697620f58640aea',digest(repo/archive)])
with out.open('w',newline='') as f:
    w=csv.writer(f)
    w.writerow(['path','file_count','p11_sha256','current_sha256'])
    w.writerows(rows)
assert all(a==b for _,_,a,b in rows),[p for p,_,a,b in rows if a!=b]
