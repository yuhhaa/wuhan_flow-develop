"""Freeze road choices before searching, then replay every original input through Worker.run."""
import csv
import gzip
import json
import re
from pathlib import Path
from study import HERE
from shapely.geometry import Point,shape
from preview import config,sample_request
import shutil
from contracts import A,request,inputs
from service import Worker,digest
from access import options

EVIDENCE=HERE/"evidence"
PRIORITY={95,96,1103,1104,1127,1128,1129,1130,1151,1152,1153,1154,1155,1156}
def save_csv(name,rows):
    with (EVIDENCE/name).open("w",encoding="utf-8-sig",newline="") as f:
        w=csv.DictWriter(f,fieldnames=rows[0]);w.writeheader();w.writerows(rows)
def build_requests(w):
    template=sample_request();geom=config()["zones"]["LT-01 工程参考面"]
    poly=shape(geom)
    rows=list(csv.DictReader((HERE.parent/"od-inputs.csv").open(encoding="utf-8-sig")))
    assert len(rows)==len({r["id"] for r in rows})==1188
    seal=[];requests=[];cache={}
    for r in rows:
        q=dict(template,mode="simulation",date=r["date"],depart=int(r["departureS"]),vehicle=r["vehicleClass"],energy=r["energy"],
               window=int(r["windowMin"])*60,deadline=int(r["deadlineMin"])*60,maxDetour=int(r["maxDetourPct"]))
        q["rules"]=[dict(template["rules"][0],id=r["policy"],geometry=geom,**{"from":r["date"],"to":r["date"]},
                         vehicles=["heavy"] if r["policy"]=="daily-heavy" else ["light","medium","heavy"])]
        for side in ("origin","destination"):
            point=tuple(float(r[side+k]) for k in ("Lon","Lat"))
            if point not in cache:cache[point]=options(w.db,point,"simulation",q["vehicle"])["options"]
            cs=cache[point];ref=re.fullmatch(r"osm-(\d+):(\d+):[fr]",r[side+"Ref"])
            matched=[c for c in cs if ref and c["way"]==int(ref[1])]
            # Choose the nearest source-matched road, then stable sid and forward direction.
            # No search or route feasibility information is available at this stage.
            pool=matched or [c for c in cs if c["highway"] in {"motorway","trunk","primary","secondary","tertiary","unclassified","residential","living_street","service","track","road"} or c["highway"].endswith("_link")]
            c=next(iter(pool),None)
            ep={"point":list(point)};gate=""
            if c and not (poly.contains(Point(point))!=poly.contains(Point(c["snapped"])) and poly.boundary.distance(Point(point))>1e-7):
                ep.update(sid=c["sid"],direction=c["direction"])
            elif c:gate="zone_side_ambiguous"
            q[side]=ep
            seal.append(dict(id=r["id"],side=side,lon=point[0],lat=point[1],source=r[side+"Ref"],sid=ep.get("sid"),sign=ep.get("direction"),
                fraction=c["fraction"] if c else None,distance=c["meters"] if c else None,sourceWayMatch=bool(matched),
                candidates=len(pool),ambiguous=len(pool)>1,confirmation="fixed_replay_rule" if "sid" in ep else "unconfirmed",
                evidence=c["roadAccessEvidence"] if c else None,gate=gate,commonOptions=sum(v["commonStrict"] for v in cs)))
        requests.append((r,q))
    save_csv("sealed-snaps.csv",seal)
    return sorted(requests,key=lambda t:(int(t[0]["id"][2:]) not in PRIORITY,t[0]["id"]))
def main():
    EVIDENCE.mkdir(exist_ok=True);w=Worker();priority=[667,668,1063,1064,1155,1156,65,66,1175,1176,376,1167,1168,1154]
    order=list(dict.fromkeys(["OD%04d"%i for i in priority]+list(inputs())))
    shutil.copyfile(A/"evidence/sealed-snaps.csv",EVIDENCE/"sealed-snaps.csv")
    requests=[(inputs()[case],request(case)) for case in order]
    rows=[];witness_dir=EVIDENCE/"witnesses";witness_dir.mkdir(exist_ok=True)
    for i,(raw,query) in enumerate(requests):
        for mode in ("strict","simulation"):
            reply=w.run(dict(query,mode=mode));status=reply["status"];sc=reply["scenarios"]
            witness=witness_dir/(raw["id"]+"-"+mode+".json.gz")
            if not sc and witness.exists():witness.unlink()
            if sc:
                with gzip.open(witness,"wt",encoding="utf8",compresslevel=1) as f:
                    json.dump(reply,f,ensure_ascii=False,separators=(",",":"))
            ref=sc.get("S0",{}).get("routes",[])
            for s in ("S0","S1","S2"):
                report=sc.get(s,{});routes=report.get("routes",[]);r=routes[0] if routes else {}
                active=query["vehicle"] in query["rules"][0]["vehicles"] and query["energy"]=="fuel"
                zones=[z for e in r.get("edges",[]) for z in e["zones"] if z["active"]]
                comparable=[v["meters"] for v in routes if any(x.startswith("exterior_") for x in v["sources"])]
                rows.append(dict(**raw,mode=mode,scenario=s,status=report.get("status",status),originGate=reply["endpointStatus"][0],
                    destinationGate=reply["endpointStatus"][1],searchStarted=int(reply.get("searchStarted",False)),
                    requestHash=reply["requestSha256"],applicable=int(active),baselineHit=int(bool(ref[0]["policyConflicts"])) if ref else None,
                    verifiedRoutes=len(routes),verifiedEdges=sum(len(v["edges"]) for v in routes),meters=r.get("meters"),wait=r.get("wait"),
                    inZone=int(bool(zones)) if routes else None,firstEntry=zones[0]["enter"] if zones else None,
                    afterRelease=int(any(z["enter"]>=query["rules"][0]["end"] for z in zones)) if routes else None,
                    violationCount=sum(len(v["policyConflicts"]) for v in routes),deltaMeters=r.get("deltaMeters"),detourPct=r.get("detourPct"),
                    exteriorImprovement=report.get("comparison",{}).get("exteriorImprovement"),
                    alternativeDistanceSaving=(max(v["meters"] for v in routes)-r["meters"]) if routes else None,
                    candidateAboveExterior=report.get("comparison",{}).get("recommendedExcess"),
                    exteriorMeters=min(comparable) if comparable else None,sources="|".join(r.get("sources",[])),
                    lower=report.get("quality",{}).get("lower"),upper=report.get("quality",{}).get("upper"),
                    proved=report.get("quality",{}).get("provedInScope"),termination=report.get("searchTermination"),objective=report.get("objectiveUsed"),
                    workerMs=reply["workerMs"],peakBytes=reply["workerPeakWorkingSet"],pendingMeters=r.get("pendingMeters")))
        if (i+1)%50==0:print(i+1,"/ 1188",flush=True)
    rows.sort(key=lambda r:(r["id"],r["mode"],r["scenario"]))
    assert len(rows)==7128
    save_csv("od-results.csv",rows)
if __name__=="__main__":main()

