"""Deterministic archive of the two trial releases. Never writes into a served production root."""
from pathlib import Path
import hashlib
import json
import zipfile

root = Path(__file__).resolve().parents[3]
out = root / "docs/3d-city-sandbox/lod1-2a"
assets = root / "tmp/lod1-batch2-assets"
files = [(p.relative_to(assets).as_posix(), p)
         for rel in ("city-2a", "delta-2a")
         for p in (assets / "geo/lod1" / rel).rglob("*") if p.is_file()]
files += [("audit/" + f, out / f) for f in
          ("2a-objects.csv", "district-check.csv", "ledger-verification.json", "disk-verification.json", "spatial.csv")]

def archive_entry(name):
    entry = zipfile.ZipInfo(name, (2026, 12, 1, 20, 58, 14))
    entry.compress_type = zipfile.ZIP_DEFLATED
    entry.external_attr = 0o644 << 16
    return entry

dest = out / "wuhan-lod1-2a-trial.zip"
hashes = {}
with zipfile.ZipFile(dest, "w") as z:
    for name, p in sorted(files):
        data = p.read_bytes()
        hashes[name] = hashlib.sha256(data).hexdigest()
        z.writestr(archive_entry(name), data)
    z.writestr(archive_entry("SHA256SUMS"), "".join(f"{h}  {n}\n" for n,h in hashes.items()))
with zipfile.ZipFile(dest) as z:
    assert z.testzip() is None
    assert all(hashlib.sha256(z.read(n)).hexdigest() == h for n,h in hashes.items())
(out / "package.json").write_text(json.dumps({"file":dest.name,"bytes":dest.stat().st_size,
    "sha256":hashlib.sha256(dest.read_bytes()).hexdigest(),"verified_files":len(files)},indent=2),encoding="utf8")
