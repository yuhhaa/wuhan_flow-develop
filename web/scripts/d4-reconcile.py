"""Recompute the public downloaded ledgers without importing application code."""
import csv
import json
import math
from pathlib import Path

report_dir = Path(__file__).resolve().parents[2] / "docs/optimization/d4"


def load(directory, name):
    return json.loads((directory / name).read_text(encoding="utf-8-sig"))


def csv_values(directory, name):
    with (directory / name).open(encoding="utf-8-sig", newline="") as stream:
        rows = csv.reader(stream)
        assert next(rows) == ["对象", "指标", "值"]
        return {(obj, key): value for obj, key, value in rows}


def close(actual, expected):
    if expected is None:
        assert actual in (None, "")
    else:
        assert math.isclose(float(actual), expected, abs_tol=1e-8, rel_tol=1e-10), (actual, expected)


def batch_check(directory, prefix):
    batch = load(directory, prefix + "batch.json")
    rows = batch["variants"][0]["rows"]
    summary = load(directory, prefix + "summary.json")
    ui = load(directory, prefix + "ui.json")
    detail = summary["任务明细"]
    values = csv_values(directory, prefix + "summary.csv")
    assert len(rows) == len({r["id"] for r in rows}) == summary["任务数"]
    assert summary["实验指纹"] == batch["fingerprint"]
    assert len(detail) == 3 * len(rows)
    for row in rows:
        for i, outcome in enumerate(row["outcomes"]):
            code = f"S{i}"
            obj = row["id"] + "/" + code
            item, = [r for r in detail if r["任务ID"] == row["id"] and r["方案"] == code]
            assert values[obj, "状态"] == item["状态"]
            assert values[obj, "未计入原因"] == item["未计入原因"]
            for k, field in [("里程km", "distanceKm"), ("到达秒", "arrive"), ("等待秒", "waitS"), ("估算排放kgCO2", "kg"), ("总能耗", "energy")]:
                expected = (outcome["plan"] or {}).get(field)
                close(values[obj, k], expected)
                close(item[k], expected)
    pairs = []
    for i, label in enumerate(["政策相对基准", "优化相对政策"]):
        code = f"S{i+1}−S{i}"
        common = [r["outcomes"][i:i+2] for r in rows if all(o["plan"] for o in r["outcomes"][i:i+2])]
        accounted = [(a["plan"]["kg"], b["plan"]["kg"]) for a, b in common if all(o["plan"]["kg"] is not None for o in [a,b])]
        baseline = sum(a for a, b in accounted)
        reduction = sum(a-b for a,b in accounted) if accounted else None
        rate = reduction/baseline if baseline else None
        for k,v in [("共同完成任务数",len(common)), ("双侧可核算数",len(accounted)), ("估算排放减少量（kg CO₂）",reduction), ("减少率（比例）",rate)]:
            close(values[code,k], v)
            close(summary[label][k], v)
        line = ui["pairUi"][i]
        assert f"共同完成 {len(common)} / {len(rows)} 项" in line and f"双侧可核算 {len(accounted)} 项" in line
        if rate:
            assert ("增加 " if rate < 0 else "减少 ") + f"{abs(rate)*100:.2f}%" in line
        pairs.append(dict(pair=code,common=len(common),accounted=len(accounted),reductionKg=reduction,rate=rate))
    return {"tasks":len(rows),"pairs":pairs}


report = {}
for name in ["ordinary","d3"]:
    directory = report_dir/name
    report[name] = {prefix or "linked":batch_check(directory,prefix) for prefix in ["","multi-"]}

data = load(report_dir/"ordinary","traffic.json")
records = data["paired"]["details"]
values = csv_values(report_dir/"ordinary","traffic.csv")
assert len({r["tripId"] for r in records}) == len(records) == data["paired"]["total"]
accounted = [r for r in records if not r["exclusion"]]
for r in records:
    for key in ["baselineStatus", "policyStatus"]:
        assert values[r["tripId"], key] == r[key]
    for k in ["baselineKg","policyKg"]:
        close(values[r["tripId"],k], r[k])
    assert values[r["tripId"],"exclusion"] == r["exclusion"]
delta = sum(r["policyKg"]-r["baselineKg"] for r in accounted)
close(data["paired"]["kg"],delta)
close(values["汇总","kg"],delta)
close(values["汇总","withFactors"],len(accounted))
assert len(accounted)==data["paired"]["withFactors"]
counts = {
    "common": sum(r["baselineStatus"] == r["policyStatus"] == "completed" for r in records),
    "baseCompleted": sum(r["baselineStatus"] == "completed" for r in records),
    "policyCompleted": sum(r["policyStatus"] == "completed" for r in records),
}
for key, count in counts.items():
    close(data["paired"][key], count)
    close(values["汇总", key], count)
base_kg = sum(r["baselineKg"] for r in accounted)
rate = -delta / base_kg if base_kg else None
close(data["paired"]["reductionRate"], rate)
close(values["汇总", "reductionRate"], rate)
activity_reduction = data["baseline"]["emissionsKg"] - data["policy"]["emissionsKg"]
workspace = load(report_dir / "ordinary", "workspace.json")
card, = [c["cardKg"] for c in workspace["checks"] if "cardKg" in c]
close(card, activity_reduction)
report["traffic"] = {"total":len(records),**counts,"accounted":len(accounted),"changeKg":delta,
                     "pairedReductionRate":rate,"roadActivityReductionKg":activity_reduction,
                     "workspaceCardKg":card,"date":data["input"]["date"]}
(report_dir/"reconciliation.json").write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding="utf8")
print("Verified both production builds, UI readings, CSV/JSON task details, and traffic totals.")
