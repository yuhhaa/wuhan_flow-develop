"""Check far geometry against the uncut footprint, before MVT quantization."""
import csv
import json
from collections import defaultdict
from pathlib import Path

import numpy as np
import shapely
from pyproj import Transformer
from shapely.geometry import shape

repo=Path(__file__).resolve().parents[3]
docs=repo/"docs/3d-city-sandbox/lod1-release"
rows=json.loads((repo/"tmp/lod1-first/features.json").read_text(encoding="utf8"))
project=Transformer.from_crs(4326,32650,always_xy=True).transform
def geometries(key):
    return shapely.transform(np.array([shape(r[key]) for r in rows]),project,interleaved=False)

source,far=geometries("geometry"),geometries("far")
assert shapely.is_valid(far).all()
assert np.array_equal(shapely.get_num_geometries(source),shapely.get_num_geometries(far))
def rings(obj):
    return sum(len(p.interiors) for p in shapely.get_parts(obj))
assert all(rings(s)==rings(f) for s,f in zip(source,far))
area,low=shapely.area(source),shapely.area(far)
with (docs/"buildings.csv").open(encoding="utf-8-sig") as f:
    attrs={r["uid"]:r for r in csv.DictReader(f)}
district=defaultdict(list)
for i,r in enumerate(rows):
    district[r["n"]].append(i)
with (docs/"lod-area.csv").open("w",encoding="utf-8-sig",newline="") as f:
    w=csv.writer(f)
    w.writerow(["district","objects","source_footprint_m2","far_footprint_m2","change_percent","height_p50_m","height_p95_m"])
    for name,indices in district.items():
        a,b=area[indices].sum(),low[indices].sum()
        heights=[float(attrs[rows[i]["id"]]["h"]) for i in indices]
        w.writerow([name,len(indices),round(a,1),round(b,1),round(100*(b/a-1),4),*np.round(np.percentile(heights,[50,95]),1)])
left,right=shapely.STRtree(far).query(far,predicate="intersects")
unique=left<right
left,right=left[unique],right[unique]
mask=np.array([not attrs[rows[i]["id"]]["review"] and not attrs[rows[j]["id"]]["review"] for i,j in zip(left,right)],dtype=bool)
left,right=left[mask],right[mask]
a=shapely.area(shapely.intersection(source[left],source[right]))
b=shapely.area(shapely.intersection(far[left],far[right]))
new=np.where((a<=1)&(b>1))[0]
with (docs/"far-adjacency.csv").open("w",encoding="utf-8-sig",newline="") as f:
    w=csv.writer(f); w.writerow(["first","second","original_intersection_m2","far_intersection_m2"])
    for n in sorted(new,key=lambda k:-b[k]):
        w.writerow([rows[left[n]]["id"],rows[right[n]]["id"],round(a[n],3),round(b[n],3)])
report={"validFar":len(rows),"preservedRingCounts":True,"sourceAreaM2":round(area.sum()),"farAreaM2":round(low.sum()),
        "newFarOverlapsAbove1M2":len(new),"largestNewFarOverlapM2":round(float(b[new].max()),3) if len(new) else 0}
(docs/"evidence/geometry.json").write_text(json.dumps(report,indent=2),encoding="utf8")
print(report)
assert not len(new), "Far simplification introduced a neighbour intersection over 1 m²"
