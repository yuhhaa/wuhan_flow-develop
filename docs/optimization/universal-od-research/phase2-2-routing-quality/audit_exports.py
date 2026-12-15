"""Read back every exported candidate, reconstruct its original directed cuts and rerun the judge."""
import csv
import gzip
import json
import math
from collections import Counter
from study import Arc,network
from service import digest
from judge import verify
from replay import EVIDENCE,save_csv

def main():
    db=network.connect();rows=[];coverage=Counter();witnesses=list((EVIDENCE/"witnesses").glob("*.json.gz"))
    ledger=list(csv.DictReader((EVIDENCE/"od-results.csv").open(encoding="utf-8-sig")))
    expected={(r["id"],r["mode"],r["scenario"]):int(r["verifiedRoutes"]) for r in ledger}
    for file in witnesses:
        data=json.load(gzip.open(file));q=data["request"];case=file.name.split("-")[0]
        cap=data["scenarios"]["S0"]["quality"]["relaxedLower"]*(1+q["maxDetour"]/100)
        for scenario,rep in data["scenarios"].items():
            routes=rep["routes"];assert len(routes)==expected[case,q["mode"],scenario]
            for n,r in enumerate(routes):
                edges=r["edges"];path=[]
                for e in edges:
                    a,b=e["coordinates"];lo,hi=e["fraction"]
                    path.append(Arc(e["sid"],e["direction"],e["way"],e["seq"],e["from"],e["to"],a,b,lo,hi,e["meters"],e["highway"]))
                checked=verify(db,q,scenario,data["snaps"],path,r["wait"],cap)
                assert checked["policyConflicts"]==r["policyConflicts"] and digest(edges)==r["witnessSha256"]
                assert r["witnessSha256"]==digest(checked["edges"])
                assert scenario=="S0" or not checked["policyConflicts"]
                rows.append(dict(id=case,mode=q["mode"],scenario=scenario,candidate=n+1,
                                 edges=len(path),passed=1,digest=r["witnessSha256"]))
                coverage[scenario]+=1
    assert len(rows)==sum(expected.values())
    save_csv("export-rechecks.csv",sorted(rows,key=lambda r:(r["id"],r["mode"],r["scenario"],r["candidate"])))
    print(dict(coverage),"verified from disk:",sum(r["edges"] for r in rows),"edge traversals")
if __name__=="__main__":main()

