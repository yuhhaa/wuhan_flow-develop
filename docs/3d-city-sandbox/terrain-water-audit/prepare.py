"""Run from repo root with PYTHONPATH=tmp/citywide-lod1-audit/pylib. No production writes."""
import collections
import csv
import gzip
import hashlib
import json
from pathlib import Path
import osmium
import shapely as sh
from pyproj import Transformer
from shapely.geometry import shape, mapping, box, LineString

D = Path(__file__).resolve().parent
ROOT = D.parents[2]
OUT = ROOT / "tmp/terrain-water-audit"
OUT.mkdir(parents=True, exist_ok=True)
PUB = ROOT / "web/public/geo"
SNAP = ROOT / "tmp/citywide-lod1-audit/ranges/hubei-261201.osm.pbf"
REF = json.loads((D.parent/"citywide-lod1/statistics.json").read_bytes())
factory = osmium.geom.WKBFactory()
metric = Transformer.from_crs(4326, 32650, always_xy=True).transform
ll = Transformer.from_crs(32650, 4326, always_xy=True).transform
def project(g):
    return sh.transform(g, metric, interleaved=False)
def dump(p, data):
    p.write_text(json.dumps(data, ensure_ascii=False, separators=(",",":")), encoding="utf8")
def parts(g, kind):
    if g.is_empty: return []
    if g.geom_type == kind: return [g]
    return [p for c in getattr(g,"geoms",[]) for p in parts(c,kind)]
def areas(*keys):
    return (osmium.FileProcessor(SNAP).with_areas(osmium.filter.KeyFilter(*keys))
            .with_filter(osmium.filter.EntityFilter(osmium.osm.AREA)).with_filter(osmium.filter.KeyFilter(*keys)))
def classify(t):
    if t.get("natural")=="water" or t.get("waterway")=="riverbank" or t.get("landuse") in ("reservoir","basin"): return "water"
    if t.get("natural")=="wood" or t.get("landuse")=="forest": return "wood"
    if t.get("natural") in ("scrub","grassland","heath") or t.get("landuse") in ("grass","meadow","village_green","flowerbed"): return "green"
    return None
def writecsv(name,rows):
    with (D/name).open("w",encoding="utf-8-sig",newline="") as f: csv.writer(f).writerows(rows)
def readgeo(p):
    return json.loads(p.read_bytes())["features"]

def run():
    with SNAP.open("rb") as f: assert hashlib.file_digest(f,"sha256").hexdigest()==REF["source_sha256"]
    ids={v:k for k,v in REF["district_relations"].items()}
    districts={ids[a.orig_id()]:sh.from_wkb(factory.create_multipolygon(a)) for a in areas("boundary")
               if not a.from_way() and a.orig_id() in ids}
    assert len(districts)==13
    city=sh.union_all(list(districts.values()))
    sh.prepare(city)
    dump(OUT/"districts.json",{n:mapping(g) for n,g in districts.items()})
    cells=[(y,x) for y in range(29,32) for x in range(113,116) if city.intersection(box(x,y,x+1,y+1)).area>0]
    dump(OUT/"dem-cells.json",cells)
    print("DEM cells",cells,flush=True)
    objects=[]; rejected=[]; seen=set()
    def keep(uid,version,t,g,category,kind):
        if not city.envelope.intersects(g.envelope): return
        if not g.is_valid:
            rejected.append([uid,category,sh.is_valid_reason(g)]); return
        if not city.intersects(g): return
        clipped=sh.union_all(parts(sh.intersection(g,city),kind))
        if clipped.is_empty: return
        assert (uid,category) not in seen
        seen.add((uid,category))
        tags={k:v for k,v in t.items() if k in ("name","name:zh","natural","landuse","leisure","water","waterway","seasonal","intermittent","layer","tunnel","ele")}
        objects.append((category,clipped,{"uid":uid,"v":version,"class":category,**tags}))
    for a in areas("water","natural","waterway","landuse","leisure"):
        t=dict(a.tags); cats=list(filter(None,[classify(t)]))
        if t.get("leisure") in ("park","garden"): cats.append("park")
        if not cats: continue
        uid=("way/" if a.from_way() else "relation/")+str(a.orig_id())
        try: g=sh.from_wkb(factory.create_multipolygon(a))
        except RuntimeError: continue
        for cat in cats: keep(uid,a.version,t,g,cat,"Polygon")
    for w in (osmium.FileProcessor(SNAP).with_locations().with_filter(osmium.filter.EntityFilter(osmium.osm.WAY))
              .with_filter(osmium.filter.KeyFilter("waterway"))):
        t=dict(w.tags)
        if t.get("waterway") not in ("river","stream","canal","ditch","drain") or t.get("area")=="yes": continue
        try: g=sh.from_wkb(factory.create_linestring(w))
        except RuntimeError: continue
        keep("way/"+str(w.id),w.version,t,g,"channel","LineString")
    with gzip.open(OUT/"osm.geojson.gz","wt",encoding="utf8") as f:
        json.dump({"type":"FeatureCollection","features":[{"type":"Feature","geometry":mapping(g),"properties":p} for _,g,p in objects]},f,ensure_ascii=False,separators=(",",":"))
    writecsv("rejected.csv",[["osm_id","class","reason"],*rejected])
    groups=collections.defaultdict(list)
    for cat,g,p in objects: groups[cat].append(project(g))
    old={}
    for cat,file in [("localWater","water.geojson"),("localGreen","green.geojson"),("localPark","city-sandbox/parks.geojson")]:
        fs=readgeo(PUB/file); gs=[shape(f["geometry"]) for f in fs]
        groups[cat]=[project(sh.union_all(parts(sh.make_valid(g),"Polygon"))) for g in gs]
        old[cat]=dict(features=len(gs),invalid=sum(not g.is_valid for g in gs),bounds=sh.total_bounds(gs).tolist())
    masks={k:sh.union_all(v) for k,v in groups.items()}
    masks["veg"]=masks["wood"].union(masks["green"])
    projected={n:project(g) for n,g in districts.items()}
    def measure(g):
        a=lambda k:masks[k].intersection(g).area/1e6
        return dict(area=g.area/1e6,localWater=a("localWater"),localGreen=a("localGreen"),localPark=a("localPark"),
                    water=a("water"),wood=a("wood"),green=a("green"),veg=a("veg"),park=a("park"),
                    channel_km=masks["channel"].intersection(g).length/1000,
                    water_common=masks["water"].intersection(masks["localWater"]).intersection(g).area/1e6,
                    veg_common=masks["veg"].intersection(masks["localGreen"]).intersection(g).area/1e6)
    stats={n:measure(g) for n,g in projected.items()}
    stats["全市"]=measure(sh.union_all(list(projected.values())))
    writecsv("districts.csv",[["区",*stats["全市"]],*[[n,*[round(x,5) for x in row.values()]] for n,row in stats.items()]])
    named=[]
    for term in ("长江","汉江","东湖","汤逊湖","沙湖","南湖"):
        for c,g,p in objects:
            if c in ("water","channel") and term in (p.get("name"),p.get("name:zh")):
                q=project(g)
                named.append([term,c,p["uid"],p["v"],round(q.area/1e6 if c=="water" else q.length/1000,5),*g.bounds])
    writecsv("named-water.csv",[["exact_name","class","uid","version","area_km2_or_length_km","west","south","east","north"],*named])
    dump(D/"inventory.json",{"pbf_sha256":REF["source_sha256"],"old":old,"osm_records":dict(collections.Counter(c for c,g,p in objects)),
         "invalid_in_bbox":len(rejected),"totals":stats["全市"],"dem_cells":cells})
    print("geometry complete",stats["全市"],flush=True)
if __name__=="__main__": run()
