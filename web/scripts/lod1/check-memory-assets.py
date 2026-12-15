"""Read-only verification of frozen artifacts and isolated benchmark builds."""
import hashlib
import json
import sys
from pathlib import Path

root = Path(__file__).resolve().parents[3]
output = root / "docs/3d-city-sandbox/lod1-memory"
original = root / "private/lod1-before-20261209/dist"
baseline = root / "web/dist"
candidate = root / "tmp/lod1-release-r2"
prior = json.loads((root / "docs/3d-city-sandbox/lod1-release/evidence/rollback.json").read_text())
def digest(p):
    with p.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()
def files(directory):
    return sorted(p.relative_to(directory) for p in directory.rglob("*") if p.is_file())
assert digest(baseline/"index.html") == prior["frozenIndex"]
assert digest(candidate/"index.html") == prior["finalIndex"]
frozen = files(original)
extras = set(files(baseline)) - set(frozen)
for key in frozen:
    assert digest(original/key) == digest(baseline/key), key
for key in extras:
    assert digest(baseline/key) == digest(root/"web/public"/key), key
trials = [root/"tmp"/name for name in ("lod1-memory-production","lod1-memory-coalesce","lod1-memory-sparse") if (root/"tmp"/name/"index.html").exists()]
groups = {}
for subpath in ("geo/lod1/20261201-r2","geo/lod1-detail/20261201-r1","geo/city-sandbox"):
    keys = files(candidate/subpath)
    combined = hashlib.sha256()
    for key in keys:
        reference = digest(candidate/subpath/key)
        combined.update(key.as_posix().encode()+b"\0"+reference.encode()+b"\n")
        assert digest(root/"web/public"/subpath/key) == reference
        for trial in trials:
            assert digest(trial/subpath/key) == reference, (trial.name,key)
    for trial in trials:
        assert files(trial/subpath) == keys
    groups[subpath] = {"files":len(keys),"sha256_path_and_file_hash":combined.hexdigest()}
result = {"verified_p1_backup_files":len(frozen),"additional_shared_static_files_compared_to_public":len(extras),"frozen_p1_index":prior["frozenIndex"],"frozen_r2_index":prior["finalIndex"],
          "isolated_index":{trial.name:digest(trial/"index.html") for trial in trials},"assets_verified":groups}
if "--verify-only" in sys.argv:
    assert result == json.loads((output/"rollback.json").read_text(encoding="utf-8"))
else:
    (output/"rollback.json").write_text(json.dumps(result,indent=2),encoding="utf-8")
print(json.dumps(result,indent=2))
