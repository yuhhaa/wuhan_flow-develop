from pathlib import Path
import csv,gzip,hashlib,json,sys,sqlite3
csv.field_size_limit(16 * 1024 * 1024)
OUT=Path(__file__).resolve().parents[1]
BASE=OUT.parents[1]
ROOT=BASE.parents[2]
OLD=BASE/"phase2-2-routing-quality"
V2=OUT.parent/"road-network-v2"
META=json.loads((V2/"input-manifest.json").read_bytes())
DB=V2/"candidate"/(META["version"]+".sqlite")
sys.path.insert(0,str(ROOT/"tmp/citywide-lod1-audit/pylib"))
sys.path.insert(0,str(OLD))
def sha(path):
    with Path(path).open("rb") as f:return hashlib.file_digest(f,"sha256").hexdigest()
def read(path):
    with Path(path).open(encoding="utf-8-sig",newline="") as f:return list(csv.DictReader(f))
def write(path,rows):
    rows=list(rows);path=Path(path);path.parent.mkdir(parents=True,exist_ok=True)
    with path.open("w",encoding="utf-8-sig",newline="") as f:
        if rows:
            w=csv.DictWriter(f,fieldnames=list(rows[0]));w.writeheader();w.writerows(rows)
def dump(path,value):
    path=Path(path);path.parent.mkdir(parents=True,exist_ok=True)
    raw=json.dumps(value,ensure_ascii=False,separators=(",",":"),allow_nan=False).encode()
    path.write_bytes(gzip.compress(raw,compresslevel=1,mtime=0) if path.suffix==".gz" else raw)
def load(p):
    p=Path(p)
    return json.loads(gzip.decompress(p.read_bytes()) if p.suffix==".gz" else p.read_bytes())
def ro(path):
    d=sqlite3.connect(Path(path).resolve().as_uri()+"?mode=ro&immutable=1",uri=True);d.row_factory=sqlite3.Row
    return d
def preflight():
    for key in ("old_db","od","pbf","old_pbf","districts"):
        assert sha(ROOT/META[key])==META[("district" if key=="districts" else key)+"_sha256"],key
    assert sha(DB)=="c27585a9dcaa72b08792a92c1a16d54e970dd3b4c454e441361b6cafe53bed76"
    assert sha(V2/"SHA256SUMS.txt")=="81bb7e7cf16f8ea37a7587e851ba27eb1ddfd7590eb3f8c516cc7ed06e560515"
