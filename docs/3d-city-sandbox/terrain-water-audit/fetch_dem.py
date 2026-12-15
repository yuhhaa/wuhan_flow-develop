"""Download the five intersecting public GLO-90 granules. Preserve source checksum and HTTP metadata."""
import concurrent.futures
import hashlib
import json
import subprocess
from pathlib import Path
from xml.etree import ElementTree as ET

D=Path(__file__).resolve().parent
target=D.parents[2]/"tmp/terrain-water-audit"
src=target/"dem"
src.mkdir(exist_ok=True)
host="https://copernicus-dem-90m.s3.amazonaws.com/"
def fetch(cell):
    y,x=cell
    name=f"Copernicus_DSM_COG_30_N{y}_00_E{x}_00_DEM"
    listing=ET.fromstring(subprocess.check_output(["curl.exe","-fsSL","--retry","2",host+"?list-type=2&prefix="+name+"/"]))
    desc=next(row for row in listing.findall("{*}Contents") if row.findtext("{*}Key")==f"{name}/{name}.tif")
    key=desc.findtext("{*}Key")
    etag=desc.findtext("{*}ETag").strip('"')
    p=src/(name+".tif")
    if not p.exists() or hashlib.md5(p.read_bytes()).hexdigest()!=etag:
        pending=p.with_suffix(".part")
        subprocess.run(["curl.exe","-fsSL","--max-time","100","--retry","2",host+key,"-o",str(pending)],check=True)
        assert pending.stat().st_size==int(desc.findtext("{*}Size")) and hashlib.md5(pending.read_bytes()).hexdigest()==etag
        pending.replace(p)
    return dict(cell=cell,url=host+key,etag=etag,lastModified=desc.findtext("{*}LastModified"),bytes=p.stat().st_size,
                sha256=hashlib.sha256(p.read_bytes()).hexdigest())
if __name__=="__main__":
    with concurrent.futures.ThreadPoolExecutor(max_workers=3) as pool:
        rows=list(pool.map(fetch,json.loads((target/"dem-cells.json").read_bytes())))
    (D/"dem-files.json").write_text(json.dumps(rows,indent=2),encoding="utf8")
    print(len(rows),sum(r["bytes"] for r in rows))
