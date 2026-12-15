"""Verify the three ledgers against the dated snapshot before producing trial inputs."""
import csv
import hashlib
import importlib.util
import json
import re
import sys
from collections import Counter, defaultdict
from pathlib import Path

import osmium
import shapely
from shapely.geometry import box, mapping, LineString

root = Path(__file__).resolve().parents[3]
docs = root / "docs/3d-city-sandbox"
old = docs / "lod1-memory"
out = docs / "lod1-2a"
stage = root / "tmp/lod1-2a-input"
out.mkdir(exist_ok=True)
stage.mkdir(exist_ok=True)
spec = importlib.util.spec_from_file_location("coverage", docs / "citywide-lod1/audit.py")
a = importlib.util.module_from_spec(spec)
spec.loader.exec_module(a)


def rows(path):
    with path.open(encoding="utf-8-sig", newline="") as f:
        return list(csv.DictReader(f))


def write(name, header, data):
    with (out / name).open("w", encoding="utf-8-sig", newline="") as f:
        writer = csv.writer(f)
        writer.writerow(header)
        writer.writerows(data)


def uid(obj):
    return ("way/" if obj.from_way() else "relation/") + str(obj.orig_id())


inventory = a.read(docs / "citywide-lod1/statistics.json")
with a.PBF.open("rb") as f:
    assert hashlib.file_digest(f, "sha256").hexdigest() == inventory["source_sha256"]
names = a.NAMES
boundary_ids = {rid: n for n, rid in inventory["district_relations"].items()}
bounds = {boundary_ids[obj.orig_id()]: a.geom(obj) for obj in a.areas("boundary")
          if not obj.from_way() and obj.orig_id() in boundary_ids}
tree = shapely.STRtree([bounds[n] for n in names])
windows = shapely.union_all([box(*b) for b in a.read(Path(__file__).with_name("windows.json")).values()])
first = {r["uid"] for r in rows(docs / "lod1-release/buildings.csv")} | {"way/128400530", "way/81641900"}
ledger = rows(old / "batch2-ids.csv")
indexed = {r["uid"]: r for r in ledger}
assert len(indexed) == len(ledger) and not first.intersection(indexed)
members = {r.id: [f"way/{m.ref}" for m in r.members if m.type == "w" and m.role in ("outer", "")]
           for r in osmium.FileProcessor(a.PBF, osmium.osm.RELATION).with_filter(osmium.filter.KeyFilter("building"))}
records = {}
invalid = []
for obj in a.areas("building"):
    if obj.tags.get("building") in ("no", "0") or obj.tags.get("building:part") not in (None, "no"):
        continue
    g = a.valid_geom(obj, invalid)
    if g is None:
        continue
    p = g.representative_point()
    hits = tree.query(p, predicate="intersects")
    if len(hits):
        assert len(hits) == 1
        x, y = a.metric(p.x, p.y)
        records[uid(obj)] = (g, names[hits[0]], int(x // 1000), int(y // 1000), obj.version, dict(obj.tags))
for rid, ways in members.items():
    if f"relation/{rid}" in records:
        for way in ways:
            records.pop(way, None)
assert set(records) == first.union(indexed) and len(records) == 57207
grid = Counter((n, e, y) for g, n, e, y, v, tags in records.values())
district_waves = Counter()
height_counts = Counter()
overlap_ids = {r[k] for r in rows(docs / "lod1-release/overlaps.csv") for k in ("first","second")}
audit_rows = []
added = []
geom_ids = {}
crossing = 0
for k, (g, n, e, y, v, tags) in sorted(records.items()):
    alias = geom_ids.setdefault(g.normalize().wkb, k)
    assert (k in first) == windows.intersects(g), k
    cross = sorted(names[i] for i in tree.query(g, predicate="intersects") if g.intersection(bounds[names[i]]).area > 0)
    crossing += len(cross) > 1
    if k in first:
        wave = "R2"
    else:
        r = indexed[k]
        density = grid[n, e, y]
        wave = ("alias" if alias != k else "2A" if n in names[:6] or (n in ("洪山区", "汉南区") and density >= 50)
                else "2B" if density >= 5 else "2C")
        assert (r["波次"], r["区"], int(r["UTM50N_E_km"]), int(r["UTM50N_N_km"]), int(r["version"]),
                r["同形主ID"], r["OSM建筑类型"]) == (wave, n, e, y, v, alias if alias != k else "", tags["building"]), k
        assert int(r["关联重叠台账"]) == int(k in overlap_ids), k
        if wave != "alias":
            match = re.fullmatch(r"(\d+(?:\.\d+)?)\s*(m|metres?|meters?|ft|feet|')?", tags.get("height","").strip(), re.I)
            h = float(match[1]) * (0.3048 if (match[2] or "").lower() in ("ft","feet","'") else 1) if match else 0
            try:
                floors = float(tags.get("building:levels", 0))
            except ValueError:
                floors = 0
            height_counts[n, "登记高度" if 0<h<=500 else "楼层估算" if 0<floors<=60 else "仅示意"] += 1
    district_waves[n, wave] += 1
    audit_rows.append((k, v, alias, n, ";".join(cross), e, y, wave))
    if wave == "2A":
        added.append(k)
assert len(added) == 12332
wave_rows = rows(old / "waves.csv")
waves = {r["区"]: r for r in wave_rows}
districts = rows(old / "districts.csv")
assert set(waves) == set(names) == {r["行政区"] for r in districts} and len(districts) == len(wave_rows) == 13
table = []
for r in districts:
    n = r["行政区"]
    f, aa, bb, cc, al = [district_waves[n, w] for w in ("R2", "2A", "2B", "2C", "alias")]
    assert [aa, bb, cc, al] == [int(waves[n][c]) for c in ("2A", "2B", "2C", "同形别名")]
    canon = aa + bb + cc
    assert [f + canon + al, f, canon + al, al, canon] == [int(r[c]) for c in ("快照主体", "首批", "可新增源ID", "同形别名", "新增规范ID")]
    assert canon == sum(int(r[c]) for c in ("登记高度", "楼层估算", "仅示意"))
    assert all(int(r[c]) == height_counts[n,c] for c in ("登记高度", "楼层估算", "仅示意"))
    table.append([n, f + canon + al, f, canon + al, al, canon, aa, bb, cc])
table.append(["合计", *map(sum, zip(*(r[1:] for r in table)))])
assignments = {r[0]: (r[3],r[7]) for r in audit_rows if r[0] == r[2]}
assert all(assignments[r[2]][0] == r[3] and assignments[r[2]][1] != "alias" for r in audit_rows)
write("id-check.csv", ["source_uid", "version", "canonical_uid", "district", "positive_area_districts", "utm_e_km", "utm_n_km", "assignment", "canonical_assignment"],
      ((*r,assignments[r[2]][1]) for r in audit_rows))
write("district-check.csv", ["行政区", "快照", "首批", "新增源ID", "别名", "新增规范ID", "2A", "2B", "2C"], table)
input_hashes = {file: hashlib.sha256((old / file).read_bytes()).hexdigest()
                for file in ("batch2-ids.csv", "districts.csv", "waves.csv")}
(out / "ledger-verification.json").write_text(json.dumps(dict(snapshot=inventory["source_sha256"],
    ledgers=input_hashes, snapshot_ids=len(records), first_ids=len(first), new_source_ids=len(indexed),
    new_canonical_ids=len(set(indexed) & set(geom_ids.values())), crossing_boundaries=crossing,
    verified_2a=len(added), mismatches=0), indent=2),encoding="utf8")
print("verified", table[-1], "cross-district", crossing, flush=True)

# Screen the incremental footprints using the same published road and snapshot water criteria as R2.
reasons = defaultdict(set)
intersections = []
ids = set(added)
for row in rows(docs / "lod1-release/overlaps.csv"):
    for k in ids.intersection([row["first"], row["second"]]):
        reasons[k].add("overlap")
        intersections.append((k, row["second"] if k == row["first"] else row["first"], "overlap", row["area_m2"], "m2"))
geoms = [a.project(records[k][0]) for k in added]
index = shapely.STRtree(geoms)
envelope = box(*shapely.total_bounds([records[k][0] for k in added]))
for obj in a.areas("natural", "waterway", "landuse", "leisure"):
    t = obj.tags
    wet = t.get("natural") == "water" or t.get("waterway") == "riverbank" or t.get("landuse") == "reservoir"
    if not wet and t.get("leisure") not in ("park", "garden"):
        continue
    g = a.valid_geom(obj, invalid)
    if g is None or not envelope.intersects(g):
        continue
    m = a.project(g)
    for i in index.query(m, predicate="intersects"):
        area = geoms[i].intersection(m).area
        if area > 1:
            intersections.append((added[i], uid(obj), "water" if wet else "park", round(area, 2), "m2"))
            if wet:
                reasons[added[i]].add("water")
for road in a.read(root / "web/public/geo/citywide-network.json")["ways"]:
    t = road["tags"]
    if t.get("bridge", "no") != "no" or t.get("tunnel", "no") != "no" or str(t.get("layer", "0")) != "0":
        continue
    line = a.project(LineString(road["coordinates"]))
    for i in index.query(line, predicate="intersects"):
        length = geoms[i].intersection(line).difference(geoms[i].boundary).length
        if length > 1:
            reasons[added[i]].add("ground_road")
            intersections.append((added[i], road["id"], "ground_road", round(length, 2), "m"))
write("spatial.csv", ["uid", "other", "kind", "intersection", "unit"], intersections)
features = []
for k in added:
    g, n, e, y, v, tags = records[k]
    features.append(dict(id=k, n=n, v=v, tags=tags, owner="tile", review=",".join(sorted(reasons[k])), geometry=mapping(g)))
(stage / "features.json").write_text(json.dumps(features, ensure_ascii=False, separators=(",", ":")), encoding="utf8")
print("prepared", len(features), "OSM subjects", flush=True)
