"""Check the ordinary build for accidental inclusion of either private sample."""
import hashlib
import json
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]
sample=ROOT/"private/private-test-data/real-gps-sample"
packages=[json.loads((sample/name).read_text(encoding="utf8")) for name in ("real_gps_import.json","real_gps_gap_import.json")]
markers=set()
for package in packages:
    for p in package["observations"]:
        markers.add(json.dumps([p["longitude"],p["latitude"]],separators=(",",":")))
        markers.add(p["observed_at"])
files=[p for folder in ("web/dist","web/public") for p in (ROOT/folder).rglob("*") if p.is_file() and p.suffix.lower() in (".js",".json",".csv",".html",".map")]
hits=[]
for file in files:
    text=file.read_text(encoding="utf8",errors="ignore")
    if any(marker in text for marker in markers):
        hits.append(str(file.relative_to(ROOT)))
assert not hits, "Private observation markers found in public files"
ignores=(ROOT/".gitignore").read_text(encoding="utf8")
assert "/private/" in ignores
ref=json.loads((ROOT/"docs/algorithm-correction/evidence/release-check.json").read_text(encoding="utf8"))
for file,expected in ref["frozenFiles"].items():
    assert hashlib.sha256((ROOT/file).read_bytes()).hexdigest()==expected
report={"publicFilesChecked":len(files),"privateObservationMarkerHits":len(hits),"privateDirectoryExcluded":True,"frozenArchiveHashesUnchanged":True}
(ROOT/"docs/real-gps-local-test/evidence/release-scan.json").write_text(json.dumps(report,indent=2),encoding="utf8")
print(json.dumps(report))
