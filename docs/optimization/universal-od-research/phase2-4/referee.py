"""Read v2 source rows outside search state. Recompute the time ledger for every returned route."""
from local import *
from verify_witnesses import Source, digest, near, POS, LIMIT, MOTOR, time_union
from shapely.geometry import Point,shape
from exact_geometry import ExactPolygon
from functools import lru_cache
from datetime import date,timedelta
import math,json
if not __debug__:
    raise RuntimeError("Independent verification requires Python assertions enabled")

@lru_cache(64)
def geometry_info(text):
    g=shape(json.loads(text))
    return g,g.equals_exact(shape(next(f["geometry"] for f in load(ROOT/"web/public/geo/regions.geojson")["features"] if f["properties"]["code"]=="LT-01")),0)

def prepare_rules(q):
    result=[]
    for rule in q["rules"]:
        g,lt=geometry_info(json.dumps(rule["geometry"],separators=(",",":")))
        windows=[]
        for delta in range(-2,3):
            day=date.fromisoformat(q["date"])+timedelta(days=delta)
            if rule["from"]<=day.isoformat()<=rule["to"] and day.weekday() in rule["weekdays"]:
                a=delta*86400+rule["start"]
                b=delta*86400+rule["end"]+rule["margin"]+86400*(rule["end"]<rule["start"])
                windows.append((a,b))
        result.append((rule,g,windows,q["vehicle"] in rule["vehicles"] and q["energy"] not in rule["exempt"],lt))
    return result

@lru_cache(30000)
def custom_spans(geometry,a,b):
    if a==b:return []
    polygons=[geometry] if geometry.geom_type=="Polygon" else geometry.geoms
    return sorted(span for poly in polygons for span in ExactPolygon(poly).spans(a,b))

class Referee(Source):
    def __init__(self):
        super().__init__("new")
        self.research_gates=set()
        old=load(OLD/"source-nodes.json")
        for n,tags in self.db.execute("select id,tags from node where hold"):
            t=json.loads(tags)
            if t.get("barrier") not in ("gate","lift_gate","entrance") or t.get("locked","no")!="no":continue
            if old.get(str(n),{}).get("tags")!=t or t.get("motor_vehicle") not in POS:continue
            if t.get("access","yes") not in POS or t.get("vehicle","yes") not in POS:continue
            if set(t)-set("barrier name name:zh name:en motor_vehicle access vehicle foot bicycle source ref locked".split()):continue
            self.research_gates.add(n)
        self.nodes-=self.research_gates

    def verify(self,q,picks,route,scenario,cap):
        edges=route["edges"]; wait=route["wait"]
        assert digest(edges)==route["hash"] and edges and isinstance(wait,int)
        assert 0<=wait<=(q["window"] if scenario=="S2" else 0)
        rules=prepare_rules(q)
        meters=drive=kg=unknown=0.
        prev=None
        gate_nodes=set()
        intervals=[]
        conflicts=[]
        previous_zones=set()
        pending=0
        layer_changes=[]
        geometry_corrections=0
        for rule,geometry,windows,active,canonical in rules:
            signed=edges[0]["sid"]*edges[0]["direction"]
            if signed in rule.get("excludeSegments",[]):continue
            inside=signed in rule.get("includeSegments",[]) or geometry.contains(Point(edges[0]["coordinates"][0]))
            if wait and inside and rule["mode"]=="occupancy" and active:
                assert not any(max(q["depart"],a)<min(q["depart"]+wait,b) for a,b in windows)
        for i,e in enumerate(edges):
            sid=e["sid"];s=self.segment(sid);sign=e["direction"]; t=s["tags"]; way=s["way"]
            assert sid not in self.spatial and way not in self.held and (way,s["seq"])==(e["way"],e["seq"])
            assert sign in (1,-1) and s["source_mask"]&(1 if sign==1 else 2)
            direction=t.get("oneway","yes" if t.get("junction")=="roundabout" or t["highway"]=="motorway" else "no")
            assert direction in ({"no","false","0"}|({"yes","true","1"} if sign==1 else {"-1","reverse"}))
            assert t["highway"] in MOTOR and t.get("area")!="yes"
            assert not any(k.endswith(":conditional") or k.startswith(("oneway:","vehicle:","motor_vehicle:","hgv:","access:","goods:")) or k.split(":")[0] in LIMIT for k in t)
            assert not (set(t)&{"hazmat","permit","access_control"}) and t.get("access")!="private" and t.get("motor_vehicle") not in ("private","no")
            assert all(t.get(k,"no") in ("no","false","0") for k in ("disused","construction","impassable","locked","seasonal"))
            assert t.get("smoothness")!="impassable" and t.get("maxspeed")!="0"
            base=next((t[k] for k in ("motor_vehicle","vehicle","access") if k in t),None)
            profiles=[t.get(k,base) for k in ("hgv","goods")]
            positive=all(v in POS for v in profiles); untagged=all(v is None for v in profiles)
            assert positive or untagged
            if self.label=="new":
                assert s["access_class"] in ("allowed","unknown")
                positive=positive and s["access_class"]!="unknown"
            assert e["roadAccessEvidence"]==("common_positive" if positive else "truck_positive_missing")
            assert positive or q["mode"]=="simulation"
            u,v=(s["u"],s["v"]) if sign==1 else (s["v"],s["u"])
            assert (u,v)==(e["from"],e["to"])
            if prev:
                assert prev["to"]==u and (prev["sid"]*prev["direction"],sid*sign) not in self.banned
                rev=prev["sid"]==sid and prev["direction"]==-sign
                allowed_reversal=u in self.circles
                for rr,dest in self.turns.get((prev["way"],u),[]):
                    if prev["way"]==dest:
                        assert rev==(rr=="only_u_turn")
                        allowed_reversal |= rr=="only_u_turn"
                    else: assert (dest==way)==rr.startswith("only_")
                assert prev["from"]!=v or rev and allowed_reversal
            start,end=(0.,1.) if sign==1 else (1.,0.)
            for terminal,idx,enabled in (("origin",0,i==0),("destination",1,i==len(edges)-1)):
                if enabled:
                    pick=picks[idx]; ep=q[terminal]; assert (ep["sid"],ep["direction"])==(pick["sid"],pick["direction"])==(sid,sign)
                    x,y=self.xy.transform(*ep["point"]); dx=s["bx"]-s["ax"];dy=s["by"]-s["ay"]
                    f=max(0.,min(1.,((x-s["ax"])*dx+(y-s["ay"])*dy)/(dx*dx+dy*dy)))
                    near(f,pick["fraction"],1e-10)
                    if idx==0:start=f
                    else:end=f
            assert e["highway"]==t["highway"] and e["bridge"]==t.get("bridge","") and e["tunnel"]==t.get("tunnel","")
            structure=[t.get(k,"") for k in ("bridge","tunnel","layer","level")]
            if prev and structure!=prior_structure:layer_changes.append([i,u,prior_structure,structure])
            prior_structure=structure
            for node,used in ((s["u"],min(start,end)==0),(s["v"],max(start,end)==1)):
                if used and node in self.research_gates:
                    assert q["mode"]=="simulation"
                    gate_nodes.add(node)
            assert (end-start)*sign>=0 and not (min(start,end)==0 and s["u"] in self.nodes or max(start,end)==1 and s["v"] in self.nodes)
            for j,f in enumerate((start,end)):
                near(e["fraction"][j],s["lo"]+f*(s["hi"]-s["lo"]),1e-10)
                for k in (0,1): near(e["coordinates"][j][k],s["a"][k]+f*(s["b"][k]-s["a"][k]),1e-10)
            length=math.hypot(s["bx"]-s["ax"],s["by"]-s["ay"])*abs(end-start)
            if not positive:unknown+=length
            speed={"motorway":45,"trunk":45,"primary":35,"secondary":30,"tertiary":25,"service":12}.get(t["highway"].split("_")[0],18)
            dt=length*3.6/speed; delta=length/100000*(63.6 if q["energy"]=="fuel" else 55)*(1+.00065*(speed-35)**2)
            enter=q["depart"]+wait+drive
            near(length,e["meters"]);near(enter,e["enter"]);near(enter+dt,e["leave"]);near(delta,e["kg"])
            if not positive and length:pending+=1
            zones=[];ending=set()
            a,b=(start,end) if sign==1 else (1-start,1-end)
            for rule,g,windows,active,lt in rules:
                signed=sign*sid
                if not length or signed in rule.get("excludeSegments",[]):continue
                if signed in rule.get("includeSegments",[]):spans=[(0.,1.)]
                elif lt:
                    spans=[((max(a,x)-a)/(b-a),(min(b,y)-a)/(b-a)) for x,y in self.intervals.get(signed,[]) if max(a,x)<min(b,y)]
                else:
                    west,south,east,north=g.bounds
                    p1,p2=map(tuple,e["coordinates"])
                    if max(p1[0],p2[0])<west or min(p1[0],p2[0])>east or max(p1[1],p2[1])<south or min(p1[1],p2[1])>north:continue
                    spans=custom_spans(g,p1,p2)
                for x,y in spans:
                    tin,tout=enter+x*dt,enter+y*dt
                    continuation=x==0 and rule["id"] in previous_zones
                    entry=rule["mode"]=="entry"
                    hit=False
                    for low,high in windows:
                        overlap=low<=tin<high and not continuation if entry else max(tin,low)<min(tout,high)
                        if active and overlap:
                            hit=True
                            conflicts.append(dict(sid=sid,rule=rule["id"],enter=max(tin,low),leave=tin if entry else min(tout,high)))
                    if scenario!="S0" and (q["avoid"] or hit):raise ValueError("Independent policy rejection")
                    if y==1:ending.add(rule["id"])
                    fractions=[e["fraction"][0]+f*(e["fraction"][1]-e["fraction"][0]) for f in (x,y)]
                    zones.append(dict(rule=rule["id"],fraction=fractions,enter=tin,leave=tout,active=active,
                        decision="基准冲突" if hit else "不适用或豁免" if not active else "区内延续" if entry and continuation else "放行"))
            reported=time_union([(z["enter"],z["leave"]) for z in e["zones"]])
            actual=time_union([(z["enter"],z["leave"]) for z in zones])
            if len(reported)!=len(actual) or any(abs(x-y)>2e-6 for p,r in zip(reported,actual) for x,y in zip(p,r)):geometry_corrections+=1
            intervals.append(zones)
            previous_zones=ending
            prev=e;meters+=length;drive+=dt;kg+=delta
        assert drive+wait<=q["deadline"]+1e-7 and meters<=cap+1e-7
        near(meters,route["meters"]);near(drive,route["drive"]);near(kg,route["kg"])
        return dict(edges=len(edges),zones=intervals,conflicts=conflicts,gates=sorted(gate_nodes),unknownMeters=unknown,
                    layerTransitions=layer_changes,adjustedEvents=geometry_corrections,pending=pending)

