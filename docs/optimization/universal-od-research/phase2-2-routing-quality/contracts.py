"""Identical request construction for both editions, sealed before any route search."""
import csv
import gzip
import hashlib
import json
from pathlib import Path
from functools import lru_cache

HERE=Path(__file__).resolve().parent
A=HERE.parent/"phase2-1-routing-simulation"
E=HERE/"evidence"
CASES=HERE/"cases"
def read(path):
    with path.open(encoding="utf-8-sig") as f:return list(csv.DictReader(f))
def write(path,rows):
    rows=list(rows)
    with path.open("w",encoding="utf-8-sig",newline="") as f:
        if rows:
            w=csv.DictWriter(f,fieldnames=rows[0]);w.writeheader();w.writerows(rows)
def dump(path,data):
    if path.suffix==".gz":
        with gzip.open(path,"wt",encoding="utf8",compresslevel=1) as f:json.dump(data,f,ensure_ascii=False,separators=(",",":"))
    else:path.write_text(json.dumps(data,ensure_ascii=False,indent=1),"utf8")
def load(path):
    if path.suffix==".gz":
        with gzip.open(path,encoding="utf8",mode="rt") as f:return json.load(f)
    return json.loads(path.read_text("utf8"))
@lru_cache(1)
def inputs():return {r["id"]:r for r in read(HERE.parent/"od-inputs.csv")}
@lru_cache(1)
def snaps():return {(r["id"],r["side"]):r for r in read(A/"evidence/sealed-snaps.csv")}
@lru_cache(1)
def template():
    from preview import config,sample_request
    return sample_request(),config()["zones"]["LT-01 工程参考面"]
def request(case,mode="simulation",depart=None):
    r=inputs()[case];tpl,geom=template()
    rule=dict(tpl["rules"][0],id=r["policy"],geometry=geom,vehicles=["heavy"] if r["policy"]=="daily-heavy" else ["light","medium","heavy"],**{"from":r["date"],"to":r["date"]})
    q=dict(tpl,rules=[rule],mode=mode,date=r["date"],vehicle=r["vehicleClass"],energy=r["energy"],depart=int(r["departureS"]) if depart is None else depart,
           window=int(r["windowMin"])*60,deadline=int(r["deadlineMin"])*60,maxDetour=int(r["maxDetourPct"]))
    for side in ("origin","destination"):
        c=snaps()[case,side];q[side]=dict(point=[float(c["lon"]),float(c["lat"])])
        if c["sid"]:q[side].update(sid=int(c["sid"]),direction=int(c["sign"]))
    return q
def baseline():
    return {r["id"]:r for r in read(A/"evidence/od-results.csv") if r["mode"]=="simulation" and r["scenario"]=="S1"}

