"""Replay published pair0 edges independently. Writes only first-round evidence."""
import csv
import hashlib
import json

from audit_routes import ROOT, make_arc_reader, read


def main():
    evidence = ROOT / "docs/algorithm-correction/evidence"
    output = ROOT / "docs/optimization"
    output.mkdir(exist_ok=True)
    archive = read(evidence / "experiment.json")
    row = next(r for r in archive["records"] if r["task"] == "0/medium/fuel/67500")
    net = read(ROOT / "web/public/geo/citywide-network.json")
    assert net["version"] == archive["network"] and net["sourceSha256"] == archive["sourceSha256"]
    paths = read(evidence / "routes.json")
    arc, turns = make_arc_reader(net)
    display = {f["properties"]["edge_id"]: f["geometry"]["coordinates"]
               for f in read(ROOT / "web/public/geo/citywide-roads.geojson")["features"]}
    ways = {w["id"]: w for w in net["ways"]}
    q = row["input"]
    start = q["departure"]
    assert (q["date"], start, q["startHour"], q["endHour"]) == ("2026-10-18", 67500, 7, 19)
    opens, releases = 25200, 68400

    def replay(edges, shift):
        now, distance, previous, inside = start + shift, 0, None, False
        rows = []
        for edge in edges:
            way, origin, dest, km, speed, spans = arc(edge)
            assert ways[way]["coordinates"] == display[way]
            if previous:
                last_way, last_origin, last_dest = previous
                assert origin == last_dest and dest != last_origin
                assert all((way == target) == only for only, target in turns[last_way, origin])
            else:
                assert origin == row["od"]["origin"]
            elapsed = km * 3600 / speed
            for lo, hi in spans:
                enter, leave = now + lo * elapsed, now + hi * elapsed
                entry_block = not (lo == 0 and inside) and opens <= enter < releases
                occupation_block = enter < releases and leave > opens
                rows.append((edge, now, now + elapsed, enter, leave, entry_block, occupation_block))
            inside = any(hi == 1 for _, hi in spans)
            now += elapsed
            distance += km
            previous = way, origin, dest
        assert previous[2] == row["od"]["destination"] and now <= start + q["deadline"] * 60
        return distance, rows

    with (output / "pair0-boundary.csv").open("w", newline="", encoding="utf8") as stream:
        writer = csv.writer(stream)
        writer.writerow(["scenario", "depotWaitS", "edge", "roadStartS", "roadEndS",
                         "zoneFromS", "zoneToS", "entryViolation", "occupancyViolation"])
        for name, result in zip(["S1", "S2"], row["event"][1:]):
            edges = paths[result["edgeHash"]]
            assert hashlib.sha256(json.dumps(edges, separators=(",", ":")).encode()).hexdigest() == result["edgeHash"]
            for shift in [0, 64, 65, 66]:
                distance, intervals = replay(edges, shift)
                assert abs(distance - result["km"]) < 1e-6
                print(name, shift, len(intervals), intervals[0] if intervals else None)
                for span in intervals:
                    writer.writerow([name, shift, *span])
                assert any(x[-2] for x in intervals) == (name == "S2" and shift < 65)
                assert any(x[-1] for x in intervals) == (name == "S2" and shift < 65)
    current = read(output / "pair0-current.json")
    assert current["sourceSha256"] == archive["sourceSha256"]
    assert current["request"] == {**q, "searchVersion": "event-label-v3"}
    for i, result in enumerate(current["outcomes"]):
        distance, spans = replay(result["edgeIds"], result["depart"] - start)
        assert abs(distance - result["km"]) < 1e-6
        assert distance <= row["event"][0]["km"] * (1 + q["maxDetour"] / 100)
        if i:
            assert not any(x[-1] for x in spans)
        if i == 1:
            assert result["depart"] == start and distance < row["event"][1]["km"]
            print("Independent shorter S1 witness (km):", distance)


if __name__ == "__main__":
    main()
