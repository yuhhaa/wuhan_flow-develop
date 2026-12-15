"""Independently decode delivered GLB indices; compare roofs to immutable GIS sources."""
from pathlib import Path
import csv,gzip,hashlib,json,math,struct
import numpy as np
import shapely as sh
from shapely.geometry import shape,Polygon
from shapely.affinity import affine_transform
from pyproj import Transformer
from generate import structure

root=Path(__file__).resolve().parents[3];doc=root/'docs/3d-city-sandbox/industrial-lod2'
read=lambda p:json.loads(p.read_bytes())
manifest=read(doc/'parts.json');anchor=manifest['anchor']
raw=(root/'tmp/industrial-d1-assets/factories.glb').read_bytes()
assert gzip.decompress((root/'tmp/industrial-d1-assets/factories.glb.gz').read_bytes())==raw
length=struct.unpack_from('<I',raw,12)[0];g=json.loads(raw[20:20+length]);data=raw[28+length:]
def array(index):
 a=g['accessors'][index];v=g['bufferViews'][a['bufferView']]
 nc={'VEC3':3,'VEC2':2,'SCALAR':1}[a['type']]
 return np.frombuffer(data,dtype={5126:'<f4',5123:'<u2'}[a['componentType']],count=a['count']*nc,offset=v.get('byteOffset',0)).reshape(-1,nc)
project=Transformer.from_crs(4326,3857,always_xy=True).transform
X,Y=project(*anchor);s=math.cos(math.radians(anchor[1]))*6371008.8/6378137
def local(geom):return affine_transform(sh.transform(geom,project,interleaved=False),[s,0,0,s,-X*s,-Y*s])
fs={f['id']:f for folder in ['lod1-first','lod1-2a-input'] for f in read(root/'tmp'/folder/'features.json')}
with gzip.open(root/'tmp/terrain-water-audit/osm.geojson.gz') as file:nature=json.load(file)['features']
roads=read(root/'tmp/lod1-release-r2/geo/citywide-roads.geojson')['features']
keys={p['uid'] for p in manifest['buildings']}
assert keys=={'way/615187815','way/615187816','way/615187822'}
region=sh.union_all([shape(fs[uid]['geometry']) for uid in keys]).envelope.buffer(.001)
def nearby(features):
 return [local(sg) for f in features if region.intersects(sg:=shape(f['geometry']))]
others=nearby([v for k,v in fs.items() if k not in keys])
water=nearby([f for f in nature if f['properties']['class']=='water'])
lines=nearby(roads)
results=[];memory=0
for node,p in zip(g['nodes'],manifest['buildings']):
 uid=p['uid'];src=local(shape(fs[uid]['geometry']));prim=g['meshes'][node['mesh']]['primitives'][0]
 assert node['extras']['uid']==uid and fs[uid]['tags']['building']=='industrial' and float(fs[uid]['tags']['height'])==p['height']
 pos=array(prim['attributes']['POSITION']);idx=array(prim['indices']).ravel()
 memory+=sum(array(i).nbytes for i in prim['attributes'].values())+idx.nbytes
 assert idx.max()<len(pos) and len(np.unique(idx))==len(pos)
 assert pos[:,1].min()==0 and pos[:,1].max()==p['height']
 roof=p['ranges'][0];tris=pos[idx[:roof['index_count']]].reshape(-1,3,3)
 shapes=[Polygon([(x,-z) for x,_,z in face]) for face in tris]
 cover=sh.union_all([t for t in shapes if t.area>1e-8])
 delta=cover.symmetric_difference(src).area;outside=cover.difference(src.buffer(.0001)).area
 assert delta<.05 and outside<1e-8
 assert src.buffer(.0001).covers(sh.multipoints(pos[:,[0,2]]*[1,-1]))
 def overlap(polys):return sum(cover.intersection(v).area for v in polys)
 road_m=sum(cover.intersection(v).length for v in lines)
 assert overlap(others)<.01 and overlap(water)<.01 and road_m<.01
 walls=pos[idx[roof['index_count']:]]
 inset=max(src.boundary.distance(sh.Point(x,-z)) for x,y,z in walls)
 results.append(dict(uid=uid,registered_m=p['height'],actual_y_range=[float(pos[:,1].min()),float(pos[:,1].max())],roof_seam_depth_m=round(float(p['height']-max(v for v in np.unique(pos[:,1]) if v<p['height']-.01)),3),max_wall_inset_m=round(inset,3),area_symmetric_diff_m2=delta,outside_0_1mm_m2=outside,other_buildings_m2=overlap(others),water_m2=overlap(water),road_crossing_m=road_m,unique_vertices=len(pos),indices=len(idx),triangles=len(idx)//3))
# Independent regression shape cannot add fabricated footprint data to the shipped pack.
fixture=Polygon([(0,0),(40,0),(40,12),(27,12),(27,26),(0,26)],holes=[[(3,3),(3,6),(8,6),(8,3)]])
surf,rs,_,_=structure(fixture,8,37)
v=np.array(surf.vertices);ids=surf.indices[:rs[0]['index_count']]
parts=[Polygon([(x,-z) for x,y,z in f]) for f in v[np.array(ids),:3].reshape(-1,3,3)]
assert sh.union_all([p for p in parts if p.area>1e-8]).symmetric_difference(fixture).area<.001
assert sum(p['triangles'] for p in results)<=50000 and memory+32<1048576
summary=dict(buildings=results,concave_courtyard_fixture='pass',buffer_bytes=memory,atlas_rgba8_bytes=32,extra_draw_calls_max=3,atlas_sampler='NEAREST/no mipmap',sha256=hashlib.sha256(raw).hexdigest())
(doc/'geometry.json').write_text(json.dumps(summary,indent=2))
print(json.dumps(summary))
