"""Local codec and candidate extraction. No road matching or public export."""
import csv
import math
import argparse
import json
import sys
import tempfile
from pathlib import Path
import gps
ROOT=gps.ROOT
sample=ROOT/"private/private-test-data/real-gps-sample"
run=Path(tempfile.mkdtemp(prefix="gps-",dir=gps.PRIVATE))
args=argparse.Namespace(prototype=gps.DEFAULT,input=sample/"codec_input.csv",crs="unverified",mapping=None,time_unit="us",speed_unit="km/h",registered=False,publish_synthetic=False)
gps.run_experiment(args,run)
from common import read_table
from codec import decode
from semantics import states
from query import query
from research import extract_pairs
import numpy as np

original=read_table(run/"canonical-uncompressed.parquet")
restored=decode(run/"runtime/B4")
source_package=json.loads((sample/"real_gps_import.json").read_text(encoding="utf8"))
with (sample/"real_gps_restored_b4.csv").open("w",encoding="utf-8-sig",newline="") as f:
    writer=csv.writer(f)
    writer.writerow(["vehicle_token","observed_at","longitude","latitude","restored_analysis_speed_kmh","speed_valid"])
    for a,b in zip(source_package["observations"],restored.itertuples()):
        longitude=math.degrees(b.x_m/6378137)
        latitude=math.degrees(2*math.atan(math.exp(b.y_m/6378137))-math.pi/2)
        writer.writerow([a["vehicle_token"],a["observed_at"],longitude,latitude,b.speed_value if b.speed_valid else "",bool(b.speed_valid)])
report=json.loads((run/"summary.json").read_text(encoding="utf8"))
low,_=query(run/"runtime/B4","low")
pairs=[]; rejected={}
for key,part in restored.groupby(["vehicle","fragment"]):
    events=list(low[(low.vehicle==key[0])&(low.fragment==key[1])].sort_values("start_us").itertuples())
    positions={int(v):i for i,v in enumerate(part.obs_id)}
    candidate,bad=extract_pairs(str(key),events,positions,states(part,json.loads((gps.DEFAULT/"config.json").read_text(encoding="utf8"))))
    pairs+=candidate
    for reason,count in bad.items():rejected[reason]=rejected.get(reason,0)+count
error=np.linalg.norm(original[["x_m","y_m"]].to_numpy()-restored[["x_m","y_m"]].to_numpy(),axis=1)
summary={
    "source":"authorized_local_observations","observations":len(original),"restoredObservations":len(restored),
    "rawCsvBytes":(sample/"real_gps_sample.csv").stat().st_size,"codecInputCsvBytes":(sample/"codec_input.csv").stat().st_size,
    "canonicalParquetBytes":report["canonical"]["parquetUncompressedBytes"],
    "methods":report["methods"],"b4MaxProjectedErrorM":float(error.max()),
    "timeMaxErrorUs":int(np.abs(original.t_us-restored.t_us).max()),
    "orderingPreserved":bool(all((original[k].to_numpy()==restored[k].to_numpy()).all() for k in ("obs_id","vehicle","fragment","t_us"))),
    "lowCandidates":len(low),"candidateOD":len(pairs),"odRejections":rejected,
    "odConclusion":"仅候选，缺装卸/作业真值" if pairs else "不能可靠识别OD：该20分钟片段未提供两次合格停留之间的移动证据",
    "crs":"unknown","errorUnit":"numeric EPSG3857 projected metres, not ground-truth geographic error",
    "run":str(run)
}
gps.dump(sample/"processing_results.json",summary)
manifest=json.loads((sample/"local-manifest.json").read_text(encoding="utf8"))
manifest["results"]={k:v for k,v in summary.items() if k!="run"}
gps.dump(sample/"local-manifest.json",manifest)
gps.dump(sample/"candidate_od_private.json",pairs)
gps.dump(sample/"runtime_location.json",{"run":str(run)})
print(json.dumps({k:summary[k] for k in ("observations","restoredObservations","timeMaxErrorUs","orderingPreserved","lowCandidates","candidateOD")}))
