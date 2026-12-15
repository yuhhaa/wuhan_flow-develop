"""Independent intersection, clearance, island and DEM edge checks. Measurement CRS UTM 50N."""
import csv,json,math
from collections import Counter
from pathlib import Path
import numpy as np
import shapely as sh
from shapely.geometry import shape,box,Point,Polygon
from PIL import Image
from coverage import R,D,load,metric,save
fs,nature,attrs=load();regions=json.loads((R/'web/src/map/nature/landformSites.json').read_bytes())
roads=json.loads((R/'tmp/lod1-release-r2/geo/citywide-roads.geojson').read_bytes())['features']
crownDir=R/'tmp/nature-p1-r1/geo/nature/20261210-r1/trees'
wood=[metric(shape(f['geometry'])) for f in nature if f['properties']['class']=='wood'];woods=sh.STRtree(wood)
waters=[f for f in nature if f['properties']['class']=='water' and f['properties'].get('landuse')!='basin' and f['properties'].get('intermittent','no')=='no' and f['properties'].get('seasonal','no')=='no']
wt=sh.STRtree([metric(shape(f['geometry'])) for f in waters])
rg=[metric(shape(f['geometry'])) for f in roads];rt=sh.STRtree(rg)
bg=[metric(shape(f['geometry'])) for f in fs];bt=sh.STRtree(bg)
quality=[];conflicts=[];seen=set()
for site in regions:
 key=site['key'];window=metric(box(*site['bounds']));idx=bt.query(window,predicate='intersects');tot=Counter()
 def flag(kind,uid,other,amount,unit,tag=''):
  row=(key,kind,uid,other)
  if row not in seen:seen.add(row);conflicts.append(dict(site=key,issue=kind,id=uid,other=other,amount=round(amount,2),unit=unit,structure_tags=tag))
  tot[kind]+=1
 for i in idx:
  g=bg[i];f=fs[i]
  for j in bt.query(g,predicate='intersects'):
   if j<=i:continue
   area=g.intersection(bg[j]).area
   if area>=1:flag('building-building',f['id'],fs[j]['id'],area,'m2')
  for j in wt.query(g,predicate='intersects'):
   area=g.intersection(wt.geometries[j]).area
   if area>=1:flag('building-water',f['id'],waters[j]['properties']['uid'],area,'m2')
  for j in rt.query(g,predicate='crosses'):
   length=g.intersection(rg[j]).length
   if length>=1:
    p=roads[j]['properties'];flag('road-building',f['id'],p.get('id',p.get('osm_id',str(j))),length,'m',str({k:p[k] for k in ['bridge','layer','tunnel'] if k in p}))
 instances=0;inside=0;bad=0
 for zdir in (crownDir/'14').iterdir():
  x=int(zdir.name);west=x/16384*360-180;east=(x+1)/16384*360-180
  if west>site['bounds'][2] or east<site['bounds'][0]:continue
  for file in zdir.glob('*.json'):
   pts=json.loads(file.read_bytes());pts=[(x,y) for x,y,_ in pts if box(*site['bounds']).covers(Point(x,y))]
   if not pts:continue
   points=metric(sh.multipoints(pts));pa=sh.get_parts(points);instances+=len(pa)
   inside+=len(set(woods.query(pa,predicate='within')[0]))
   blocked=set(wt.query(pa,predicate='intersects')[0])|set(bt.query(pa,predicate='intersects')[0])|set(rt.query(pa,predicate='dwithin',distance=5)[0]);bad+=len(blocked)
 quality.append(dict(site=key,building_inputs=len(idx),known_industrial=sum(attrs[fs[i]['id']]['kind']=='industrial' for i in idx),**{k:tot[k] for k in ['building-building','building-water','road-building']},crown_points=instances,in_recorded_woods=inside,inside_water_building_or_5m_road=bad))
save('spatial-summary.csv',quality);save('spatial-flags.csv',conflicts)
# Inspect the actual encoded PNGs, including both sides of shared edges and dry/wet probes.
tiles={}
for f in (R/'tmp/landform-assets/dem').rglob('*.png'):
 a=np.asarray(Image.open(f)).astype(float);tiles[(int(f.parts[-3]),int(f.parts[-2]),int(f.stem))]=a[:,:,0]*256+a[:,:,1]+a[:,:,2]/256-32768
edges=[]
for (z,x,y),a in tiles.items():
 for side,other in [('east',(z,x+1,y)),('south',(z,x,y+1))]:
  if other not in tiles:continue
  b=tiles[other];l,r=(a[:,-1],b[:,0]) if side=='east' else (a[-1],b[0])
  edges.append(dict(z=z,x=x,y=y,side=side,adjacent_post_max_m=float(np.max(abs(l-r)))))
save('dem-edges.csv',edges)
lakes=[]
for f in waters:
 p=f['properties']
 if p.get('name') not in ('东湖','沙湖','南湖','汤逊湖','墨水湖','长江','汉江') and p['uid']!='relation/14069780':continue
 for poly in sh.get_parts(shape(f['geometry'])):
  for hole in poly.interiors:
   rep=metric(Polygon(hole).representative_point());hits=wt.query(rep,predicate='within')
   lakes.append(dict(body=p.get('name','长江桥江段'),uid=p['uid'],other_water_cover=len(hits),other_ids=' '.join(waters[j]['properties']['uid'] for j in hits)))
if lakes:save('island-probes.csv',lakes)
print(quality,len(conflicts),len(lakes),edges)
