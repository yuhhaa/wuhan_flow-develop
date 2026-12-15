"""Bounded extraction from the already registered local observation source.
Never prints source identities or coordinates. All precise output is private.
"""
import argparse
import csv
import hashlib
import json
import math
import sys
from datetime import datetime, timezone, timedelta
from pathlib import Path

ROOT=Path(__file__).resolve().parents[2]
PROTO=Path("D:/school/车流/专利/11.7/research_patent_gps_joint_encoding")
sys.path.insert(0,str(PROTO.parent/"dependencies"))
import duckdb

GAP="--gap" in sys.argv
PREFIX="real_gps_gap" if GAP else "real_gps"
DEST=ROOT/"private/private-test-data/real-gps-sample"
DEST.mkdir(parents=True,exist_ok=True)
source_info=json.loads((PROTO/"evidence/input.json").read_text(encoding="utf8"))
source=Path(source_info["source"])
sha=lambda p:hashlib.sha256(p.read_bytes()).hexdigest()
assert sha(source)==source_info["sha256"]
audit=json.loads((PROTO.parent/"research_v10_gps_multiscale_graph/evidence/data_audit.json").read_text(encoding="utf8"))
original=Path(audit["source"])
assert sha(original)==audit["source_sha256"]
with duckdb.connect(config={"threads":1}) as db:
    points=db.execute("SELECT vehicle,t_us,lon,lat,segment,usable,speed FROM read_parquet(?) ORDER BY vehicle,t_us,segment",[str(source)]).fetchall()

def km(a,b):
    x,y,u,v=map(math.radians,[a[2],a[3],b[2],b[3]])
    h=math.sin((v-y)/2)**2+math.cos(y)*math.cos(v)*math.sin((u-x)/2)**2
    return 12742.0176*math.atan2(math.sqrt(h),math.sqrt(1-h))
def iso(us):
    return datetime.fromtimestamp(us/1e6,timezone.utc).astimezone(timezone(timedelta(hours=8))).isoformat()
groups={}
for p in points:
    groups.setdefault((p[0],iso(p[1])[:10]),[]).append(p)
candidates=[]
for key,rows in groups.items():
    for i in range(0,len(rows),10):
        end=rows[i][1]+1200_000000
        window=[p for p in rows[i:] if p[1]<=end]
        if any(not(113.947<p[2]<114.616 and 30.314<p[3]<30.922) for p in window):
            continue
        if len(window)<30 or window[-1][1]-window[0][1]<1100_000000:
            continue
        intervals=[(b[1]-a[1])/1e6 for a,b in zip(window,window[1:])]
        distance=sum(km(a,b) for a,b in zip(window,window[1:]) if 0<(b[1]-a[1])/1e6<=60)
        if (max(intervals)>60 and not GAP) or (GAP and not (60<max(intervals)<=900)):
            continue
        # Prefer a real moving interval with high observation support.
        candidates.append((distance,key,i,window))
selected=[]
used=set()
for item in sorted(candidates,reverse=True,key=lambda x:x[0]):
    if item[1][0] in used:
        continue
    if selected and item[1][1]!=selected[0][1][1]:
        continue
    used.add(item[1][0]);selected.append(item)
    if len(selected)==(1 if GAP else 2):break
assert selected
if GAP:
    prior=json.loads((DEST/"sampling_selection.json").read_text(encoding="utf8"))
    tokenMap={int(k):v for k,v in prior.items()}
    for _,key,_,_ in selected:
        if key[0] not in tokenMap:tokenMap[key[0]]=f"REAL-T{len(tokenMap)+1:03}"
else:
    tokenMap={item[1][0]:f"REAL-T{i+1:03}" for i,item in enumerate(selected)}
observations=[]
for index,(_,key,_,window) in enumerate(selected,1):
    for p in window:
        observations.append({"vehicle_token":tokenMap[key[0]],"observed_at":iso(p[1]),"t_us":p[1],"longitude":p[2],"latitude":p[3],"analysis_speed_kmh":p[6] if p[6] is not None and math.isfinite(p[6]) else None,"speed_usable":bool(p[5]),"source_segment":str(p[4])})
date=observations[0]["observed_at"][:10]
origin=date+"T00:00:00+08:00"
records=[]; gaps=[];quality=[]
for index,(_,key,_,window) in enumerate(selected,1):
    token=tokenMap[key[0]]
    gaps_local=0
    for a,b in zip(window,window[1:]):
        seconds=(b[1]-a[1])/1e6
        speed=km(a,b)*3600/seconds if seconds>0 else math.inf
        reason="source_segment_boundary" if a[4]!=b[4] else "sampling_gap" if seconds>60 else "non_increasing_time" if seconds<=0 else "suspect_displacement" if speed>160 else None
        if reason:
            gaps.append({"vehicle":token,"from":iso(a[1]),"to":iso(b[1]),"reason":reason});gaps_local+=1
            continue
        records.append({"vehicle_token":token,"start":iso(a[1]),"end":iso(b[1]),"path":[[a[2],a[3]],[b[2],b[3]]],"timestamps":[iso(a[1]),iso(b[1])],"energy":"unknown","vehicle_class":"unknown","operation":"unknown","speed":speed,"edge_id":"unmatched"})
    dt=sorted((b[1]-a[1])/1e6 for a,b in zip(window,window[1:]))
    quality.append({"vehicle":token,"points":len(window),"start":iso(window[0][1]),"end":iso(window[-1][1]),"intervalMedianSeconds":dt[len(dt)//2],"intervalMaxSeconds":max(dt),"gaps":gaps_local,"distanceKmBetweenSupportedObservations":sum(km(a,b) for a,b in zip(window,window[1:]) if a[4]==b[4])})
package={"format":"wuhan-flow-local-observations-v1","crs":"unknown","coordinate_order":"longitude,latitude","origin":origin,"speedSource":"analysis_speed_kmh from processed observations; original device speed unavailable","observations":observations,"gaps":gaps,"records":records}
def dump(path,value):
    path.write_text(json.dumps(value,ensure_ascii=False,indent=2,allow_nan=False),encoding="utf8")
file=DEST/(PREFIX+"_import.json")
dump(file,package)
fields=["vehicle_token","observed_at","longitude","latitude","analysis_speed_kmh","speed_usable","source_segment"]
with (DEST/(PREFIX+"_sample.csv")).open("w",encoding="utf-8-sig",newline="") as f:
    writer=csv.DictWriter(f,fieldnames=fields,extrasaction="ignore");writer.writeheader();writer.writerows(observations)
# No identity mapping is exported. t_us and coordinates remain exactly observed.
codec=[]
for p in observations:
    codec.append({"vehicle":p["vehicle_token"],"t_us":p["t_us"],"lon":p["longitude"],"lat":p["latitude"],"segment":p["vehicle_token"]+":"+p["source_segment"],"usable":p["speed_usable"],"speed":p["analysis_speed_kmh"]})
with (DEST/("gap_codec_input.csv" if GAP else "codec_input.csv")).open("w",encoding="utf8",newline="") as f:
    w=csv.DictWriter(f,fieldnames=list(codec[0]));w.writeheader();w.writerows(codec)
summary={"source":str(source),"original":str(original),"sourceSha256":sha(source),"originalSha256":sha(original),"sourceBytes":source.stat().st_size,"originalBytes":original.stat().st_size,"csvBytes":(DEST/(PREFIX+"_sample.csv")).stat().st_size,"importBytes":file.stat().st_size,"points":len(observations),"vehicles":len(selected),"crs":"unknown","coordinateEvidence":"named longitude/latitude, previous processing projected these with WGS84 math; device CRS not declared","origin":origin,"quality":quality,"gapCount":len(gaps),"rawDeviceSpeedAvailable":False,"directionAvailable":False,"energyAndClassAvailable":False}
dump(DEST/("gap_quality.json" if GAP else "quality.json"),summary)
if GAP:
    manifest=json.loads((DEST/"local-manifest.json").read_text(encoding="utf8"))
    manifest["additionalFiles"]=[{"sha256":sha(file),"points":len(observations),"vehicles":len(selected),"crs":"unknown"}]
    dump(DEST/"local-manifest.json",manifest)
else:
    dump(DEST/"local-manifest.json",{"sha256":sha(file),"points":len(observations),"vehicles":len(selected),"crs":"unknown"})
    dump(DEST/"sampling_selection.json",tokenMap)
dump(DEST/("gap_provenance.json" if GAP else "provenance.json"),{"registeredRecord":str(PROTO/"evidence/input.json"),"sourceSha256":sha(source),"originalSha256":sha(original),"mapping":{"vehicle_token":"anonymous labels replacing file vehicle rank","observed_at":"exact UTC t_us expressed in Asia/Shanghai","longitude":"lon","latitude":"lat","analysis_speed_kmh":"processed analysis speed, km/h; not raw device speed"}})
print(json.dumps({k:summary[k] for k in ("points","vehicles","gapCount","crs","csvBytes","importBytes")}))
