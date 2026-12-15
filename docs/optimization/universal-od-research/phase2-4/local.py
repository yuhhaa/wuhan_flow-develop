"""Read-only historical inputs and local output primitives."""
import sys
from pathlib import Path
HERE24 = Path(__file__).resolve().parent
HISTORY = HERE24.parent / "phase2-3/od-comparison"
sys.path.append(str(HISTORY))
from adapter.paths import DB, BASE, META, ROOT, OLD, V2, ro, read, load, write, sha, dump, preflight
sys.path.insert(0,str(HERE24))

def check_inputs():
    preflight()
    manifest=HISTORY/"SHA256SUMS.txt"
    if sha(manifest)!="9a78f5907ccc2b46d57ce238280d4844c568380acc09ed85413928ee33c45536":
        raise ValueError("2.3 inventory mismatch")
    entries=manifest.read_text("utf8").splitlines()
    for line in entries:
        expected,name=line.split("  ",1)
        if sha(HISTORY/name)!=expected: raise ValueError(name)
    inputs=load(HISTORY/"input-verification.json")
    for name,value in inputs["sha256"].items():
        if sha(ROOT/name)!=value:raise ValueError(name)
    for folder in (OLD,BASE/"phase2-1-routing-simulation"):
        for x in read(folder/"changes.csv"):
            if sha(ROOT/x["path"])!=x["sha256"]:raise ValueError(x["path"])
    for line in (V2/"SHA256SUMS.txt").read_text("utf8").splitlines():
        expected,name=line.split("  ",1)
        if sha(V2/name)!=expected:raise ValueError(name)
    dump(HERE24/"input-check.json",dict(manifest=sha(manifest),entries=len(entries),prior=inputs,
                      old=sha(ROOT/META["old_db"]),new=sha(DB),od=sha(ROOT/META["od"])))
    print(len(entries),"verified")

if __name__=="__main__":check_inputs()

