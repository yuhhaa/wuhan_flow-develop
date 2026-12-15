from pathlib import Path
from hashlib import sha256
import csv,sys
repo=Path(__file__).resolve().parents[4]
out=repo/"docs/3d-city-sandbox/nature-p11"
def digest(p):
    h=sha256()
    with p.open("rb") as f:
        while data:=f.read(1024*1024):h.update(data)
    return h.hexdigest()
def paths(directory):
    base=repo/directory
    if base.is_file():return [base]
    assert base.is_dir(),directory
    return sorted(p for p in base.rglob("*") if p.is_file() and "__pycache__" not in p.parts)
def write(file,rows):
    with file.open("w",encoding="utf8",newline="") as fp:
        w=csv.writer(fp);w.writerow(["path","files","bytes","sha256"]);w.writerows(rows)
groups=["tmp/nature-p1-build","tmp/nature-p1-r1","tmp/lod1-batch2-grid-ui","tmp/lod1-batch2-assets/geo/lod1/city-2a",
        "web/dist","web/public/competition","web/public/demo/daily-v2.0.2-citywide-independent-demand-2000",
        "web/src/competition","web/src/emissions","web/src/datasets","web/src/assistant","web/src/simulation","web/scripts/chat-local.mjs"]
if sys.argv[1] in ("before","check"):
    rows=[]
    for directory in groups:
        files=paths(directory);h=sha256()
        for f in files:h.update((f.relative_to(repo).as_posix()+"\t"+digest(f)+"\n").encode())
        rows.append((directory,len(files),sum(f.stat().st_size for f in files),h.hexdigest()))
    baseline=out/"frozen-before.csv"
    if sys.argv[1]=="before":
        assert not baseline.exists();write(baseline,rows)
    else:
        after=out/"frozen-after.csv";write(after,rows);assert after.read_bytes()==baseline.read_bytes()
        archive=repo/"docs/algorithm-correction/evidence/experiment.json"
        expected="cf1326d5c2df8978501838ef1264a621b10965296209ebf4e697620f58640aea"
        assert digest(archive)==expected, "192-task archive differs from round 4"
else:
    files=[]
    for p in ["web/scripts/nature/memory","web/scripts/nature/acceptance.mjs","web/scripts/nature/server.mjs","web/src/map/nature/layers.ts",
              "web/src/map/nature/memory.ts","web/tests/nature-memory.test.ts","tmp/nature-p11-build","tmp/nature-p11-context-build","docs/3d-city-sandbox/nature-p11"]:
        files.extend(paths(p))
    write(out/"sha256.csv",[(f.relative_to(repo).as_posix(),1,f.stat().st_size,digest(f)) for f in sorted(set(files)) if f!=out/"sha256.csv"])
