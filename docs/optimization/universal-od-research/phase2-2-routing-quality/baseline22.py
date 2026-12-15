import math
import sys
from collections import Counter
from contracts import A,CASES,E,read,write,dump,load,request,baseline
import hashlib

def main():
    rows=baseline();priority=["OD0376","OD1167","OD1168","OD1154"]
    failed=[];unproved=[];hits=[];probes=[]
    for case,r in rows.items():
        rev=rows["OD%04d"%(int(case[2:])+(1 if r["reverse"]=="0" else -1))]
        if r["status"]=="directed_disconnected":
            failed.append(dict(id=case,pair=r["pair"],reverseId=rev["id"],reverseStatus=rev["status"],reverseTermination=rev["termination"]))
        if r["verifiedRoutes"]!="0" and r["proved"]=="False":unproved.append(r)
        if r["baselineHit"]=="1":hits.append(r)
        if r["applicable"]=="1" and r["baselineHit"]!="":
            obj=load(A/"evidence/witnesses"/(case+"-simulation.json.gz"))
            road=obj["scenarios"]["S0"]["routes"][0]
            entry=next((z["enter"] for e in road["edges"] for z in e["zones"] if z["active"]),None)
            if entry is not None:
                offset=entry-int(r["departureS"])
                for window in (25200,68400):
                    for delta in (-1,0,1):
                        depart=math.ceil(window-offset)+delta
                        probes.append(dict(baseId=case,boundaryS=window,delta=delta,departureS=depart,estimatedEntryS=depart+offset,originalDeparture=r["departureS"]))
    assert (len(failed),len({r["pair"] for r in failed}),len(unproved),len(hits),len(probes))==(209,166,26,30,312)
    assert sum(r["departureS"]==int(r["originalDeparture"]) for r in probes)==4
    write(CASES/"disconnected.csv",failed);write(CASES/"policy-hits.csv",hits);write(CASES/"time-probes.csv",probes)
    write(CASES/"unproved.csv",sorted(unproved,key=lambda r:priority.index(r["id"]) if r["id"] in priority else 4))
    dump(CASES/"baseline.json",dict(disconnected=len(failed),pairs=166,reverseStatuses=dict(Counter(r["reverseStatus"] for r in failed)),
        unproved=len(unproved),hits=len(hits),timeProbes=len(probes),newTimes=308,
        inputsSha256=hashlib.sha256((A.parent/"od-inputs.csv").read_bytes()).hexdigest(),snapsSha256=hashlib.sha256((A/"evidence/sealed-snaps.csv").read_bytes()).hexdigest()))
    # Load A in this fresh Python process and keep all written artifacts in B.
    sys.path.insert(0,str(A))
    from service import Worker
    w=Worker();out=[]
    early=[667,668,1063,1064,1155,1156,65,66,1175,1176]
    cases=list(dict.fromkeys(["OD%04d"%i for i in early]+priority+[r["id"] for r in failed]))
    for case in cases:
        a=w.run(request(case));s=a["scenarios"].get("S1",{});old=rows[case]
        assert a["requestSha256"]==old["requestHash"] and s.get("status",a["status"])==old["status"]
        out.append(dict(id=case,status=old["status"],hash=a["requestSha256"],meters=s["routes"][0]["meters"] if s.get("routes") else None))
    write(E/"A-reproduced.csv",out)
if __name__=="__main__":main()

