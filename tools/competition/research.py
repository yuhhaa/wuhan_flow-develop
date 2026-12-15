"""Private B4 continuation. Each run is derived from the same accepted observation sequence."""
import argparse
import json
import math
import os
from pathlib import Path
import subprocess
import sys
import tempfile
from collections import Counter

import gps


def lonlat(frame):
    return [[math.degrees(x/6378137),math.degrees(2*math.atan(math.exp(y/6378137))-math.pi/2)] for x,y in zip(frame.x_m,frame.y_m)]


def extract_pairs(track, events, positions, states):
    pairs=[]
    rejected=Counter()
    # Adjacency is evaluated BEFORE rejecting an ineligible stop. Never skip
    # across a censored or dispersed intermediate candidate to make a long OD.
    for a,b in zip(events,events[1:]):
        if not(a.space_pass and b.space_pass):
            rejected["dispersed_stop"]+=1
            continue
        if a.right_censored or b.left_censored:
            rejected["uncertain_departure_or_arrival"]+=1
            continue
        start,end=positions[int(a.last_id)],positions[int(b.first_id)]
        if end<=start+1 or not any(s=="MOVING" for s in states[start+1:end]):
            rejected["no_intermediate_movement"]+=1
            continue
        pairs.append({"track":track,"start":start,"end":end,"source":"candidate_od_from_b4_low_events"})
    return pairs,rejected


def pipeline(run,prototype):
    run=run.resolve()
    if not run.is_relative_to(gps.PRIVATE.resolve()):raise ValueError("需要受控目录")
    provenance=json.loads((run/"provenance.json").read_text(encoding="utf8"))
    cfg=json.loads((prototype/"config.json").read_text(encoding="utf8"))
    if gps.digest(run/"canonical-uncompressed.parquet")!=provenance.get("canonicalSha256"):
        raise ValueError("原观测缺少本轮指纹或内容已变化，请重新导入")
    actual={p.name:gps.digest(p) for p in (run/"runtime/B4").iterdir() if p.is_file()}
    if actual!=provenance.get("b4Files"):raise ValueError("B4 组成文件与编码快照不符")
    if gps.digest(prototype/"config.json")!=provenance["contractSha256"]:raise ValueError("合同指纹变化")
    for name,expected in provenance["modules"].items():
        source=prototype/"src"/name
        if not source.exists():source=prototype.parent/"research_v12_gps_data_products/src"/name
        if gps.digest(source)!=expected:raise ValueError("原型模块与编码版本不一致")
    sys.path[:0]=[str(prototype/"src"),str(prototype.parent/"dependencies")]
    from common import read_table
    from semantics import states
    from query import query
    # Independent fresh interpreter and Parquet readback, not the in-memory encoder result.
    outcome=subprocess.run([sys.executable,"-B",str(Path(gps.__file__).resolve()),"--prototype",str(prototype),"--run",str(run),"--restore","B4"],capture_output=True,check=True)
    decoded=read_table(gps.PRIVATE/json.loads(outcome.stdout)["file"])
    observed=read_table(run/"canonical-uncompressed.parquet")
    keys=["obs_id","vehicle","fragment","t_us","speed_valid"]
    if not observed[keys].equals(decoded[keys]):raise ValueError("恢复身份或时间不匹配")
    decoded["speed_value"]=decoded.speed_kmh.fillna(0)
    events,_=query(run/"runtime/B4","low")
    lookup={k:list(g.sort_values("start_us").itertuples()) for k,g in events.groupby(["vehicle","fragment"])}
    tracks=[];od=[];removed=Counter()
    for key,group in observed.groupby(["vehicle","fragment"],sort=False):
        ix=group.sort_values("t_us").index
        orig=observed.loc[ix];rec=decoded.loc[ix]
        positions={int(v):i for i,v in enumerate(rec.obs_id)}
        candidates,bad=extract_pairs(len(tracks),lookup.get(key,[]),positions,states(rec,cfg))
        removed.update(bad);od.extend(candidates)
        tracks.append({"observed":lonlat(orig),"restored":lonlat(rec),"times":[int(v) for v in rec.t_us]})
    folder=Path(tempfile.mkdtemp(prefix="review-",dir=run))
    gps.dump(folder/"tracks.json",{"source":provenance["source"],"tracks":tracks,"candidates":od})
    subprocess.run(["node",str(gps.ROOT/"web/scripts/private-gps-match.mjs"),str(folder)],cwd=gps.ROOT,check=True)
    roads=json.loads((folder/"roads.json").read_text(encoding="utf8"))
    summary={"source":provenance["source"],"observations":len(observed),"fragments":len(tracks),"lowEvents":len(events),
             "candidateOD":len(od),"pairRejections":dict(removed),"network":roads["network"],"roadIntervals":roads["stats"],
             "odInference":roads["outcomes"],"alignment":"unverified" if provenance["source"]=="registered_private_sample" else "declared_wgs84",
             "verifiedHistoricalRoutes":0}
    from replay import render
    summary["replays"]=[render(folder)]
    routed=next((i for i,r in enumerate(roads["routes"]) if r["status"]=="routed"),None)
    if routed not in (None,0):
        summary["replays"].append(render(folder,candidate=routed))
    gps.dump(folder/"review.json",summary)
    return folder,summary

if __name__=="__main__":
    ap=argparse.ArgumentParser()
    ap.add_argument("--run",type=Path,required=True)
    ap.add_argument("--prototype",type=Path,default=Path(os.environ.get("WF_GPS_PROTOTYPE",gps.DEFAULT)))
    args=ap.parse_args()
    folder,summary=pipeline(args.run,args.prototype)
    print(json.dumps({"review":str(folder.relative_to(gps.PRIVATE)),**summary},ensure_ascii=True))
