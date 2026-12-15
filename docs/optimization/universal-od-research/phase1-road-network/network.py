"""Offline research access contract. Geometry uses UTM 50N metres; OSM IDs define topology."""
import json
import math
import sqlite3
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[3]
sys.path.insert(0, str(ROOT / "tmp/citywide-lod1-audit/pylib"))
from pyproj import Transformer

VERSION = "wuhan-highway-20261201-phase1-v1"
DB = HERE / (VERSION + ".sqlite")
SOURCE = ROOT / "tmp/citywide-lod1-audit/ranges/hubei-261201.osm.pbf"
DISTRICTS = ROOT / "tmp/terrain-water-audit/districts.json"
XY = Transformer.from_crs(4326, 32650, always_xy=True)
CAR = set("motorway trunk primary secondary tertiary residential living_street unclassified service track road motorway_link trunk_link primary_link secondary_link tertiary_link".split())
ACCESS = ("access", "vehicle", "motor_vehicle", "hgv")
LIMIT = ("maxweight", "maxheight", "maxwidth", "maxaxleload", "maxlength", "maxweightrating", "maxgcweight")
def direction(tags):
    value = tags.get("oneway", "yes" if tags.get("junction")=="roundabout" or tags.get("highway")=="motorway" else "no")
    return {"yes":1,"true":1,"1":1,"-1":2,"reverse":2,"no":3,"false":3,"0":3}.get(value,0)

def access(tags, held):
    """Conservative common profile for light, medium and heavy box trucks, without mass/permit inputs."""
    if tags["highway"] not in CAR or tags.get("area")=="yes":
        return "excluded","outside_motor_line_profile"
    if tags.get("highway")=="road":
        return "missing","road_class_unspecified"
    if held:
        return "conditional","unsupported_turn_relation"
    if not direction(tags):
        return "missing","unresolved_oneway"
    if any(k.endswith(":conditional") or k.startswith(("oneway:","vehicle:","motor_vehicle:","hgv:","access:")) or k.split(":")[0] in LIMIT for k in tags):
        return "conditional","vehicle_direction_time_or_dimension_clause"
    positive={"yes","designated","permissive"}
    negative={"no","private","agricultural","forestry"}
    # OSM mode-specific access overrides the less specific motor/vehicle/access defaults.
    base=next((tags[k] for k in ("motor_vehicle","vehicle","access") if k in tags),None)
    profiles=[tags.get(k,base) for k in ("hgv","goods")]
    if all(v in negative for v in profiles):
        return "denied","explicit_restriction"
    if any(k in tags for k in ("hazmat","permit","access_control")) or any(tags.get(k,"no")!="no" for k in ("seasonal","disused","construction")):
        return "conditional","additional_vehicle_or_access_tag"
    if all(v in positive for v in profiles):
        return "allowed","explicit_general_motor_access"
    if all(v is None for v in profiles):
        return "unknown","no_explicit_motor_permission"
    return "conditional","vehicle_specific_or_qualified_access"

def connect(path=DB):
    db = sqlite3.connect(path.resolve().as_uri()+"?mode=ro",uri=True)
    db.row_factory=sqlite3.Row
    return db

def choices(db, lon, lat, radius=75):
    if not (math.isfinite(lon) and math.isfinite(lat) and -180<=lon<=180 and -90<=lat<=90 and math.isfinite(radius) and radius>0):
        raise ValueError("invalid coordinate or radius")
    x,y=XY.transform(lon,lat)
    result=[]
    for r in db.execute("""select s.*,w.name,w.highway,w.layer,w.bridge,w.tunnel,json_extract(w.tags,'$.level') level
           from box b join seg s on s.id=b.id join way w on w.id=s.way
           where b.xmin<=? and b.xmax>=? and b.ymin<=? and b.ymax>=?""",(x+radius,x-radius,y+radius,y-radius)):
        dx,dy=r["bx"]-r["ax"],r["by"]-r["ay"]
        t=max(0,min(1,((x-r["ax"])*dx+(y-r["ay"])*dy)/(dx*dx+dy*dy)))
        distance=math.hypot(x-r["ax"]-t*dx,y-r["ay"]-t*dy)
        if distance>radius: continue
        for sign,bit in ((1,1),(-1,2)):
            if not r["mask"]&bit: continue
            result.append(dict(sid=r["id"],way=r["way"],seq=r["seq"],direction=sign,fraction=t,
              originalFraction=r["lo"]+t*(r["hi"]-r["lo"]),meters=distance,
              u=r["u"],v=r["v"],status=r["status"],district=r["district"],highway=r["highway"],
              layer=r["layer"],level=r["level"],bridge=r["bridge"],tunnel=r["tunnel"],name=r["name"],
              bearingDeg=(math.degrees(math.atan2(dx*sign,dy*sign))+360)%360))
    return sorted(result,key=lambda c:(c["meters"],c["sid"],-c["direction"]))

def nearby_raw(db,lon,lat,radius):
    x,y=XY.transform(lon,lat)
    for a,b,c,d in db.execute("""select ax,ay,bx,by from box join seg using(id)
        where xmin<=? and xmax>=? and ymin<=? and ymax>=?""",(x+radius,x-radius,y+radius,y-radius)):
        dx,dy=c-a,d-b
        t=max(0,min(1,((x-a)*dx+(y-b)*dy)/(dx*dx+dy*dy)))
        if math.hypot(x-a-t*dx,y-b-t*dy)<=radius:return True
    return False

def diagnosis(db,lon,lat,candidates):
    if not candidates:
        if nearby_raw(db,lon,lat,75): return "direction_or_road_data_missing"
        return "outside_75m" if nearby_raw(db,lon,lat,1000) else "no_record_within_1km"
    permitted=[c for c in candidates if c["status"]=="allowed"]
    if not permitted:
        states={c["status"] for c in candidates}
        if states<={"excluded","denied"}:return "vehicle_not_admitted"
        return "permission_unverified"
    if len({(c["layer"],c["bridge"],c["tunnel"]) for c in permitted})>1:return "level_confirmation_required"
    return "candidate_ambiguous" if len(permitted)>1 else "confirmation_required"

def split_overlay(db, picks):
    """Split confirmed oriented positions once per physical segment. Terminals enforce the chosen direction."""
    by_seg={}
    for label,c in picks.items():
        r=db.execute("select * from seg where id=?",(c["sid"],)).fetchone()
        t=c["fraction"]
        if r is None or r["status"]!="allowed" or c["direction"] not in (1,-1) or not r["mask"]&(1 if c["direction"]==1 else 2) or not 0<=t<=1:
            raise ValueError("unverified road, direction or fraction")
        by_seg.setdefault(c["sid"],[]).append((label,t,c["direction"]))
    arcs=[]; terminals={}
    for sid,group in by_seg.items():
        s=db.execute("select * from seg where id=?",(sid,)).fetchone()
        stops={0:str(s["u"]),1:str(s["v"])}
        for label,t,sign in group:
            node=stops.setdefault(t,f"split/{sid}/{t.hex()}" if isinstance(t,float) else f"split/{sid}/{t}")
            terminals[label]={"node":node,"sid":sid,"direction":sign,"fraction":t}
        fractions=sorted(stops)
        for lo,hi in zip(fractions,fractions[1:]):
            for sign,bit in ((1,1),(-1,2)):
                if s["mask"]&bit:
                    a,b=(lo,hi) if sign==1 else (hi,lo)
                    arcs.append(dict(sid=sid,way=s["way"],direction=sign,u=stops[a],v=stops[b],lo=a,hi=b))
    return {"replacedSegments":list(by_seg),"terminals":terminals,"arcs":arcs}
