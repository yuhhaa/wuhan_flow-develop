"""Sample delivered DEMs against the original polygon interior, holes and mapped channels."""
from pathlib import Path
import json,gzip,csv,math,sys
from functools import lru_cache
from collections import defaultdict
import numpy as np
from PIL import Image
root=Path(__file__).resolve().parents[3];sys.path.insert(0,str(root/'tmp/citywide-lod1-audit/pylib'))
import shapely as sh
from shapely.geometry import shape
out=root/'docs/3d-city-sandbox/terrain-d3'
assets=root/'tmp/terrain-d3-assets-v2'
@lru_cache(maxsize=48)
def tile(tx,ty):
    path=assets/'joined/13'/str(tx)/(str(ty)+'.png')
    if not path.exists():return np.zeros((128,128))
    p=np.array(Image.open(path),dtype=float)
    return p[:,:,0]*256+p[:,:,1]+p[:,:,2]/256-32768
def z(x,y):
    u=(x+180)/360*2**20-.5;v=(1-math.asinh(math.tan(math.radians(y)))/math.pi)*2**19-.5
    i,j=math.floor(u),math.floor(v)
    return sum(tile(a//128,b//128)[b%128,a%128]*(1-abs(u-a))*(1-abs(v-b)) for a in (i,i+1) for b in (j,j+1))
fs=json.load(gzip.open(root/'tmp/terrain-water-audit/osm.geojson.gz'))['features']
wet=np.load(assets/'fields.npz')['wet']
rows=[];records=[]
for f in fs:
    p=f['properties']
    if p['class']!='water' or p.get('variable'):continue
    if p.get('uid')!='relation/14069780' and p.get('name') not in ('东湖','汤逊湖','沙湖','南湖','金银湖','墨水湖'):continue
    g=shape(f['geometry'])
    parts=[poly for poly in sh.get_parts(g) if poly.geom_type=='Polygon']
    if not parts:continue
    w,s,e,n=g.bounds;step=.002
    X,Y=np.meshgrid(np.arange(w,e,step),np.arange(s,n,step))
    # Avoid subpixel shore mixed footprints; this is an interior measurement, not a claim about narrow channels.
    inside=sh.contains_xy(g.buffer(-.002),X,Y)
    alt=[z(x,y) for x,y in zip(X[inside],Y[inside])]
    holes=[sh.Polygon(h) for poly in parts for h in poly.interiors]
    dry=0
    for h in holes:
        point=h.representative_point()
        if not wet[round((31.4-point.y)*1200),round((point.x-113.65)*1200)]:dry+=1
    label=p.get('name','两江桥头对应的 OSM 水面')
    record=dict(uid=p['uid'],name=label,parts=len(parts),sourceHoles=len(holes),dryHoleRepresentativesOnDSM=dry,interiorSamples=len(alt),displayPercentiles=None if not alt else np.round(np.percentile(alt,[0,5,50,95,100]),3).tolist())
    records.append(record)
for xy in [(114.283,30.552),(114.294,30.568),(114.285,30.567),(114.301,30.582),(114.4116,30.5531)]:
    rows.append([*xy,round(z(*xy),4)])
(out/'water-check.json').write_text(json.dumps({'zoom':13,'interior_min_setback_degrees':.002,'sample_grid_degrees':.002,'waterObjects':records,'controls_lon_lat_m':rows},ensure_ascii=False,indent=2),encoding='utf8')
print('Water objects',len(records),'interior sample positions',sum(r['interiorSamples'] for r in records))
