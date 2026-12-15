"""Paired fresh and resident requests; a failed road search is timed separately from the access gate."""
import csv
import gzip
import json
from concurrent.futures import ProcessPoolExecutor
from time import perf_counter
from contracts import request
from service import execute
from replay import EVIDENCE,save_csv

def one(raw):
    r=execute(raw)
    return r["status"],r["scenarios"].get("S1",{}).get("status"),r["workerMs"],r["workerPeakWorkingSet"]

def main():
    rows=[r for r in csv.DictReader((EVIDENCE/"od-results.csv").open(encoding="utf-8-sig"))
          if r["mode"]=="simulation" and r["scenario"]=="S1"]
    groups={
        "short":[r for r in rows if r["meters"] and 0<float(r["meters"])<5000],
        "long":[r for r in rows if r["meters"] and float(r["meters"])>=20000 and r["stratum"]!="three-towns-cross-bank"],
        "cross-bank-long":[r for r in rows if r["meters"] and float(r["meters"])>=20000 and r["stratum"]=="three-towns-cross-bank"],
        "endpoint-gate":[r for r in rows if r["searchStarted"]=="0" and r["status"]!="directed_disconnected"],
        "cross-bank":[r for r in rows if r["meters"] and r["stratum"]=="three-towns-cross-bank"],
        "search-failure":[r for r in rows if r["status"]=="infeasible_in_scope" and r["searchStarted"]=="1"]}
    results=[]
    for i in range(5):
        for name,group in groups.items():
            row=group[i];raw=request(row["id"])
            with ProcessPoolExecutor(1) as pool:
                for state in ("cold","hot"):
                    start=perf_counter();st,scenario,ms,mem=pool.submit(one,raw).result()
                    if name=="endpoint-gate":assert st==row["status"] and scenario is None
                    else:assert scenario==row["status"] and st=="evaluated"
                    results.append(dict(id=row["id"],category=name,condition=state,serviceRoundTripMs=(perf_counter()-start)*1000,
                                        workerMs=ms,peakMiB=mem/1048576))
        print(i+1,"of 5 rounds",flush=True)
    save_csv("performance.csv",results)
if __name__=="__main__":main()

