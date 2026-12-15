"""Summarize recorded Edge observations, retaining draw and source counts separately."""
import json
from collections import Counter
from pathlib import Path

OUT = Path(__file__).resolve().parents[2] / "docs/optimization/p0-continuity/evidence"


def read(name):
    return json.loads((OUT / name).read_text(encoding="utf8"))


result = {}
for label in ["before", "after"]:
    raw = read(label+"-boundary.json")
    pending, ready = (dict(raw[k]["heads"]) for k in ["loading", "published"])
    assert raw["loading"]["time"] == raw["published"]["time"] == 32400
    result[label] = {"before":len(raw["previous"]["heads"]), "loading":len(pending), "ready":len(ready),
                     "missingWhileLoading":len(ready.keys()-pending.keys()), "extraWhileLoading":len(pending.keys()-ready.keys()),
                     "differentAtSameTimestamp":sum(pending[k] != ready[k] for k in pending.keys() & ready.keys())}
day = read("day.json")
result["endurance"] = {"edge":day["browser"], "wallSeconds":day["durationMs"]/1000,
                        "clockAdvanceFrameP95Ms":day["frameP95Ms"], "hours":day["hours"],
                        "sampledFrames":len(day["frames"]), "fixedPositionObservations":len(day["samples"])*len(day["ids"]),
                        "emptySchedules":day["emptySchedules"]}
trace = read("visibility-day.json")
summary = Counter()
for i, vehicle in enumerate(trace["ids"]):
    records = [s["positions"][i] for s in trace["samples"]]
    for sample in records:
        assert sample["id"] == vehicle
        summary["samples"] += 1
        summary["missingSource"] += int(sample["source"] is None)
        if sample["visible"]:
            summary["visible"] += 1
            summary["incorrectPosition"] += int(sample["screenHead"][:2] != sample["source"][:2])
    for prev, curr in zip(records, records[1:]):
        if prev["visible"] != curr["visible"]:
            reason = prev["reason"] if curr["visible"] else curr["reason"]
            summary[("appeared/" if curr["visible"] else "disappeared/")+reason] += 1
result["overviewSamples"] = {"fleet":trace["fleet"],"fixedIds":trace["ids"],"counts":dict(summary)}
street = read("controls.json")["streetFrames"]
result["street"] = {"id":street[0]["id"], "samples":len(street), "hidden":sum(not s["visible"] for s in street),
                    "differentPosition":sum(s["source"] != s["position"] for s in street)}
result["hourSteps"] = {"comparisons":23*2000*3, "maxMetersAt60Hz":max(r["maxMetersPerStep"] for r in read("hour-joins.json"))}
result["segmentJoins"] = read("stage-joins.json")
(OUT / "traffic-metrics.json").write_text(json.dumps(result, indent=2), encoding="utf8")
