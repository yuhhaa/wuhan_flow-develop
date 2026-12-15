"""Freeze application code and the exact runtime assets. Restore only to a new folder."""
import argparse
import hashlib
import json
from pathlib import Path
import zipfile

ROOT = Path(__file__).resolve().parents[2]
VAULT = ROOT/"private/application-snapshots"

def sha(data):
    return hashlib.sha256(data).hexdigest()

def files():
    for name in ("README.md",".gitignore","web/package.json","web/package-lock.json","web/index.html","web/tsconfig.json","web/vite.config.ts","web/eslint.config.js","web/.env.example"):
        yield ROOT/name
    for name in ("web/src","web/scripts","web/tests","web/public","tools"):
        for p in sorted((ROOT/name).rglob("*")):
            if p.is_file() and "__pycache__" not in p.parts and (name!="tools" or p.suffix in {".ts",".py",".mjs",".ps1",".md"}):
                yield p

def freeze(label):
    dest=VAULT/label
    dest.mkdir(parents=True,exist_ok=False)
    manifest={}
    with zipfile.ZipFile(dest/"application.zip","x",zipfile.ZIP_DEFLATED,compresslevel=2) as z:
        for p in files():
            name=p.relative_to(ROOT).as_posix()
            data=p.read_bytes()
            z.writestr(name,data)
            manifest[name]=sha(data)
    (dest/"files.json").write_text(json.dumps(manifest,sort_keys=True,indent=1),encoding="utf8")
    return dest

def check(folder,restore=None):
    manifest=json.loads((folder/"files.json").read_text(encoding="utf8"))
    if restore:
        restore.mkdir(parents=True,exist_ok=False)
    with zipfile.ZipFile(folder/"application.zip") as z:
        if sorted(z.namelist())!=sorted(manifest):raise ValueError("文件清单不符")
        for name,digest in manifest.items():
            path=Path(name)
            if path.is_absolute() or path.drive or ".." in path.parts:raise ValueError("无效成员")
            data=z.read(name)
            if sha(data)!=digest:raise ValueError("成员摘要不符")
            if restore:
                target=restore/path
                target.parent.mkdir(parents=True,exist_ok=True)
                target.write_bytes(data)
                if sha(target.read_bytes())!=digest:raise ValueError("恢复不一致")
    return len(manifest)

if __name__=="__main__":
    ap=argparse.ArgumentParser()
    ap.add_argument("action",choices=["freeze","verify","restore"])
    ap.add_argument("label",choices=["competition-r2-before","competition-r2-after"])
    ap.add_argument("--destination",type=Path)
    args=ap.parse_args()
    folder=freeze(args.label) if args.action=="freeze" else VAULT/args.label
    if args.action=="restore" and args.destination is None:ap.error("需要新目录")
    print(args.label,check(folder,args.destination if args.action=="restore" else None),sha((folder/"files.json").read_bytes()))
