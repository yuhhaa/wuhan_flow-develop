"""Aggregate the complete denominators, including unmatched, infeasible and unknown requests."""
import csv
import gzip
import json
from collections import Counter,defaultdict
import numpy as np
from replay import EVIDENCE,save_csv

def read(name):
    with (EVIDENCE/name).open(encoding="utf-8-sig") as f:return list(csv.DictReader(f))
def split(r):
    if r["status"]=="directed_disconnected":return "directed_disconnected"
    if r["searchStarted"]=="0":return "endpoint_gate"
    return r["status"]
def main():
    rows=read("od-results.csv");assert len({(r["id"],r["mode"],r["scenario"]) for r in rows})==7128
    sim=[r for r in rows if r["mode"]=="simulation"]
    groups=defaultdict(list)
    for r in rows:
        for dim in ("all","originDistrict","destinationDistrict","stratum","vehicleClass","energy","reverse","policy"):
            groups[r["mode"],r["scenario"],dim,r.get(dim,"all")].append(r)
    grouped=[]
    for (mode,s,dim,val),g in sorted(groups.items()):
        c=Counter(map(split,g));solved=[float(r["workerMs"]) for r in g if r["searchStarted"]=="1"]
        grouped.append(dict(mode=mode,scenario=s,dimension=dim,value=val,inputs=len(g),bothAccess=sum(int(r["searchStarted"]) for r in g),
            gate=c["endpoint_gate"],disconnected=c["directed_disconnected"],verified=c["verified_feasible"],usablePct=100*c["verified_feasible"]/len(g),
            candidates=sum(int(r["verifiedRoutes"]) for r in g),noProof=sum(r["proved"]=="False" and r["verifiedRoutes"]!="0" for r in g),
            infeasibleInScope=c["infeasible_in_scope"],budgetUnknown=c["budget_unknown"],searchRequestP50Ms=np.median(solved) if solved else None,
            searchRequestP95Ms=np.percentile(solved,95) if solved else None))
    save_csv("breakdowns.csv",grouped)
    by_id=defaultdict(dict)
    for r in sim:by_id[r["id"]][r["scenario"]]=r
    policy=[];rank=[];breakdown=defaultdict(Counter);quality=Counter();sample_ids=set()
    for case,reports in by_id.items():
        row=reports["S0"];file=EVIDENCE/"witnesses"/(case+"-simulation.json.gz")
        res=json.load(gzip.open(file)) if file.exists() else {"scenarios":{}}
        find=lambda s:res["scenarios"].get(s,{}).get("routes",[])
        base=find("S0")
        def record(s):
            report=reports[s];routes=find(s)
            if not routes:return report["status"]
            r=routes[0];active=[z for e in r["edges"] for z in e["zones"] if z["active"]]
            return "绕开" if not active else "放行后进入" if report["afterRelease"]=="1" else "其他合法时段通过"
        if row["baselineHit"]=="1":
            for s in ("S1","S2"):
                breakdown[s][record(s)]+=1
                if float(reports[s]["wait"] or 0)>0:breakdown[s]["另含起点等待"]+=1
        false_block=None
        if row["applicable"]=="0" and base:
            false_block=not find("S1") or abs(base[0]["meters"]-find("S1")[0]["meters"])>1e-7 or bool(base[0]["policyConflicts"])
        path=base[0] if base else {}
        zones=[z for e in path.get("edges",[]) for z in e["zones"]]
        policy.append(dict(id=case,policy=row["policy"],vehicle=row["vehicleClass"],energy=row["energy"],applicable=row["applicable"],
            S0status=row["status"],S0passedRegion=int(bool(zones)) if path else None,S0hit=row["baselineHit"],
            S0conflictIntervals=len(path["policyConflicts"]) if path else None,
            S1=record("S1"),S2=record("S2"),S2wait=reports["S2"]["wait"],S1falseBlock=false_block))
        s1=reports["S1"]
        if float(s1["alternativeDistanceSaving"] or 0)>1e-7:quality["anyShorter"]+=1
        if float(s1["exteriorImprovement"] or 0)>1e-7:quality["exteriorShorter"]+=1
        if float(s1["candidateAboveExterior"] or 0)>1e-7:quality["aboveExterior"]+=1
        if s1["exteriorMeters"]:quality["exteriorAvailable"]+=1
        if float(s1["deltaMeters"] or 0)>0:
            hit=path["policyConflicts"][0];edge=next(e for e in path["edges"] if e["sid"]==hit["sid"])
            r=find("S1")[0]
            rank.append(dict(id=case,origin=row["originDistrict"],destination=row["destinationDistrict"],departureS=row["departureS"],
                             S0m=float(row["meters"]),S1m=float(s1["meters"]),extraM=float(s1["deltaMeters"]),extraPct=float(s1["detourPct"]),
                             S0blockedSid=hit["sid"],S0blockedWay=edge["way"],road=edge["name"],blockedAt=hit["enter"],blockedUntil=hit["leave"],
                             acceptedSource=s1["sources"],optimality=s1["termination"],S1structures=json.dumps(r["structures"],ensure_ascii=False)))
    save_csv("policy-1188.csv",policy)
    save_csv("detours-top10.csv",[dict(metric=k,rank=i+1,**r) for k in ("extraM","extraPct")
             for i,r in enumerate(sorted(rank,key=lambda v:-v[k])[:10])])
    perf=defaultdict(list)
    for r in read("performance.csv"):perf[r["category"],r["condition"]].append(r)
    save_csv("performance-summary.csv",[dict(category=c,condition=s,n=len(rs),roundtripP50Ms=np.percentile([float(r["serviceRoundTripMs"]) for r in rs],50),
        roundtripP95Ms=np.percentile([float(r["serviceRoundTripMs"]) for r in rs],95),workerP50Ms=np.percentile([float(r["workerMs"]) for r in rs],50),
        workerP95Ms=np.percentile([float(r["workerMs"]) for r in rs],95),maxPeakMiB=max(float(r["peakMiB"]) for r in rs)) for (c,s),rs in sorted(perf.items())])
    counts={s:dict(Counter(r["status"] for r in sim if r["scenario"]==s)) for s in ("S0","S1","S2")}
    hits=[r for r in policy if r["applicable"]=="1"];other=[r for r in policy if r["applicable"]=="0"]
    strict=[r for r in rows if r["mode"]=="strict" and r["scenario"]=="S1"]
    snaps=read("sealed-snaps.csv")
    out=dict(inputs=len(by_id),scenarioRows=len(rows),strict=dict(Counter(r["status"] for r in strict)),simulation=counts,
        strictCommonEndpointOptions=sum(int(r["commonOptions"])>0 for r in snaps),sealedAmbiguousEndpoints=sum(r["ambiguous"]=="True" for r in snaps),
        applicable=len(hits),applicablePolicies=dict(Counter(r["policy"] for r in hits)),applicableWithS0=sum(r["S0hit"]!="" for r in hits),
        applicablePassedArea=sum(r["S0passedRegion"]==1 for r in hits),actualHits=sum(r["S0hit"]=="1" for r in policy),
        exempt=len(other),exemptWithS0=sum(r["S0hit"]!="" for r in other),falseBlock=sum(bool(r["S1falseBlock"]) for r in other),
        s0HitOutcomes={s:dict(v) for s,v in breakdown.items()},quality={k:quality[k] for k in ("anyShorter","exteriorShorter","aboveExterior","exteriorAvailable")},
        returned={s:sum(int(r["verifiedRoutes"]) for r in sim if r["scenario"]==s) for s in counts},
        edgeTraversals={s:sum(int(r["verifiedEdges"]) for r in sim if r["scenario"]==s) for s in counts},
        postPolicyViolations=sum(int(r["violationCount"]) for r in sim if r["scenario"]!="S0"),
        unprovedS1=sum(r["verifiedRoutes"]!="0" and r["proved"]=="False" for r in sim if r["scenario"]=="S1"))
    (EVIDENCE/"summary.json").write_text(json.dumps(out,ensure_ascii=False,indent=2),"utf8")
    print(json.dumps(out,ensure_ascii=False))
if __name__=="__main__":main()

