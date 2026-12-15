"""Generate whole parcels before tiling, in UTM 50N. Input coordinates are never snapped."""
from pathlib import Path
import csv, gzip, hashlib, json, math, pickle, sys
from collections import Counter, defaultdict
ROOT=Path(__file__).resolve().parents[3]
sys.path.insert(0,str(ROOT/'tmp/citywide-lod1-audit/pylib'))
import numpy as np
import shapely as sh
from shapely.geometry import shape, mapping
from pyproj import Transformer
from PIL import Image
from scipy.ndimage import maximum_filter
A=ROOT/'tmp/city-procedural-assets'
DOC=ROOT/'docs/3d-city-sandbox/city-procedural'
DOC.mkdir(exist_ok=True)
templates=json.loads(Path(__file__).with_name('templates.json').read_bytes())
def project(g,reverse=False):
    return sh.transform(g,(inverse if reverse else forward).transform,interleaved=False)
forward=Transformer.from_crs(4326,32650,always_xy=True)
inverse=Transformer.from_crs(32650,4326,always_xy=True)
def stable(s):return int.from_bytes(hashlib.sha256(s.encode()).digest()[:6],'big')
raw=pickle.loads((A/'extract.pkl').read_bytes())
bounds={k:project(shape(v)) for k,v in json.loads((ROOT/'tmp/terrain-water-audit/districts.json').read_bytes()).items()}
names=list(bounds);districts=sh.STRtree(list(bounds.values()));city=sh.union_all(list(bounds.values()))
sh.prepare(city)
def district(p):return names[int(districts.query(p,predicate='intersects')[0])]
barriers=list(project(raw['barrier']))
from archive_guard import reserved
barriers.extend(project(list(reserved(ROOT).values())))
for f in json.load(gzip.open(ROOT/'tmp/terrain-water-audit/osm.geojson.gz'))['features']:
    g=project(shape(f['geometry']))
    barriers.append(g if g.geom_type.endswith('Polygon') else g.buffer(8))
for f in json.loads((ROOT/'web/src/map/sandbox/landmarks.json').read_bytes()):
    barriers.append(project(sh.Point(*f['anchor'])).buffer(125))
barriers.append(project(sh.LineString([(114.2744,30.5574),(114.292,30.5469)])).buffer(90))
roads=project([r[2] for r in raw['lines']])
barriers.extend(sh.buffer(roads,[r[1] for r in raw['lines']],quad_segs=2))
for f in json.loads((ROOT/'tmp/lod1-first/features.json').read_bytes()):
    for p in sh.get_parts(shape(f['geometry'])):barriers.append(project(sh.Polygon(p.exterior)))
tree=sh.STRtree(barriers)
access=sh.STRtree([g for g,(k,_,__) in zip(roads,raw['lines']) if k not in ('channel','rail','motorway','path','footway','cycleway','steps')])
dem={}
for file in (ROOT/'tmp/terrain-water-audit/dem').glob('*.tif'):
    im=Image.open(file);w,n=im.tag_v2[33922][3:5];dx,dy=im.tag_v2[33550][:2]
    z=np.asarray(im,dtype=float);gy,gx=np.gradient(z,dy*110900,dx*96000)
    bad=(z<-100)|(z>1800)|(~np.isfinite(z))|(np.hypot(gx,gy)>.24)
    dem[round(w),round(n)]=(maximum_filter(bad,size=3),dx,dy)
def gentle(p):
    x,y=inverse.transform(p.x,p.y);w,n=math.floor(x),math.ceil(y)
    if (w,n) not in dem:return False
    bad,dx,dy=dem[w,n];return not bad[min(int((n-y)/dy),bad.shape[0]-1),min(int((x-w)/dx),bad.shape[1]-1)]
files={k:(A/(k+'.ndjson')).open('w',encoding='utf8') for k in ('land','road','real','sim')}
def emit(group,g,attrs):
    feature={'type':'Feature','properties':attrs,'geometry':mapping(g)}
    files[group].write(json.dumps(feature,ensure_ascii=False,separators=(',',':'))+'\n')
for g,(kind,radius,_) in zip(roads,raw['lines']):
    if kind in ('rail','channel','proposed','construction'):continue
    if not city.covers(g):g=g.intersection(city)
    if not g.is_empty and g.geom_type.endswith('LineString'):
        emit('road',project(g,True),dict(w=radius,k=kind))
count=defaultdict(Counter)
for uid,d,t,g in raw['real']:
    emit('real',g,dict(uid=uid,d=d,t=t));count[d]['real']+=1
ledger=list(csv.DictReader((ROOT/'docs/3d-city-sandbox/lod1-2a/id-check.csv').open(encoding='utf-8-sig')))
for r in ledger:
    if r['source_uid']==r['canonical_uid'] and r['canonical_assignment'] in ('R2','2A'):count[r['district']]['existing']+=1
land=sorted([(uid,k,project(g)) for uid,k,g in raw['land']],key=lambda x:(x[2].area,x[0]))
from infill import enclosed_blocks
inferred=enclosed_blocks(raw,project,land)
land.extend(sorted(inferred,key=lambda v:v[0]))
print('Road-enclosed inferred parcels:',len(inferred),flush=True)
landTree=sh.STRtree([r[2] for r in land])
centers=defaultdict(list);gaps=[]
for j,(uid,k,area) in enumerate(land):
    if not city.covers(area):area=area.intersection(city)
    if area.is_empty or area.area<30:continue
    geom=project(area,True)
    if geom.geom_type not in ('Polygon','MultiPolygon'):continue
    emit('land',geom,dict(k=k,inferred=int(uid.startswith('enclosed/'))))
    for partno,part in enumerate(sh.get_parts(area)):
        if part.area<100:continue
        mid=part.representative_point();d=district(mid)
        lx,ly=inverse.transform(mid.x,mid.y)
        centre=(114.235<lx<114.345 and 30.53<ly<30.65)
        typ='works' if k=='industrial' else 'business' if k=='commercial' and centre else 'street' if k=='retail' or (centre and d in ('江汉区','江岸区') and part.area<22000) else 'town' if not centre and part.area<39000 and d in ('江夏区','新洲区','黄陂区','蔡甸区','汉南区','东西湖区') else 'housing'
        seed=stable(uid+':'+str(partno)+':city-v1')
        if uid.startswith('enclosed/') and centre and d in ('江岸区','江汉区'):
            typ='business' if k=='commercial' or (part.area>19000 and seed%6==0) else 'housing' if part.area>31000 else 'street'
        spec=templates[typ];rng=np.random.default_rng(seed)
        corners=np.asarray(part.minimum_rotated_rectangle.exterior.coords);edges=np.diff(corners,axis=0);edge=edges[np.argmax(np.linalg.norm(edges,axis=1))]
        angle=math.atan2(edge[1],edge[0]);rot=np.array([[math.cos(angle),math.sin(angle)],[-math.sin(angle),math.cos(angle)]])
        # Local street direction dominates irregular parcel envelopes.
        near=access.geometries[access.nearest(mid)]
        if mid.distance(near)<90:
            s=near.project(mid);a=near.interpolate(max(0,s-18));b=near.interpolate(min(near.length,s+18))
            if a.distance(b)>8:
                angle=math.atan2(b.y-a.y,b.x-a.x);rot=np.array([[math.cos(angle),math.sin(angle)],[-math.sin(angle),math.cos(angle)]])
        origin=np.array([mid.x,mid.y]);xy=(np.asarray(part.exterior.coords)-origin)@rot.T
        sx,sy=spec['step']
        if uid.startswith('enclosed/'):sx*=1.18;sy*=1.18
        x0,y0=xy.min(axis=0);x1,y1=xy.max(axis=0)
        xx,yy=np.meshgrid(np.arange(math.floor(x0/sx),math.ceil(x1/sx)+1),np.arange(math.floor(y0/sy),math.ceil(y1/sy)+1))
        local=np.stack([xx.ravel()*sx,yy.ravel()*sy],axis=1);n=len(local)
        sizes=np.asarray(spec['size'])*rng.uniform(.79,1.15,(n,2))
        shapes=sh.polygons((local[:,None,:]+np.array([[-.5,-.5],[.5,-.5],[.5,.5],[-.5,.5]])*sizes[:,None,:])@rot+origin)
        keep=np.flatnonzero(sh.contains_properly(part,sh.buffer(shapes,2,quad_segs=1)))
        if len(keep):
            blocked=tree.query(shapes[keep],predicate='dwithin',distance=2)[0]
            keep=np.delete(keep,np.unique(blocked))
        if len(keep):
            # A smaller, more specific land parcel always owns its shared space.
            hits=landTree.query(shapes[keep],predicate='intersects')
            keep=np.delete(keep,np.unique(hits[0,hits[1]<j]))
        if len(keep):
            nearIds=np.unique(access.query(shapes[keep],predicate='dwithin',distance=210)[0])
            keep=keep[nearIds]
        emitted=0
        tint=int(rng.integers(3))
        for i in keep:
            g=shapes[i];p=g.centroid
            if not gentle(p):continue
            nDistrict=district(p)
            ident=f'sim-v1-{uid.replace("/","-")}-{partno}-{i}'
            low,high=spec['levels']
            h=round((low+stable(ident)%(high-low+1))*spec['storey'],1)
            props=dict(uid=ident,d=nDistrict,k=typ,h=h,c=spec['walls'][(tint+(i%7==0))%3],r=spec['roof'])
            emit('sim',project(g,True),props)
            count[nDistrict]['sim']+=1;emitted+=1
            px,py=inverse.transform(p.x,p.y);centers[nDistrict].append((px,py,typ))
        if not emitted:gaps.append([d,uid,round(part.area),round(lx,5),round(ly,5)])
for f in files.values():f.close()
targets={'江岸区':(114.303,30.605),'江汉区':(114.279,30.597),'硚口区':(114.21,30.595),'汉阳区':(114.24,30.545),'武昌区':(114.315,30.553),'洪山区':(114.40,30.49),'青山区':(114.405,30.635),'东西湖区':(114.14,30.626),'汉南区':(114.074,30.315),'蔡甸区':(114.035,30.578),'新洲区':(114.565,30.65),'江夏区':(114.319,30.355),'黄陂区':(114.375,30.876)}
sites=[]
for d,(x,y) in targets.items():
    vals=centers[d]
    if vals:x,y,_=min(vals,key=lambda a:(a[0]-x)**2*.75+(a[1]-y)**2)
    sites.append(dict(name=d,center=[round(x,6),round(y,6)]))
(DOC/'sites.json').write_text(json.dumps(sites,ensure_ascii=False,indent=2),encoding='utf8')
with (DOC/'districts.csv').open('w',encoding='utf-8-sig',newline='') as f:
    w=csv.writer(f);w.writerow(['district','frozen_real','added_real','illustrative','parcels_without_addition'])
    for d in targets:w.writerow([d,*[count[d][k] for k in ('existing','real','sim')],sum(g[0]==d for g in gaps)])
with (DOC/'unfilled.csv').open('w',encoding='utf-8-sig',newline='') as f:
    w=csv.writer(f);w.writerow(['district','land_uid','area_m2','lng','lat']);w.writerows(gaps)
print(count)
