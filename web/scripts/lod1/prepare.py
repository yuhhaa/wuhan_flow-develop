"""Build the review ledger and two geometry LODs offline. Run from project root."""
import csv
import hashlib
import importlib.util
import json
import sys
from collections import Counter, defaultdict
from pathlib import Path

import numpy as np
import osmium
import shapely
from pyproj import Transformer
from shapely.geometry import LineString, box, mapping, shape

root = Path(__file__).resolve().parents[3]
audit_dir = root / "docs/3d-city-sandbox/citywide-lod1"
spec = importlib.util.spec_from_file_location("coverage", audit_dir/"audit.py")
audit = importlib.util.module_from_spec(spec)
spec.loader.exec_module(audit)
inventory = audit.read(audit_dir/"statistics.json")
pbf = Path(sys.argv[1])
assert hashlib.sha256(pbf.read_bytes()).hexdigest() == inventory["source_sha256"]
stage = root/"tmp/lod1-first"
docs = root/"docs/3d-city-sandbox/lod1-release"
stage.mkdir(exist_ok=True,parents=True)
docs.mkdir(exist_ok=True,parents=True)
windows = audit.read(Path(__file__).with_name("windows.json"))
scope = shapely.union_all([box(*v) for v in windows.values()])
districts = {}
for a in audit.areas("boundary"):
    for name, rid in inventory["district_relations"].items():
        if not a.from_way() and a.orig_id()==rid:
            districts[name] = audit.geom(a)
names = list(districts)
district_index = shapely.STRtree(list(districts.values()))
def district(g):
    hits = district_index.query(g.representative_point(),predicate="intersects")
    assert len(hits)<=1
    return names[hits[0]] if len(hits) else None

def key(area):
    return ("way/" if area.from_way() else "relation/")+str(area.orig_id())

def parents(source):
    return {r.id:["way/"+str(m.ref) for m in r.members if m.type=="w" and m.role in ("outer","")]
            for r in osmium.FileProcessor(source,osmium.osm.RELATION).with_filter(osmium.filter.KeyFilter("building"))}

def csv_out(name, header, data):
    with (docs/name).open("w",encoding="utf-8-sig",newline="") as f:
        w=csv.writer(f); w.writerow(header); w.writerows(data)

def save(path,data):
    path.write_text(json.dumps(data,ensure_ascii=False,separators=(",",":")),encoding="utf8")

def whole(a):
    return a.tags.get("building") not in (None,"no","0") and a.tags.get("building:part") in (None,"no")

members=parents(pbf)
records={}
parts={}
invalid=[]
for a in audit.areas("building","building:part"):
    if not whole(a) and a.tags.get("building:part") in (None,"no","0"):
        continue
    g=audit.valid_geom(a,invalid)
    if g is None: continue
    n=district(g)
    if not n: continue
    if not whole(a):
        if scope.intersects(g): parts[key(a)]=(g,a.version,dict(a.tags))
        continue
    records[key(a)]=(g,n,a.version,dict(a.tags))
for rid,ways in members.items():
    if "relation/"+str(rid) in records:
        for way in ways: records.pop(way,None)
assert len(records)==57207
archive={}; outer={}
for path in sorted((root/"tools/geo-source").rglob("*.osm")):
    outer.update(parents(path))
    for a in audit.areas("building",source=path):
        if not whole(a): continue
        k=key(a)
        if k in archive and archive[k][0]>=a.version: continue
        g=audit.valid_geom(a,invalid)
        if g is not None: archive[k]=(a.version,district(g))
for rid,ways in outer.items():
    if "relation/"+str(rid) in archive:
        for way in ways: archive.pop(way,None)
versions=[]
for k,(version,n) in sorted(archive.items()):
    if not n: continue
    other=records[k][2] if k in records else None
    status="archive_only" if other is None else "same" if other==version else "archive_newer" if version>other else "snapshot_newer"
    versions.append([k,n,version,other,status])
assert len(versions)==31876
csv_out("versions.csv",["osm_id","district","archive_version","snapshot_version","decision"],versions)

geo=root/"web/public/geo"
local={f["properties"]["osm_type"]+"/"+str(f["properties"]["osm_id"]):f["properties"]
       for f in audit.read(geo/"city-sandbox/blocks.geojson")["features"]}
landmarks={"way/128400530","way/81641900"}
selected={k for k,(g,*_) in records.items() if scope.intersects(g)}
reason=defaultdict(set)
duplicates={}
seen={}
for k in sorted(records,key=lambda x:(x not in local,x not in landmarks,x)):
    sig=records[k][0].normalize().wkb
    if sig in seen: duplicates[k]=seen[sig]
    else: seen[sig]=k

pairs=[]
with (audit_dir/"review-candidates.csv").open(encoding="utf-8-sig") as f:
    for row in csv.reader(f):
        if row[0]!="湖北快照": continue
        _,_,a,b,m2,_=row
        ga,gb=records[a][0],records[b][0]
        assert ga.intersects(gb)
        if ga.equals(gb):
            action="canonical identical footprint"
        else:
            action="unverified vertical relationship: outline only"
            for k in (a,b):
                reason[k].add("overlap")
        relation = "equal" if ga.equals(gb) else "first_contains_second" if ga.covers(gb) else "second_contains_first" if gb.covers(ga) else "partial"
        facts = []
        for k,g in ((a,ga),(b,gb)):
            _,_,version,tags=records[k]
            facts.extend([version,round(float(m2)/audit.project(g).area,4),
                          json.dumps({s:tags[s] for s in ("building","layer","height","min_height","building:levels","building:min_level") if s in tags},ensure_ascii=False)])
        pairs.append([a,b,m2,a in selected,b in selected,action,relation,*facts])
assert len(pairs)==522
csv_out("overlaps.csv",["first","second","area_m2","first_in_scope","second_in_scope","decision","intersection_type",
                        "first_version","first_fraction","first_tags","second_version","second_fraction","second_tags"],pairs)
ids=sorted(selected); geoms=[records[k][0] for k in ids]; tree=shapely.STRtree(geoms)
part_rows=[]
for k,(g,version,tags) in sorted(parts.items()):
    owners=[ids[i] for i in tree.query(g,predicate="covered_by")]
    part_rows.append([k,";".join(sorted(owners)),"parent shell only" if len(owners)==1 else "unresolved part withheld",
                      version,tags.get("building:part"),tags.get("height"),tags.get("min_height")])
csv_out("parts.csv",["part","covering_shells","decision","version","building_part","raw_height","raw_min_height"],part_rows)

# Screen against mapped water and the published transport network. A park may
# contain a valid service building; record the overlap without removing it.
spatial=[]
metric_geoms=[audit.project(g) for g in geoms]
metric_tree=shapely.STRtree(metric_geoms)
for a in audit.areas("natural","waterway","leisure","landuse"):
    t=a.tags
    wet=t.get("natural")=="water" or t.get("waterway")=="riverbank" or t.get("landuse")=="reservoir"
    park=t.get("leisure") in ("park","garden")
    if not (wet or park): continue
    g=audit.valid_geom(a,invalid)
    if g is None or not scope.intersects(g): continue
    m=audit.project(g)
    for i in metric_tree.query(m,predicate="intersects"):
        amount=metric_geoms[i].intersection(m).area
        if amount<=1: continue
        spatial.append([ids[i],key(a),"water" if wet else "park",round(amount,2),"m2"])
        if wet: reason[ids[i]].add("water")
for road in audit.read(geo/"citywide-network.json")["ways"]:
    line=LineString(road["coordinates"])
    if not scope.intersects(line): continue
    t=road["tags"]
    if t.get("bridge","no")!="no" or t.get("tunnel","no")!="no" or str(t.get("layer","0"))!="0": continue
    m=audit.project(line)
    for i in metric_tree.query(m,predicate="intersects"):
        length=metric_geoms[i].intersection(m).difference(metric_geoms[i].boundary).length
        if length>1:
            reason[ids[i]].add("ground_road")
            spatial.append([ids[i],road["id"],"ground_road",round(length,2),"m"])
csv_out("spatial.csv",["building","other","check","intersection","units"],spatial)
counts={n:Counter() for n in audit.NAMES}
for _,n,_,_ in records.values(): counts[n]["snapshot"]+=1
back=Transformer.from_crs(32650,4326,always_xy=True).transform
data=[]
kept_original_for_far=0
for k,metric in zip(ids,metric_geoms):
    g,n,v,t=records[k]
    c=counts[n];c["selected"]+=1
    if k in duplicates or k in landmarks:
        c["duplicate" if k in duplicates else "landmark"]+=1
        continue
    owner="legacy" if k in local else "tile"
    review=sorted(reason[k])
    if k in local and local[k].get("spatial_review"): review.append("legacy_review")
    c[owner]+=1
    if review: c["review"]+=1
    tags={s:t[s] for s in ("height","building:levels","min_height","building:min_level","layer","building","roof:shape","amenity","shop","office","industrial") if s in t}
    reduced=metric.simplify(2.0,preserve_topology=True)
    # GEOS preserves each feature's topology, but can cut across a shared
    # concavity or courtyard. Never expand the original footprint into a neighbour.
    if reduced.difference(metric).area > 1e-6:
        simple=g
        kept_original_for_far+=1
    else:
        simple=shapely.transform(reduced,back,interleaved=False)
    data.append({"id":k,"n":n,"v":v,"tags":tags,"owner":owner,"review":",".join(review),
                 "geometry":mapping(g),"far":mapping(simple)})
save(stage/"features.json",data)
save(stage/"windows.json",windows)
save(docs/"processing.json",{"source":pbf.name,"sha256":inventory["source_sha256"],"timestamp":inventory["source_timestamp"],
     "scope":windows,"districts":counts,"archive_versions":dict(Counter(r[-1] for r in versions)),
     "parts":len(parts),"duplicates":duplicates,"invalid_emitted_areas":invalid,"overlap_pairs":len(pairs),
     "far_original_retained_to_prevent_expansion":kept_original_for_far,
     "nonempty_windows":{n:sum(box(*b).intersects(g) for g in geoms) for n,b in windows.items()}})
print(len(ids),"selected;",len(data),"tile objects;",len(parts),"parts;",len(spatial),"spatial flags")
