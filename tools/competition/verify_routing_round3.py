"""Independent replay of the public synthetic round-3 cohorts. Run from repository root."""
from collections import Counter
from hashlib import sha256
from math import isclose
import json
from audit_routes import ROOT, read, make_arc_reader
from reliability_static import shortest

out = ROOT / "docs/optimization/round3"
reference = ROOT / "docs/optimization/round2"
raw = read(reference/"runs.json")
archive = ROOT/"docs/algorithm-correction/evidence/experiment.json"
assert sha256(archive.read_bytes()).hexdigest() == raw["metadata"]["archiveSha256"]
for name, digest in raw["metadata"]["assets"].items():
    assert sha256((ROOT/"web/public/geo"/name).read_bytes()).hexdigest() == digest
arc, turns = make_arc_reader(read(ROOT/"web/public/geo/citywide-network.json"))
routes = read(reference/"routes.json")
for digest, edges in routes.items():
    assert sha256(json.dumps(edges,separators=(",",":")).encode()).hexdigest() == digest


def near(a,b):
    assert isclose(a,b,abs_tol=1e-6,rel_tol=0), (a,b)


def replay(q,origin,destination,mode,index,p,base_km):
    wait = p["depart"]-q["departure"]
    assert 0 <= wait <= (60*q["window"] if index==2 else 0)
    t, km, usage = p["depart"], 0, wait*q["idleRate"]/3600
    prior = None
    restricted = index and q["energy"]=="fuel" and (q["applicability"]=="all" or q["vehicleClass"]=="heavy")
    # All test policies open their restriction window on the single effective date.
    start, end = q["startHour"]*3600, q["endHour"]*3600
    if end < start:
        end += 86400
    for edge in p["edges"]:
        way,u,v,length,speed,spans = arc(edge)
        if prior is None:
            assert u==origin
        else:
            old,a,b,old_spans=prior
            assert b==u and a!=v
            assert all((target==way)==only for only,target in turns[old,u])
        dt=length*3600/speed
        if restricted:
            for lo,hi in spans:
                left,right=t+lo*dt,t+hi*dt
                if mode=="entry":
                    continuing=lo==0 and prior and any(h==1 for _,h in prior[3])
                    assert continuing or not start<=left<end
                else:
                    assert min(right,end) <= max(left,start)+1e-7
        prior=way,u,v,spans
        km+=length
        t+=dt
        usage+=length*q["baseRate"]/100*(1+q["speedPenalty"]*(speed-35)**2)
    assert prior and prior[2]==destination and t <= q["departure"]+q["deadline"]*60+1e-7
    assert km<=base_km*(1+q["maxDetour"]/100)+1e-7
    for key,value in [("arrive",t),("usage",usage),("km",km),("kg",usage*q["carbonFactor"])]:
        near(p[key],value)


certificates=Counter()
# The JS runner checks the whole output against these exact plans in every trial.
frozen=read(archive)["records"]
assert len(frozen)==len(raw["records"])==192
for row,original in zip(raw["records"],frozen):
    assert all(original[key]==row[key] for key in ("task","input","od"))
    results=row["v3"]["outcomes"]
    for i,res in enumerate(results):
        if p:=res["plan"]:
            replay(row["input"],**row["od"],mode="occupancy",index=i,p={**p,"edges":routes[p["route"]]},base_km=results[0]["plan"]["km"])
            certificates["fixed"]+=1
for i in ("1","2","3","profile"):
    a,b=(read(out/f"{v}-{i}.json")["records"] for v in ("before","after"))
    assert len(a)==len(b)==192
    assert [(r["task"],r["solutionDigest"]) for r in a]==[(r["task"],r["solutionDigest"]) for r in b]

before,after=(read(out/f"{v}-scenarios.json") for v in ("before","after"))
assert before==after
report=[]
for row in after["records"]:
    q,results=row["q"],row["outcomes"]
    base=shortest(row["origin"],row["destination"])
    if base is None:
        assert all(r["status"]=="unreachable_static" for r in results)
    elif results[0]["plan"]:
        near(results[0]["plan"]["km"],base)
    else:
        assert row["id"]=="long-tight-deadline" and base/45*3600>q["deadline"]*60
    for i,r in enumerate(results):
        if p:=r["plan"]:
            replay(q,row["origin"],row["destination"],row["mode"],i,p,base)
            certificates["extended"]+=1
    report.append(dict(id=row["id"],staticKm=base,status=[o["status"] for o in results]))
cases={r["id"]:r["outcomes"] for r in after["records"]}
for case in ["before-start-occupancy","at-start","after-start","last-day-midnight","heavy-diesel"]:
    assert cases[case][1]["plan"] is None and cases[case][2]["plan"] is None
for case in ["before-start-entry","at-release","after-release","light-exempt","heavy-electric"]:
    assert all(o["plan"] for o in cases[case])
assert cases["before-release"][1]["plan"] is None and cases["before-release"][2]["plan"]["depart"]==68400
assert cases["next-day-release"][1]["plan"] is None and cases["next-day-release"][2]["plan"]["depart"]==90000
assert all(e.startswith("osm-28908192:") for e in cases["yangtze-bridge"][0]["plan"]["edges"])
assert cases["wrong-direction-neighbours"][0]["plan"]["km"]>9
assert [e.split(":")[0] for e in cases["only-right-turn"][0]["plan"]["edges"]]==["osm-1127413751","osm-1127413756"]
assert not after["snap"]["choices"]
assert certificates["fixed"]==561
(out/"certificates.json").write_text(json.dumps(dict(certificates=certificates,cases=report),indent=2),encoding="utf8")
print(certificates)
