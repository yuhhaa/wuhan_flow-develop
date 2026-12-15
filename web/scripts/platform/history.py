"""Run the 2.4 input checks with the single report redirected outside the archive."""
from pathlib import Path
import json
import sys

root = Path(__file__).resolve().parents[3]
base = root / "docs/optimization/universal-od-research"
report = root / "docs/development/platform-integration/evidence/history.json"
sys.path.insert(0, str(base / "phase2-4"))
import local

def record(path, data):
    assert path == local.HERE24 / "input-check.json"
    assert data == local.load(path)
    folders = [local.OLD, base/"phase2-1-routing-simulation"]
    counts = {folder.name:len(local.read(folder/"changes.csv")) for folder in folders}
    counts["phase2-3/road-network-v2"] = len((local.V2/"SHA256SUMS.txt").read_text().splitlines())
    counts["phase2-3/od-comparison"] = data["entries"]
    seal = local.HERE24 / "SHA256SUMS.txt"
    assert local.sha(seal) == "380dbdc0f7a72e7e294cbe6af97aba7c34cae88d6efdeea7032b052373c7a3ce"
    for line in seal.read_text().splitlines():
        digest, rel = line.split("  ", 1)
        assert local.sha(local.HERE24 / rel) == digest, rel
    counts["phase2-4"] = len(seal.read_text().splitlines())
    values = {k:data[k] for k in ("old","new","od","manifest")}
    report.write_text(json.dumps(dict(verified=counts,sha256=values), indent=2), encoding="utf8")
    print(counts)

if __name__ == "__main__":
    local.dump = record
    local.check_inputs()

