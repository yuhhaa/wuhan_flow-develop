"""Post both modes for every sealed OD to the candidate URL used by Edge."""
import csv
import gzip
import http.client
import json
from collections import defaultdict
from preview import sample_request,config
from replay import EVIDENCE,save_csv

def main():
    with (EVIDENCE/"sealed-snaps.csv").open(encoding="utf-8-sig") as f:
        ends={(r["id"],r["side"]):r for r in csv.DictReader(f)}
    with (EVIDENCE/"od-results.csv").open(encoding="utf-8-sig") as f:
        scenarios=defaultdict(dict)
        for r in csv.DictReader(f):scenarios[r["id"],r["mode"]][r["scenario"]]=r
    conn=http.client.HTTPConnection("127.0.0.1",5396,timeout=180)
    tpl=sample_request();zone=config()["zones"]["LT-01 工程参考面"];checks=[]
    for (case,mode),group in scenarios.items():
        r=group["S0"]
        rule=dict(tpl["rules"][0],geometry=zone,id=r["policy"],vehicles=["heavy"] if r["policy"]=="daily-heavy" else ["light","medium","heavy"],
                  **{"from":r["date"],"to":r["date"]})
        q=dict(tpl,mode=mode,rules=[rule],vehicle=r["vehicleClass"],energy=r["energy"],date=r["date"],depart=int(r["departureS"]),
               window=int(r["windowMin"])*60,deadline=int(r["deadlineMin"])*60,maxDetour=int(r["maxDetourPct"]))
        for side in ("origin","destination"):
            c=ends[case,side];q[side]=dict(point=[float(c["lon"]),float(c["lat"])])
            if c["sid"]:q[side].update(sid=int(c["sid"]),direction=int(c["sign"]))
        conn.request("POST","/phase22/plan",json.dumps(q).encode(),{"Content-Type":"application/json"})
        resp=conn.getresponse();data=json.loads(resp.read())
        assert resp.status==200 and data["requestSha256"]==r["requestHash"],(case,mode,data.get("status"))
        file=EVIDENCE/"witnesses"/(case+"-"+mode+".json.gz")
        saved=json.load(gzip.open(file)) if file.exists() else {"scenarios":{}}
        for s,expected in group.items():
            report=data["scenarios"].get(s,{});status=report.get("status",data["status"])
            assert status==expected["status"] and report.get("searchTermination","")==expected["termination"],(case,s,status)
            hashes=[a["witnessSha256"] for a in report.get("routes",[])]
            assert hashes==[a["witnessSha256"] for a in saved["scenarios"].get(s,{}).get("routes",[])]
            checks.append(dict(id=case,mode=mode,scenario=s,requestHash=data["requestSha256"],status=status,candidates=len(hashes),match=1))
        if len(checks)%900==0:print(len(checks),"of 7128 scenario comparisons",flush=True)
    assert len(checks)==7128
    save_csv("http-replay.csv",checks);conn.close()
    print("2376 HTTP plans matched, 7128 scenario states")
if __name__=="__main__":main()

