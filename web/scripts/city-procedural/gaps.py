"""Locate mapped or inferred urban polygons containing neither kind of building centre."""
import csv,gzip,json,sys
from pathlib import Path
from collections import Counter
ROOT=Path(__file__).resolve().parents[3];sys.path.insert(0,str(ROOT/'tmp/citywide-lod1-audit/pylib'))
import shapely as sh
from shapely.geometry import shape
from pyproj import Transformer
A=ROOT/'tmp/city-procedural-assets';DOC=ROOT/'docs/3d-city-sandbox/city-procedural'
def nd(name):
    with (A/(name+'.ndjson')).open(encoding='utf8') as f:
        for l in f:yield json.loads(l)
def markers(features):
    return sh.point_on_surface([shape(f['geometry']) for f in features])
real=list(markers(nd('real')))
for path in ['lod1-first','lod1-2a-input']:
    real.extend(markers(json.loads((ROOT/'tmp'/path/'features.json').read_bytes())))
r,s=sh.STRtree(real),sh.STRtree(markers(nd('sim')))
d=json.loads((ROOT/'tmp/terrain-water-audit/districts.json').read_bytes());names=list(d)
districts=sh.STRtree([shape(d[n]) for n in names]);to_m=Transformer.from_crs(4326,32650,always_xy=True).transform
counts={k:Counter() for k in names};missing=[]
for f in nd('land'):
    poly=shape(f['geometry'])
    ids=districts.query(poly.representative_point(),predicate='intersects')
    if not len(ids):continue
    n=names[ids[0]];a=len(r.query(poly,predicate='intersects'));b=len(s.query(poly,predicate='intersects'))
    counts[n]['examined']+=1
    if a:counts[n]['real']+=1
    if b:counts[n]['sim']+=1
    if not (a or b):
        f['properties'].update(district=n,area_m2=round(sh.transform(poly,to_m,interleaved=False).area))
        missing.append(f);counts[n]['blank']+=1
with gzip.open(DOC/'urban-parcels-without-centres.geojson.gz','wt',encoding='utf8') as g:
    json.dump(dict(type='FeatureCollection',features=missing),g,ensure_ascii=False,separators=(',',':'))
with (DOC/'parcel-presence.csv').open('w',encoding='utf-8-sig',newline='') as f:
    w=csv.writer(f);w.writerow(['district','examined_parcels','with_real_centre','with_sim_centre','without_either'])
    for k in names:w.writerow([k,*[counts[k][a] for a in ('examined','real','sim','blank')]])
print('Urban parcel records without a real or generated representative point:',len(missing))
