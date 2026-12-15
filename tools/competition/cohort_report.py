"""Summarize all predeclared tasks; pair deltas only on common feasible support."""
import csv
import json
import statistics
from collections import defaultdict
from pathlib import Path

ROOT=Path(__file__).resolve().parents[2]
OUT=ROOT/"docs/competition-upgrade/round2"
metrics=("km","driveS","waitS","totalS","fuelL","electricKwh","kg")
variants={"reference":"参考假设","loadHigh":"行驶单位用量 +25%","factorLow":"排放因子 −20%","factorHigh":"排放因子 +20%","idleUse":"等待用量 2 L/h 或 4 kWh/h","flatSpeed":"取消速度偏离惩罚","tightDelivery":"到达期限 25 分钟","fixedDispatch":"固定发车时刻"}

def summarize(rows):
    count=len(rows)
    scenarios=[]
    for i in range(3):
        values=[r["outcomes"][i] for r in rows if "kg" in r["outcomes"][i]]
        scenarios.append({"completed":len(values),"infeasible":count-len(values),"rate":len(values)/count,
            **{k:sum(v[k] for v in values) for k in metrics}})
    differences=[]
    for a,b in [(0,1),(1,2)]:
        pairs=[(r["outcomes"][a],r["outcomes"][b]) for r in rows if all("kg" in r["outcomes"][i] for i in [a,b])]
        sums={k:sum(y[k]-x[k] for x,y in pairs) for k in metrics}
        differences.append({"paired":len(pairs),"excluded":count-len(pairs),"unpairedGain":sum("kg" not in r["outcomes"][a] and "kg" in r["outcomes"][b] for r in rows),
                            **sums,"meanKg":sums["kg"]/len(pairs) if pairs else None,"lower":sum(y["kg"]<x["kg"]-1e-8 for x,y in pairs),"higher":sum(y["kg"]>x["kg"]+1e-8 for x,y in pairs)})
    times=sorted(r["ms"] for r in rows)
    return {"tasks":count,"scenarios":scenarios,"delta":differences,"medianMs":statistics.median(times),"p95Ms":times[(95*len(times)+99)//100-1],"catalogHits":sum(r["cache"] for r in rows)}

def run():
    raw=json.loads((OUT/"cohort.json").read_text(encoding="utf8"))
    by=defaultdict(list)
    for row in raw["rows"]:by[row["variant"]].append(row)
    expected={f"{p}/{c}/{e}/{t}" for p in range(len(raw["pairs"])) for c in raw["rates"] for e in ("electric","fuel") for t in raw["times"]}
    assert set(by)==set(variants)
    for rows in by.values():assert len(rows)==len(expected) and {r["task"] for r in rows}==expected
    results={v:summarize(by[v]) for v in variants}
    reference=by["reference"]
    group_reports=[]
    for key in ("geography","departure","vehicleClass","energy"):
        groups=defaultdict(list)
        for row in reference:groups[row["geography"] if key=="geography" else row["request"][key]].append(row)
        for value,rows in groups.items():group_reports.append({"dimension":key,"value":value,**summarize(rows)})
    summary={"schema":"competition-cohort-2","source":"synthetic_fixed_factorial","tasks":len(expected),"variantCount":len(by),"requestCount":len(raw["rows"]),"network":raw["network"],"variants":variants,"results":results,"groups":group_reports}
    (OUT/"cohort-summary.json").write_text(json.dumps(summary,indent=2,ensure_ascii=False),encoding="utf8")
    # Immutable public summary contains only scenario comparisons for the fixed artificial population.
    public={"tasks":len(expected),"variants":[{"label":variants[name],"feasible":[s["completed"] for s in v["scenarios"]],"deltas":[{"n":d["paired"],"kg":d["kg"]} for d in v["delta"]]} for name,v in results.items()]}
    (ROOT/"web/public/competition/cohort-summary.json").write_text(json.dumps(public,ensure_ascii=False),encoding="utf8")
    with (OUT/"task-results.csv").open("w",newline="",encoding="utf-8-sig") as f:
        fields=["task","geography","variant","scenario","feasible",*metrics,"reasons","jointSolverMs","proposalCacheHit"]
        writer=csv.DictWriter(f,fieldnames=fields);writer.writeheader()
        for r in raw["rows"]:
            for o in r["outcomes"]:writer.writerow({"task":r["task"],"geography":r["geography"],"variant":r["variant"],"scenario":o["scenario"],"feasible":"kg" in o,
                **{k:o.get(k) for k in metrics},"reasons":" | ".join(o.get("reasons",[])),"jointSolverMs":r["ms"],"proposalCacheHit":r["cache"]})
    print(public["variants"][0])
if __name__=="__main__":run()
