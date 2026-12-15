"""Run the full sealed OD matrix and retain every route on the local candidate."""
from local import *
from candidate import Worker,model_hash
from contracts import inputs,request
from functools import lru_cache
import json,sys,time

@lru_cache(1)
def choices():return load(HERE24/"selections.json")

def query(case,mode="simulation"):
    q=request(case,mode)
    for side,endpoint in choices()[case].items():
        assert q[side]["point"]==endpoint["point"]
        q[side]=endpoint
    return q

def run_case(worker,case,mode,persist=True):
    q=query(case,mode);out=worker.run(q)
    pending=any("sid" not in q[k] for k in ("origin","destination"))
    rows=[];witnesses={}
    for name in ("S0","S1","S2"):
        rep=out["scenarios"].get(name,{})
        opts=rep.get("routes",[]);r=opts[0] if opts else {}
        quality=rep.get("quality",{});proof=quality.get("resourceSearch") or {}
        if opts:
            witnesses[name]=[{k:v[k] for k in ("edges","meters","drive","wait","kg","hash","audit","sources","policyConflicts")} for v in opts]
        status="endpoint_reconfirmation" if pending else rep.get("status",out["status"])
        assert not pending or not opts
        if r:assert not r["policyConflicts"] or name=="S0"
        rows.append(dict(id=case,mode=mode,scenario=name,status=status,requestHash=out["requestSha256"],
            originSid=q["origin"].get("sid"),destinationSid=q["destination"].get("sid"),endpointGates=json.dumps(out["endpointStatus"]),
            connected="false" if status=="directed_disconnected" else "true" if rep else "unknown",layers=json.dumps(out.get("connectivity",{}).get("layers",{})),
            departS=q["depart"],deadlineS=q["deadline"],vehicle=q["vehicle"],energyType=q["energy"],policy=q["rules"][0]["id"],
            returned=len(opts),feasible=int(bool(r)),routeHash=r.get("hash"),meters=r.get("meters"),driveS=r.get("drive"),waitS=r.get("wait"),arrivalS=q["depart"]+r["drive"]+r["wait"] if r else None,
            pendingMeters=r.get("pendingMeters"),gates=json.dumps(r.get("audit",{}).get("gates",[])),kgCO2=r.get("kg"),energy=r["kg"]/(2.65 if q["energy"]=="fuel" else .55) if r else None,
            objective=quality.get("objective","kg" if name=="S2" else q["objective"]),lower=quality.get("lower"),relaxedLower=quality.get("relaxedLower"),upper=quality.get("upper"),
            proved=int(bool(r) and quality["provedInScope"] and abs(quality["upper"]-quality["lower"])<=1e-7),termination=quality.get("termination",status),
            labels=quality.get("labels"),expansions=proof.get("expansions"),transitions=proof.get("transitions"),dominated=proof.get("dominated"),
            adaptiveBudget=proof.get("budget"),weightedSearches=proof.get("weightedSearches"),timePruned=proof.get("timePruned"),boundPruned=proof.get("boundPruned"),
            dynamic=proof.get("dynamic"),resourceDetails=json.dumps(proof),scenarioMs=quality.get("elapsedMs"),requestMs=out["workerMs"],peakBytes=out["workerPeakWorkingSet"],
            independentRejected=rep.get("reason"),conflicts=len(r["policyConflicts"]) if r else None))
    if witnesses and persist:
        cap=out["scenarios"]["S0"]["quality"]["relaxedLower"]*(1+q["maxDetour"]/100)
        dump(HERE24/"witnesses"/(case+"-"+mode+".json.gz"),dict(request=q,snaps=[{k:c[k] for k in ("sid","direction","fraction","snapped")} for c in out["snaps"]],scenarios=witnesses,cap=cap))
    return rows

def main(sample):
    preflight()
    start=time.perf_counter();w=Worker();rows=[]
    if sample:
        for case in sample:
            cases=run_case(w,case,"simulation",False)
            print(case,[(r["status"],r["termination"],r["expansions"],r["independentRejected"],round(r["scenarioMs"] or 0)) for r in cases],flush=True)
        return
    run_id=model_hash()+sha(HERE24/"selections.json")+sha(HERE24/"replay24.py")
    for i,case in enumerate(inputs(),1):
        checkpoint=HERE24/"evidence/checkpoints"/(case+".json")
        data=load(checkpoint) if checkpoint.exists() else {}
        if data.get("run")!=run_id:
            block=run_case(w,case,"strict")+run_case(w,case,"simulation")
            data=dict(run=run_id,rows=block)
            tmp=checkpoint.with_suffix(".tmp");dump(tmp,data);tmp.replace(checkpoint)
        rows.extend(data["rows"])
        if i%100==0:print(i,round(time.perf_counter()-start,1),flush=True)
    assert len(rows)==7128
    write(HERE24/"od-regression-results.csv",rows)
    dump(HERE24/"evidence/run.json",dict(model=model_hash(),source=sha(HERE24/"replay24.py"),selections=sha(HERE24/"selections.json"),rows=len(rows)))
if __name__=="__main__":main(sys.argv[1:])

