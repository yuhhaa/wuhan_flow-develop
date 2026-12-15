"""Audit serialized witnesses against native SQLite and independent full-road LT-01 intervals."""
import argparse
from collections import defaultdict
from datetime import date
from functools import lru_cache
import math
from adapter.paths import *
from pyproj import Transformer
from shapely.geometry import Point
from policy_inventory import polygon
from exact_geometry import ExactPolygon,rational

MOTOR=set("motorway trunk primary secondary tertiary residential living_street unclassified service track motorway_link trunk_link primary_link secondary_link tertiary_link".split())
POS={"yes","permissive","designated"}
LIMIT={"maxweight","maxheight","maxwidth","maxaxleload","maxlength","maxweightrating","maxgcweight"}
def digest(obj):
    return hashlib.sha256(json.dumps(obj,ensure_ascii=False,sort_keys=True,separators=(",",":")).encode()).hexdigest()

def near(x,y,eps=1e-7):
    if abs(x-y)>eps: raise AssertionError((x,y,eps))

def time_union(spans):
    merged=[]
    for lo,hi in sorted(spans):
        if merged and lo<=merged[-1][1]+2e-6:
            merged[-1]=(merged[-1][0],max(hi,merged[-1][1]))
        else:merged.append((lo,hi))
    return [(a,b) for a,b in merged if b-a>2e-6]

def gate(t):
    keys={"barrier","name","name:en","name:zh","source","ref","foot","bicycle","access","vehicle","motor_vehicle","hgv","goods","locked"}
    scope={"access","vehicle","motor_vehicle","hgv","goods"} & t.keys()
    return (t.get("barrier") in ("gate","lift_gate","entrance") and t.keys()<=keys and
            t.get("locked","no")=="no" and any(t.get(k) in POS for k in ("access","vehicle","motor_vehicle")) and all(t[k] in POS for k in scope))

class Source:
    def __init__(self,label):
        self.label=label
        self.db=ro(DB if label=="new" else ROOT/META["old_db"])
        self.ll=Transformer.from_crs(32650,4326,always_xy=True)
        self.xy=Transformer.from_crs(4326,32650,always_xy=True)
        self.zone=polygon()
        self.exact=ExactPolygon(self.zone)
        conflicts=OUT/"adapter/conflicts.json" if label=="new" else BASE/"phase2-routing-quality/conflicts.json"
        self.spatial=set(map(int,load(conflicts)["segments"]))
        self.turns=defaultdict(list);self.held=set();self.banned=set()
        if label=="new":
            self.nodes={r[0] for r in self.db.execute("select id from node where hold")}
            self.circles={r[0] for r in self.db.execute("select id from node where not hold and json_extract(tags,'$.highway')='turning_circle'")}
            self.banned={tuple(r) for r in self.db.execute("select a.seg*a.sign,b.seg*b.sign from turn_block t join arc a on a.id=t.src join arc b on b.id=t.dst")}
            restrictions=self.db.execute("select * from restriction where scope='city'")
        else:
            nodes=load(OLD/"source-nodes.json")
            self.nodes={n for n in load(OLD/"node-holds.json") if not gate(nodes[str(n)]["tags"])}
            self.circles={int(n) for n,r in nodes.items() if r["tags"].get("highway")=="turning_circle"}-self.nodes
            restrictions=self.db.execute("select * from restriction")
        for r in restrictions:
            members=json.loads(r["members"]);roles={role:ident for _,ident,role in members}
            tags=json.loads(r["tags"]);rule=tags.get("restriction","")
            simple=(len(members)==3 and set(roles)=={"from","to","via"} and set(tags)=={"type","restriction"} and
                    sorted((k,role) for k,_,role in members)==[("n","via"),("w","from"),("w","to")])
            supported=r["status"]=="supported" if label=="new" else (r["supported"] or simple and roles["from"]==roles["to"] and rule in ("only_u_turn","no_u_turn"))
            if supported:
                assert simple
                self.turns[roles["from"],roles["via"]].append((rule,roles["to"]))
            else:self.held.update(w for k,w,_ in members if k=="w")
        self.intervals=defaultdict(list)
        for r in read(OUT/"runs"/(label+"-lt01.csv")):
            self.intervals[int(r["sid"])*int(r["direction"])].append((float(r["enterFraction"]),float(r["leaveFraction"])))
        self.added={int(r["way"]) for r in read(V2/"road-differences.csv") if "added_to_city" in r["changes"]}

    @lru_cache(140000)
    def segment(self,sid):
        state="w.access_state" if self.label=="new" else "w.state"
        s=dict(self.db.execute("select s.*,w.tags,w.mask as source_mask,"+state+" as access_class from seg s join way w on w.id=s.way where s.id=?",(sid,)).fetchone())
        s["tags"]=json.loads(s["tags"]);s["a"]=self.ll.transform(s["ax"],s["ay"]);s["b"]=self.ll.transform(s["bx"],s["by"])
        return s

    def verify(self,q,picks,route,scenario,cap):
        edges=route["edges"]; wait=route["wait"];rule,=q["rules"]
        assert digest(edges)==route["hash"] and edges and isinstance(wait,int)
        assert 0<=wait<=(q["window"] if scenario=="S2" else 0)
        assert rule["mode"]=="occupancy" and not (rule.get("includeSegments") or rule.get("excludeSegments"))
        active=(q["vehicle"] in rule["vehicles"] and q["energy"] not in rule["exempt"])
        day=date.fromisoformat(q["date"]);assert rule["from"]==rule["to"]==q["date"] and day.weekday() in rule["weekdays"]
        def hits(a,b):
            return active and max(a,rule["start"])<min(b,rule["end"]+rule["margin"])
        wait_conflict=bool(wait and self.exact.inside(*rational(tuple(edges[0]["coordinates"][0]))) and hits(q["depart"],q["depart"]+wait))
        meters=drive=kg=unknown=0.;hits_count=int(wait_conflict);events=0; prev=None; added=set();differences=[];occupancies=[]
        for i,e in enumerate(edges):
            sid=e["sid"];s=self.segment(sid);sign=e["direction"]; t=s["tags"]; way=s["way"]
            assert sid not in self.spatial and way not in self.held and (way,s["seq"])==(e["way"],e["seq"])
            assert sign in (1,-1) and s["source_mask"]&(1 if sign==1 else 2)
            direction=t.get("oneway","yes" if t.get("junction")=="roundabout" or t["highway"]=="motorway" else "no")
            assert direction in ({"no","false","0"}|({"yes","true","1"} if sign==1 else {"-1","reverse"}))
            assert t["highway"] in MOTOR and t.get("area")!="yes" and q["massT"] is None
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
            assert (end-start)*sign>=0 and not (min(start,end)==0 and s["u"] in self.nodes or max(start,end)==1 and s["v"] in self.nodes)
            for j,f in enumerate((start,end)):
                near(e["fraction"][j],s["lo"]+f*(s["hi"]-s["lo"]),1e-10)
                for k in (0,1): near(e["coordinates"][j][k],s["a"][k]+f*(s["b"][k]-s["a"][k]),1e-10)
            length=math.hypot(s["bx"]-s["ax"],s["by"]-s["ay"])*abs(end-start)
            if length and way in self.added:added.add(way)
            if not positive:unknown+=length
            speed={"motorway":45,"trunk":45,"primary":35,"secondary":30,"tertiary":25,"service":12}.get(t["highway"].split("_")[0],18)
            dt=length*3.6/speed; delta=length/100000*(63.6 if q["energy"]=="fuel" else 55)*(1+.00065*(speed-35)**2)
            enter=q["depart"]+wait+drive
            near(length,e["meters"]);near(enter,e["enter"]);near(enter+dt,e["leave"]);near(delta,e["kg"])
            a,b=(start,end) if sign==1 else (1-start,1-end)
            spans=[]
            if b>a:
                for x,y in self.intervals.get(sid*sign,[]):
                    lo,hi=max(x,a),min(y,b)
                    if hi<=lo:continue
                    spans.append(((lo-a)/(b-a),(hi-a)/(b-a)))
            times=[(enter+x*dt,enter+y*dt) for x,y in spans]
            zones=e["zones"]
            for z in zones:
                assert z["rule"]==rule["id"] and active==z["active"]
                assert dt>0
                for frac,moment in zip(z["fraction"],(z["enter"],z["leave"])):
                    near(frac,e["fraction"][0]+(moment-enter)/dt*(e["fraction"][1]-e["fraction"][0]),1e-7)
                assert (z["decision"]=="基准冲突")==hits(z["enter"],z["leave"])
            audited=time_union(times);reported=time_union([(z["enter"],z["leave"]) for z in zones])
            if len(audited)!=len(reported) or any(abs(a1-a2)>2e-6 for first,second in zip(audited,reported) for a1,a2 in zip(first,second)):
                differences.append([i,sid,reported,audited])
            for lo,hi in times:occupancies.append([i,sid,sign,lo,hi,int(active),int(hits(lo,hi))])
            events+=len(times)
            hits_count+=sum(hits(lo,hi) for lo,hi in times)
            prev=e;meters+=length;drive+=dt;kg+=delta
        assert drive+wait<=q["deadline"]+1e-7 and meters<=cap+1e-7
        near(meters,route["meters"]);near(drive,route["drive"]);near(kg,route["kg"])
        return dict(edges=len(edges),intervals=events,occupiedDuringBan=hits_count,unknownMeters=unknown,addedWays=json.dumps(sorted(added)),
                    eventDifferences=len(differences),eventDetail=json.dumps(differences),occupancyLedger=json.dumps(occupancies),verified=int(scenario=="S0" or not hits_count))

def main(label,directory=OUT):
    directory=Path(directory).resolve()
    if directory!=OUT and OUT not in directory.parents:raise ValueError("Use an experiment-local result directory")
    source=Source(label); summaries=[]
    mapping={(r["id"],r["side"]):r for r in read(OUT/"endpoint-remapping.csv")}
    inputs={r["id"]:r for r in read(ROOT/META["od"])}
    records=read(directory/"runs"/(label+".csv")); expected={(r["id"],r["mode"],r["scenario"]):r for r in records if int(r["returned"])}
    seen=set();geom=digest(next(f["geometry"] for f in load(ROOT/"web/public/geo/regions.geojson")["features"] if f["properties"]["code"]=="LT-01"))
    for case,mode in sorted({(i,m) for i,m,_ in expected}):
        w=load(directory/"witnesses"/label/(case+"-"+mode+".json.gz")); q=w["request"];r=inputs[case];rule,=q["rules"]
        assert (q["mode"],q["vehicle"],q["energy"],q["date"],q["depart"],q["window"],q["deadline"],q["maxDetour"],q["objective"])==(mode,r["vehicleClass"],r["energy"],r["date"],int(r["departureS"]),60*int(r["windowMin"]),60*int(r["deadlineMin"]),int(r["maxDetourPct"]),"distance")
        assert rule["id"]==r["policy"] and digest(rule["geometry"])==geom and (rule["start"],rule["end"],rule["margin"])==(25200,68400,0)
        assert set(rule["vehicles"])==({"heavy"} if r["policy"]=="daily-heavy" else {"light","medium","heavy"}) and rule["exempt"]==["electric"]
        for name in ("origin","destination"):
            ep=q[name];m=mapping[case,name];assert ep["point"]==[float(r[name+k]) for k in ("Lon","Lat")]
            assert (ep["sid"],ep["direction"])==(int(m[label+"Sid"]),int(m[label+"Sign"]))
            if label=="new":assert m["category"]=="A"
        for scenario,routes in w["scenarios"].items():
            key=case,mode,scenario;row=expected[key];seen.add(key);assert len(routes)==int(row["returned"])
            for rank,route in enumerate(routes,1):
                try: result=source.verify(q,w["snaps"],route,scenario,w["cap"])
                except (AssertionError,ValueError) as exc:
                    import traceback
                    failure=traceback.extract_tb(exc.__traceback__)[-1]
                    result=dict(edges=len(route["edges"]),intervals=None,occupiedDuringBan=None,unknownMeters=None,addedWays=None,eventDifferences=None,eventDetail=None,occupancyLedger=None,verified=0)
                    reason=f"{failure.lineno}: {failure.line} {exc}"
                else:reason="" if result["verified"] else "independent LT-01 occupancy during ban"
                if rank==1 and result["verified"]:
                    assert route["hash"]==row["routeHash"]
                    near(float(row["meters"]),route["meters"]);near(float(row["pendingMeters"]),result["unknownMeters"])
                    if scenario!="S0":assert int(row["counterfactualHits"])==result["occupiedDuringBan"]==0
                summaries.append(dict(network=label,id=case,mode=mode,scenario=scenario,rank=rank,routeHash=route["hash"],auditFailure=reason,**result))
    assert seen==set(expected)
    write(directory/"runs"/(label+"-audit.csv"),summaries)
    print(label,len(summaries),"routes",sum(r["edges"] for r in summaries),"edges",flush=True)

if __name__=="__main__":
    cli=argparse.ArgumentParser()
    cli.add_argument("network",choices=("old","new"))
    cli.add_argument("--results-dir",type=Path,default=OUT)
    args=cli.parse_args();main(args.network,args.results_dir)

