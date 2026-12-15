"""Reconcile actual Edge downloads with frozen public evidence. No application imports."""
import csv
import json
import math
from pathlib import Path

root = Path(__file__).resolve().parents[2]
evidence = root / "docs/optimization/d5/evidence"
d4 = root / "docs/optimization/d4"


def read(path):
    return json.loads(path.read_text(encoding="utf-8-sig"))


def equal(actual, expected):
    if isinstance(expected, bool) or not isinstance(expected, (int, float)):
        assert actual == expected, (actual, expected)
    else:
        assert math.isclose(actual, expected, rel_tol=1e-10, abs_tol=1e-8), (actual, expected)


def nullable_sum(values):
    return sum(values) if values and None not in values else None


def check_csv(data, path):
    expected = {}
    def put(section, key, values):
        for field, v in values.items():
            expected[(section, key, field)] = v
    for name, section, key in [
        ("scenarios", "scenario", "scenario"), ("comparisons", "comparison", "pair"),
        ("ledger", "entry", None), ("requests", "request", "taskId")
    ]:
        for row in data[name]:
            ident = row[key] if key else row["taskId"] + "/" + row["scenario"]
            put(section, ident, row["request"] if section == "request" else row)
    put("experiment", data["variant"], {k:v for k,v in data.items() if k not in ("scenarios","comparisons","ledger","requests")})
    with path.open(encoding="utf-8-sig", newline="") as f:
        for section, key, field, raw in list(csv.reader(f))[1:]:
            v = expected.pop((section,key,field))
            value = (raw if isinstance(v,str) else None if raw=="" else json.loads(raw))
            equal(value,v)
    assert not expected


def verify(name):
    data=read(evidence/(name+".json"))
    check_csv(data,evidence/(name+".csv"))
    ledger=data["ledger"]
    tasks={r["taskId"]:r["request"] for r in data["requests"]}
    by_key={(r["taskId"],r["scenario"]):r for r in ledger}
    assert len(by_key)==len(ledger)==3*len(tasks)
    for r in ledger:
        q=tasks[r["taskId"]]
        if r["kg"] is None:
            assert r["reason"]
            continue
        equal(r["factor"],q["carbonFactor"])
        equal(r["kg"],r["energy"]*q["carbonFactor"])
        equal(r["waitKg"],r["waitS"]*q["idleRate"]/3600*q["carbonFactor"])
        equal(r["distanceKg"],r["km"]*q["baseRate"]/100*q["carbonFactor"])
        equal(r["speedMixKg"]+r["distanceKg"]+r["waitKg"],r["kg"])
    for s in data["scenarios"]:
        rows=[r for r in ledger if r["scenario"]==s["scenario"] and r["completed"]]
        accounted=[r for r in rows if r["kg"] is not None]
        for k,v in dict(demand=len(tasks),completed=len(rows),accounted=len(accounted),
                        completionRate=len(rows)/len(tasks) if tasks else None,
                        coverage=len(accounted)/len(tasks) if tasks else None,
                        coverageOfCompleted=len(accounted)/len(rows) if rows else None).items():
            equal(s[k],v)
        for k in ["km","driveS","waitS"]:
            equal(s[k],nullable_sum([r[k] for r in rows]))
        equal(s["kg"],nullable_sum([r["kg"] for r in accounted]))
        for k,unit in [("fuelL","L"),("electricKwh","kWh")]:
            equal(s[k],nullable_sum([r["energy"] for r in rows if r["unit"]==unit]))
    for p in data["comparisons"]:
        common=[(by_key[task,p["baseline"]],by_key[task,p["candidate"]]) for task in tasks]
        common=[(a,b) for a,b in common if a["completed"] and b["completed"]]
        paired=[(a,b) for a,b in common if a["kg"] is not None and b["kg"] is not None]
        equal(p["common"],len(common)); equal(p["accounted"],len(paired))
        for k,field in [("kmChange","km"),("driveChangeS","driveS"),("waitChangeS","waitS")]:
            equal(p[k],nullable_sum([b[field]-a[field] for a,b in common]))
        base=nullable_sum([a["kg"] for a,b in paired])
        equal(p["baselineKg"],base)
        equal(p["candidateKg"],nullable_sum([b["kg"] for a,b in paired]))
        for k,field in [("reductionKg","kg"),("distanceKg","distanceKg"),("waitKg","waitKg"),("speedMixKg","speedMixKg")]:
            equal(p[k],nullable_sum([a[field]-b[field] for a,b in paired]))
        equal(p["reductionRate"],p["reductionKg"]/base if base else None)
    if name=="four":
        original=read(d4/"ordinary/multi-batch.json")
        equal(data["experiment"],original["fingerprint"])
        for source in original["variants"][0]["rows"]:
            for i,o in enumerate(source["outcomes"]):
                r=by_key[source["id"],f"S{i}"]
                equal(r["routeHash"],o["routeHash"])
                for k in ["kg","driveS","waitS","energy","waitEnergy"]:
                    equal(r[k],o["plan"][k])
                equal(r["km"],o["plan"]["distanceKm"])
    return {"tasks":len(tasks),"ledgerRows":len(ledger),"reductionKg":[p["reductionKg"] for p in data["comparisons"]]}


summary={name:verify(name) for name in ["four","archive","archive-heavy-wait","empty","four-high","four-electric"]}
daily=read(evidence/"daily.json")
assert daily["input"]["date"]=="2026-10-25"
pairs=daily["paired"]["details"]
assert len({r["tripId"] for r in pairs})==len(pairs)
included=[r for r in pairs if not r["exclusion"]]
with (evidence/"daily.csv").open(encoding="utf-8-sig",newline="") as f:
    csv_daily={(key,field):v for key,field,v in list(csv.reader(f))[1:]}
for r in pairs:
    for k in ("baselineKg","policyKg","baselineStatus","policyStatus","exclusion"):
        raw=csv_daily[r["tripId"],k]
        equal(float(raw) if k.endswith("Kg") and raw else None if k.endswith("Kg") else raw,r[k])
reference=read(d4/"reconciliation.json")["traffic"]
summary["daily"]={
    "total":len(pairs),"accounted":len(included),
    "common":sum(r["baselineStatus"]==r["policyStatus"]=="completed" for r in pairs),
    "baseCompleted":sum(r["baselineStatus"]=="completed" for r in pairs),
    "policyCompleted":sum(r["policyStatus"]=="completed" for r in pairs),
    "changeKg":sum(r["policyKg"]-r["baselineKg"] for r in included),
    "roadActivityReductionKg":daily["baseline"]["emissionsKg"]-daily["policy"]["emissionsKg"]}
for key,val in summary["daily"].items():
    equal(val,reference[key])
for i,expected in enumerate(read(d4/"reconciliation.json")["ordinary"]["multi-"]["pairs"]):
    equal(summary["four"]["reductionKg"][i],expected["reductionKg"])
(evidence/"reconciliation.json").write_text(json.dumps(summary,indent=2,ensure_ascii=False),encoding="utf8")
print("Verified raw ledger inputs, every audit CSV cell, three signed comparisons and D4 reference exports.")
