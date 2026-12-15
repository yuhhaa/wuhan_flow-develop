"""Verify the public synthetic release evidence. Run from any working directory."""
import csv
import hashlib
import json
import math
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
AUDIT = ROOT / "docs/algorithm-audit/evidence"
RELEASE = ROOT / "docs/algorithm-correction"
E = RELEASE / "evidence"


def read(path):
    return json.loads(path.read_text(encoding="utf-8-sig"))


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def percentiles(values):
    ordered = sorted(values)
    return {f"p{p}": ordered[math.ceil(len(values) * p / 100) - 1] for p in (50, 95)}


def change_manifest():
    """Check backups against pre-edit digests before describing the delivered files."""
    rows = []
    for folder in (ROOT/"docs/ai-assistant", RELEASE):
        with (folder/"before.csv").open(encoding="utf-8-sig") as f:
            for row in csv.DictReader(f):
                path = Path(row["file"])
                original = (folder/"backup"/path)
                before = row["sha256"].lower()
                assert digest(original) == before, path
                after = digest(ROOT/path)
                if after != before:
                    rows.append((path.as_posix(), "modified", before, after, original.relative_to(ROOT).as_posix()))
    new_files = [
        "web/src/assistant/Chat.tsx", "web/src/assistant/chat.css", "web/src/competition/noWaitSearch.ts",
        "web/scripts/chat-provider.mjs", "web/scripts/chat-local.mjs", "web/scripts/chat-local.d.mts",
        "web/scripts/chat-check.mjs", "web/scripts/correction-performance.mjs", "web/scripts/correction-memory.mjs",
        "web/tests/correction-oracle.test.ts", "tools/competition/gps_fidelity.py", "tools/competition/manual_docx.py",
        "tools/competition/render_manual.ps1", "tools/competition/verify_correction.py", "docs/ai-assistant/README.md",
        "docs/algorithm-correction/README.md", "docs/algorithm-correction/性能与回归.md",
    ]
    new_files += ["docs/product-manual/" + name for name in (
        "用户使用说明.md", "核心算法说明.md", "修复后的功能-算法对应表.csv", "WUHAN FLOW 使用说明与核心算法.docx")]
    rows.extend((name, "added", "", digest(ROOT/name), "") for name in new_files)
    with (RELEASE/"changes.csv").open("w", encoding="utf-8-sig", newline="") as f:
        writer = csv.writer(f)
        writer.writerow(("file", "change", "sha256_before", "sha256_after", "backup"))
        writer.writerows(sorted(rows))


def run():
    archive = read(AUDIT / "experiment.json")
    latest = read(E / "experiment.json")
    assert archive["taskHash"] == latest["taskHash"]
    assert len(latest["records"]) == len(archive["records"]) == 192
    changed_dispatch = 0
    states = Counter()
    for new, old in zip(latest["records"], archive["records"]):
        assert new["input"] == old["input"] and new["task"] == old["task"]
        assert new["baseline"] == old["baseline"]
        assert new["event"] == old["event"]
        states.update(new["statuses"])
        base, current = new["baseline"][2], new["event"][2]
        if base and current and base["depart"] != current["depart"]:
            changed_dispatch += 1
    comparisons = read(E / "oracle.json")
    assert len(comparisons) == 96 * 3
    gaps = []
    for row in comparisons:
        a, b = row["actual"], row["oracle"]
        assert (a is None) == (b is None)
        if a:
            assert a["arrive"] == b["arrive"]
            gaps.append(abs(a["kg"] - b["kg"]))
    assert max(gaps) < 1e-8
    frozen_files = {}
    with (AUDIT / "before.csv").open(encoding="utf-8-sig") as f:
        for row in csv.DictReader(f):
            if row["file"] in ("docs/competition-upgrade/round2/cohort.json",
                               "docs/competition-upgrade/custom-policy/batch.json",
                               "docs/user-terminology/after/comparison.json"):
                sha = digest(ROOT / row["file"])
                assert sha == row["sha256"].lower()
                frozen_files[row["file"]] = sha
    assert len(frozen_files) == 3
    assert read(RELEASE / "screenshots/site/comparison.json") == latest["daily"]
    new_batch = read(RELEASE/"screenshots/new-batch.json")
    assert new_batch["model"].endswith("event-label-v2") and new_batch["importedResultEqualsOriginal"]
    gps = read(E / "gps.json")
    pair = gps["comparison"]
    assert gps["source"] == "synthetic_20261119"
    assert pair["canonicalOdAccess"] == pair["odAccess"] == {"outside_network": 42, "ambiguous_access": 5}
    assert pair["roadSequence"] == dict(reference=67, restored=69, both=66, added=3, lost=1)
    assert gps["road5minL1"] == 4 and gps["maxTimeErrorUs"] == 0
    assert all(item["exitCode"] == 0 for item in read(E / "checks/results.json")["checks"])
    assert read(ROOT/"docs/ai-assistant/evidence/checks-browser.json")["realModelVerified"] is False
    render = read(E / "manual-final/render.json")
    assert render["pages"] == 10 and render["inputSha256"].lower() == digest(
        ROOT/"docs/product-manual/WUHAN FLOW 使用说明与核心算法.docx")
    runs = [read(E / f"process-{i}.json") for i in range(1, 4)]
    performance = {}
    for r in runs:
        assert len(r["samples"]) == 91 and r["samples"][-1]["elapsedMs"] >= 899000
        assert not r["errors"] and r["away"] and r["back"]
        assert all(s["playing"] for s in r["samples"])
    for kind in ("cold", "warm"):
        starts = [s for r in runs for s in r["startup"] if s["kind"] == kind]
        performance[kind] = {key: percentiles([s[key] for s in starts])
                             for key in ("shell", "firstWindow", "stats")}
    output = dict(frozenFiles=frozen_files, taskHash=latest["taskHash"],
                  archivedTasksCompared=192, eventV1TasksCompared=192,
                  s2DeparturesChangedFromGrid=changed_dispatch, statuses=states,
                  syntheticOdAccess=pair["odAccess"], oracleComparisons=len(comparisons), oracleFeasible=len(gaps),
                  maxOracleKgDifference=max(gaps), startupMilliseconds=performance,
                  minimumMinutes=min(r["samples"][-1]["elapsedMs"]/60000 for r in runs))
    (E/"release-check.json").write_text(json.dumps(output, indent=2), encoding="utf-8")
    change_manifest()
    print(json.dumps(output, ensure_ascii=False))


if __name__ == "__main__":
    run()
