"""Independently replay the two actual Edge exports and the frozen route witnesses."""
import csv
import hashlib
import json
from collections import Counter
from audit_routes import ROOT, make_arc_reader, read


def main():
    out = ROOT / "docs/optimization/p0-continuity/evidence"
    net = read(ROOT / "web/public/geo/citywide-network.json")
    ways = {w["id"]: w for w in net["ways"]}
    arc, turns = make_arc_reader(net)
    summary = {}
    for phase in ["before", "after"]:
        export = read(out / f"{phase}-route.json")
        q = export["request"]
        assert (q["departure"], q["energy"], q["startHour"], q["endHour"]) == (67500, "fuel", 7, 19)
        rows = []
        for i, outcome in enumerate(export["outcomes"]):
            p = outcome["plan"]
            t = p["depart"]
            prior = None
            entries = []
            violations = 0
            for j, edge in enumerate(p["edgeIds"]):
                way, src, dst, km, speed, spans = arc(edge)
                if prior:
                    w, u, v = prior
                    assert src == v and dst != u
                    assert all((way == target) == only for only, target in turns[w, src])
                else:
                    assert src == export["endpoints"]["origin"]
                _, k, direction = edge.split(":")
                points = ways[way]["coordinates"][int(k):int(k)+2]
                assert (points if direction == "f" else points[::-1]) == p["path"][j:j+2]
                dt = km * 3600 / speed
                assert abs(p["timestamps"][j] - t) < 1e-6
                proof = outcome.get("certificate")
                if proof:
                    row = proof["edges"][j]
                    assert (row["id"], row["road"]) == (edge, way)
                    assert abs(t - row["enter"]) < 1e-6 and abs(t+dt - row["leave"]) < 1e-6
                    if i:
                        assert len(spans) == len(row["zones"])
                        for (a, b), zone in zip(spans, row["zones"]):
                            assert abs(zone["enter"] - (t+a*dt)) < 1e-6
                            assert abs(zone["leave"] - (t+b*dt)) < 1e-6
                for lo, hi in spans or [(None, None)]:
                    start, end = (None, None) if lo is None else (t+dt*lo, t+dt*hi)
                    overlap = start is not None and start < 68400 and end > 25200
                    if start is not None:
                        entries.append(start)
                        violations += int(overlap)
                    rows.append([outcome["name"], j, edge, way, t, t+dt, lo, hi, start, end, 25200, 68400, i != 0, overlap])
                prior = way, src, dst
                t += dt
            assert prior[2] == export["endpoints"]["destination"] and abs(t-p["arrive"]) < 1e-6
            assert i == 0 or not violations
            summary[phase+outcome["name"]] = dict(edges=len(p["edgeIds"]), spans=len(entries), first=min(entries, default=None), wait=p["waitS"], overlaps=violations,
                                                   edgeHash=hashlib.sha256(json.dumps(p["edgeIds"], separators=(",", ":")).encode()).hexdigest())
        with (out / f"{phase}-edges.csv").open("w", newline="", encoding="utf-8-sig") as f:
            w = csv.writer(f)
            w.writerow("scenario ordinal edge way edgeEnter edgeExit fractionFrom fractionTo zoneEnter zoneExit banStart banEnd policyEnforced overlapsClosure".split())
            w.writerows(rows)
    for i in range(3):
        assert summary[f"beforeS{i}"] == summary[f"afterS{i}"]
    base = ROOT / "docs/algorithm-correction/evidence"
    archive = read(base / "experiment.json")
    paths = read(base / "routes.json")
    counts = Counter()
    for task in archive["records"]:
        q = task["input"]
        for i, plan in enumerate(task["baseline"]):
            if plan is None:
                counts[f"S{i}/no_plan"] += 1
                continue
            t = plan["depart"]
            for edge in paths[plan["edgeHash"]]:
                _, _, _, km, speed, spans = arc(edge)
                dt = km * 3600 / speed
                if i and q["energy"] == "fuel":
                    assert all(t+hi*dt <= q["startHour"]*3600 or t+lo*dt >= q["endHour"]*3600 for lo, hi in spans)
                t += dt
            assert abs(t-plan["arrive"]) < 1e-6
            counts[f"S{i}/verified"] += 1
    summary["frozen"] = {"tasks":len(archive["records"]), "counts":counts}
    (out / "independent-routing.json").write_text(json.dumps(summary, indent=2), encoding="utf8")


if __name__ == "__main__":
    main()
