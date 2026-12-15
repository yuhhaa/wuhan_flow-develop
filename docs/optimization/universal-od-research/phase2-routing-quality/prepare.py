"""Create conflict evidence for strict segments and clipped city coverage cells from dated OSM data."""
import csv
import gzip
import hashlib
import json
import math
from collections import defaultdict
from study import HERE,ROOT,PHASE1,LL,network
import osmium
import shapely
from shapely.geometry import shape,LineString,box,mapping
from shapely.ops import transform

def main():
    with network.connect() as db:
        rows=list(db.execute("select s.*,w.tags from seg s join way w on w.id=s.way where s.status='allowed' order by s.id"))
    lines=[LineString([LL.transform(r["ax"],r["ay"]),LL.transform(r["bx"],r["by"])]) for r in rows]
    tags=[json.loads(r["tags"]) for r in rows];tree=shapely.STRtree(lines);conflicts=defaultdict(list)
    failures=0
    def examine(poly,uid,kind):
        for i in tree.query(poly,predicate="intersects"):
            t=tags[i]
            if t.get("tunnel","no")!="no":continue
            if kind=="water" and (t.get("bridge","no")!="no" or t.get("ford","no")!="no"):continue
            if kind=="building" and (t.get("covered")=="yes" or t.get("highway")=="building_passage"):continue
            if lines[i].relate_pattern(poly,"T********"):
                conflicts[str(rows[i]["id"])].append([kind,uid])
    factory=osmium.geom.WKBFactory()
    class Buildings(osmium.SimpleHandler):
        def area(self,a):
            nonlocal failures
            if a.tags.get("building","no")=="no":return
            try:
                geom=shapely.from_wkb(factory.create_multipolygon(a))
                if not geom.is_valid:geom=shapely.make_valid(geom)
                examine(geom,("way/" if a.from_way() else "relation/")+str(a.orig_id()),"building")
            except (RuntimeError,shapely.errors.GEOSException):failures+=1
    Buildings().apply_file(str(network.SOURCE),locations=True,idx="flex_mem")
    with gzip.open(ROOT/"tmp/terrain-water-audit/osm.geojson.gz","rt",encoding="utf8") as f:
        water=json.load(f)
    for feat in water["features"]:
        if feat["properties"].get("class")=="water":
            poly=shape(feat["geometry"]);examine(shapely.make_valid(poly),feat["properties"]["uid"],"water")
    (HERE/"conflicts.json").write_text(json.dumps(dict(segments=conflicts,areaDecodeErrors=failures,
        dbSha256=hashlib.sha256(network.DB.read_bytes()).hexdigest()),ensure_ascii=False),"utf8")
    districts={d:shape(g) for d,g in json.loads(network.DISTRICTS.read_text("utf8")).items()}
    projected={d:transform(network.XY.transform,g) for d,g in districts.items()}
    metric=defaultdict(lambda:[0.,0.,0.])
    with network.connect() as db:
        for sid,d,x,y,X,Y,s,reason,mask in db.execute("""select s.id,district,ax,ay,bx,by,status,reason,s.mask
            from seg s join way w on w.id=s.way"""):
            dx=X-x;dy=Y-y;cuts=[0.,1.]
            for a,b in ((x,X),(y,Y)):
                for n in range(math.floor(min(a,b)/2000)+1,math.ceil(max(a,b)/2000)):
                    cuts.append((n*2000-a)/(b-a))
            cuts.sort()
            for lo,hi in zip(cuts,cuts[1:]):
                t=(lo+hi)/2;k=(d,math.floor((x+dx*t)/2000),math.floor((y+dy*t)/2000))
                length=math.hypot(dx,dy)*(hi-lo)/1000
                if mask and s in ("allowed","conditional","unknown") and reason!="unsupported_turn_relation":metric[k][0]+=length
                if s=="unknown":metric[k][1]+=length
                if s=="allowed" and str(sid) not in conflicts:metric[k][2]+=length
    features=[]
    with (PHASE1/"district-grid-2km.csv").open(encoding="utf-8-sig") as f:
        for r in csv.DictReader(f):
            d=r["district"];x=int(r["utm50EIndex"])*2000;y=int(r["utm50NIndex"])*2000
            g=projected[d].intersection(box(x,y,x+2000,y+2000))
            if not g.area:continue
            features.append(dict(type="Feature",geometry=mapping(transform(LL.transform,g.simplify(12))),properties={
                "district":d,"raw":float(r["rawKm"]),"mapped":metric[d,x//2000,y//2000][0],
                "unknown":metric[d,x//2000,y//2000][1],"strict":metric[d,x//2000,y//2000][2],"area":float(r["districtKm2"])}))
    def save(name,feats):
        (HERE/name).write_text(json.dumps(dict(type="FeatureCollection",features=feats),ensure_ascii=False,separators=(",",":")),"utf8")
    save("coverage.geojson",features)
    save("districts.geojson",[dict(type="Feature",geometry=mapping(g.simplify(.0003)),properties={"district":d}) for d,g in districts.items()])
if __name__=="__main__":main()
