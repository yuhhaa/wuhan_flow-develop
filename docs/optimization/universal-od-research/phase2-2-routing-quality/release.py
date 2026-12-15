"""Seal or verify the independent candidate. Never write to the prior research editions."""
import argparse
import csv
import hashlib
import json
from study import HERE,ROOT,network

def sha(path):
    with path.open("rb") as f:return hashlib.file_digest(f,"sha256").hexdigest()
def inventory():
    files=[p for p in HERE.rglob("*") if p.is_file() and "__pycache__" not in p.parts and p not in {HERE/"changes.csv",HERE/"changes.sha256"}]
    files.append(ROOT/"web/vite.routing-phase22.config.ts")
    build=ROOT/"tmp/phase2-2-quality-build"
    assert (build/"index.html").is_file()
    files.extend(p for p in build.rglob("*") if p.is_file())
    for p in sorted(files):
        relative=p.relative_to(ROOT).as_posix()
        kind="逐边结果" if "/witnesses/" in relative else "浏览器验收" if "/gallery/" in relative else "测量与回归" if "/evidence/" in relative else "代码、构建与复现"
        yield dict(path=relative,kind=kind,bytes=str(p.stat().st_size),sha256=sha(p))
def main():
    parser=argparse.ArgumentParser();parser.add_argument("--seal",action="store_true");args=parser.parse_args()
    rows=list(inventory());manifest=HERE/"changes.csv";signature=HERE/"changes.sha256"
    if args.seal:
        with manifest.open("w",encoding="utf-8-sig",newline="") as f:
            w=csv.DictWriter(f,fieldnames=rows[0]);w.writeheader();w.writerows(rows)
        signature.write_text(sha(manifest)+"  changes.csv\n",encoding="ascii")
    with manifest.open(encoding="utf-8-sig") as f:assert rows==list(csv.DictReader(f))
    assert sha(manifest)==signature.read_text().split()[0]
    summary=json.loads((HERE/"evidence/summary.json").read_text("utf8"))
    assert summary["scenarioRows"]==7128 and summary["postPolicyViolations"]==0
    frozen=json.loads((HERE/"frozen-check.json").read_text("utf8"))
    assert frozen["scenarioResults"]==1152 and frozen["solverBundleMatchesFrozen"] and not frozen["differences"]
    assert sha(HERE.parent/"od-inputs.csv")=="254e5fbd795d68e599fbe7d34b47c2ebe74e4cdc2fcdda178632f61454f02bc2"
    with (HERE/"evidence/export-rechecks.csv").open(encoding="utf-8-sig") as f:
        checked=list(csv.DictReader(f))
    assert len(checked)==sum(summary["returned"].values()) and all(r["passed"]=="1" for r in checked)
    with (HERE/"evidence/http-replay.csv").open(encoding="utf-8-sig") as f:
        http=list(csv.DictReader(f))
    assert len({(r["id"],r["mode"],r["scenario"]) for r in http})==7128 and all(r["match"]=="1" for r in http)
    review=json.loads((HERE/"review22/comparison.json").read_text("utf8"))
    assert review["flags"]==0 and review["identicalSealedSnaps"] and review["oldS1retained"]==863
    assert sha(HERE/"phase22-search.dll")==(HERE/"native.sha256").read_text().strip()
    def table(name):
        with (HERE/"evidence"/name).open(encoding="utf-8-sig") as f:return list(csv.DictReader(f))
    assert len(table("policy-bounds.csv"))==30 and len(table("offline-26.csv"))==26
    assert len(table("ABC-disconnected.csv"))==209 and len(table("time-results.csv"))==312
    assert len(table("special-rechecks.csv"))==1801 and all(r["conflicts"]=="0" for r in table("special-rechecks.csv") if r["scenario"]!="S0")
    assert all((HERE/"gallery"/(case+"-"+edition+".png")).is_file() for case in ("OD0376","OD1167","OD1168","OD1154") for edition in ("A","B"))
    assert not json.loads((HERE/"gallery/edge-check.json").read_text("utf8"))["errors"]
    print(len(rows),"verified files",sha(manifest))
if __name__=="__main__":main()

