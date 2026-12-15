"""Package only the natural geography supplement and fingerprint the audited release."""
from pathlib import Path
from hashlib import sha256
import csv,json,zipfile
root=Path(__file__).resolve().parents[3]
docs=root/"docs/3d-city-sandbox/nature-p1"
stage=root/"tmp/nature-p1-r1"
files=sorted(p for p in stage.rglob("*") if p.is_file())
def hashfile(p):
    h=sha256()
    with p.open("rb") as f:
        while data:=f.read(1024*1024):h.update(data)
    return h.hexdigest()
def manifest(dest,paths):
    with dest.open("w",encoding="utf-8",newline="") as fp:
        out=csv.writer(fp);out.writerow(["path","bytes","sha256"])
        for p in sorted(set(paths)):out.writerow([p.relative_to(root).as_posix(),p.stat().st_size,hashfile(p)])
manifest(docs/"asset-sha256.csv",files)
archive=docs/"wuhan-nature-20261210-r1.zip"
with zipfile.ZipFile(archive,"w") as z:
    for p in files:
        info=zipfile.ZipInfo(p.relative_to(stage).as_posix(),(2026,12,10,0,0,0))
        info.compress_type=zipfile.ZIP_DEFLATED if p.suffix in (".txt",".json") else zipfile.ZIP_STORED
        z.writestr(info,p.read_bytes())
with zipfile.ZipFile(archive) as z:assert z.testzip() is None and len(z.namelist())==len(files)
sources=[root/p for p in [
    "web/src/map/TrafficMap.tsx","web/src/map/sandbox/detailAssets.ts","web/src/map/sandbox/cityLayer.ts",
    "web/scripts/lod1/batch2-server.mjs","web/tests/nature-layers.test.ts"]]
for p in ["web/src/map/nature","web/scripts/nature"]:sources.extend(f for f in (root/p).glob("*") if f.is_file())
sources.extend(p for p in docs.rglob("*") if p.is_file() and p.name!="delivery-sha256.csv")
# Only fingerprint chunks reachable from the final index; Vite staging can retain older, unreferenced hashes.
import re
dist=root/"tmp/nature-p1-build";index=dist/"index.html"
bundle={index};queue=[index]
while queue:
    path=queue.pop()
    for ref in re.findall(r"""(?:assets/|\./)?([\w.-]+\.(?:js|css))\b""",path.read_text(encoding="utf8")):
        child=dist/"assets"/ref
        if child.is_file() and child not in bundle:bundle.add(child);queue.append(child)
manifest(docs/"delivery-sha256.csv",sources+list(bundle))
print(len(files),"archived assets;",archive.stat().st_size,"bytes;",len(bundle),"UI files")
