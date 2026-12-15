"""Build the customer view from the frozen round-two synthetic experiments only."""
import hashlib
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SOURCE = ROOT / "docs/competition-upgrade/round2"
OUTPUT = ROOT / "web/public/competition/assessment-round2.json"


def read(name):
    return json.loads((SOURCE / name).read_text(encoding="utf8"))


def publish():
    raw, summary = read("cohort.json"), read("cohort-summary.json")
    if (summary["source"] != "synthetic_fixed_factorial" or raw["method"] != "finite-v2"
            or raw["network"] != summary["network"]):
        raise ValueError("实验来源或版本不匹配")
    variants = {}
    inputs = "pair date departure algorithm objective vehicleClass energy window deadline maxDetour baseRate carbonFactor idleRate speedPenalty startHour endHour applicability".split()
    metrics = "km driveS waitS kg fuelL electricKwh".split()
    for key, label in summary["variants"].items():
        rows = {}
        totals = summary["results"][key]
        for row in raw["rows"]:
            if row["variant"] != key:
                continue
            task = row["task"]
            if task in rows:
                raise ValueError("同一假设下出现重复任务")
            rows[task] = {
                "geography": row["geography"],
                "request": {field: row["request"][field] for field in inputs},
                "outcomes": [{field: item[field] for field in metrics} if "kg" in item else None
                             for item in row["outcomes"]],
            }
        if len(rows) != totals["tasks"] or len(rows) != summary["tasks"]:
            raise ValueError("实验任务分母不一致")
        for i, scenario in enumerate(totals["scenarios"]):
            feasible = [r["outcomes"][i] for r in rows.values() if r["outcomes"][i] is not None]
            if len(feasible) != scenario["completed"] or abs(sum(r["kg"] for r in feasible) - scenario["kg"]) > 1e-6:
                raise ValueError("实验明细与情景汇总不一致")
        variants[key] = {"label": label, "scenarios": totals["scenarios"], "delta": totals["delta"], "tasks": rows}
    payload = {"source": summary["source"], "model": "competition-finite-plans-v2", "network": raw["network"],
               "pairs": raw["pairs"], "count": summary["tasks"], "variants": variants,
               "sourceSha256": {n: hashlib.sha256((SOURCE / n).read_bytes()).hexdigest()
                                for n in ("cohort.json", "cohort-summary.json")}}
    OUTPUT.write_text(json.dumps(payload, ensure_ascii=False, separators=(",", ":")), encoding="utf8")


if __name__ == "__main__":
    publish()
