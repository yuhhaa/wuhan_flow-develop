"""Recut and retime every returned witness. Recalibrate shifted boundary crossings separately."""
import math
from contracts import *
from service import Worker

def run():
    w=Worker();rows=[];extra=[];folder=E/"time-witnesses";folder.mkdir(exist_ok=True)
    def measure(inp,kind,correction=None):
        q=request(inp["baseId"],depart=int(inp["departureS"]) if correction is None else correction)
        report=w.run(q);sc=report["scenarios"];s0=sc.get("S0",{}).get("routes",[])
        first=next((z["enter"] for edge in s0[0]["edges"] for z in edge["zones"] if z["active"]),None) if s0 else None
        boundary=int(inp["boundaryS"]);delta=int(inp["delta"])
        expectedLo=boundary+delta;target=first is not None and expectedLo<=first<expectedLo+1
        name=f'{kind}-{inp["baseId"]}-{boundary}-{delta}.json.gz'
        dump(folder/name,report)
        return dict(kind=kind,baseId=inp["baseId"],boundaryS=boundary,delta=delta,departureS=q["depart"],
            estimatedEntryS=inp["estimatedEntryS"],actualEntryS=first,targetHit=target,
            S0=bool(s0),baselineConflict=bool(s0[0]["policyConflicts"]) if s0 else None,
            S1=sc.get("S1",{}).get("status",report["status"]),S2=sc.get("S2",{}).get("status",report["status"]),
            candidates=sum(len(r["routes"]) for r in sc.values()),violations=sum(len(v["policyConflicts"]) for s,r in sc.items() if s!="S0" for v in r["routes"]),
            file=name)
    seen=set()
    for i,inp in enumerate(read(CASES/"time-probes.csv")):
        row=measure(inp,"original");rows.append(row)
        if not row["targetHit"] and row["actualEntryS"] is not None:
            corrected=math.ceil(row["boundaryS"]-(row["actualEntryS"]-row["departureS"]))+row["delta"]
            if 0<=corrected<86400:extra.append(measure(inp,"adjusted",corrected))
        if (i+1)%50==0:print(i+1,"of 312",flush=True)
    assert len(rows)==312 and all(r["violations"]==0 for r in rows+extra)
    write(E/"time-results.csv",rows);write(E/"time-targeted.csv",extra)
    print("312 variants",len(extra),"recalibrated")
if __name__=="__main__":run()

