"""Batched roof and facade accents inside selected source polygons; no surveyed detail implied."""
import csv,json,math,struct
from pathlib import Path
import numpy as np
import shapely as sh
from shapely.geometry import shape,box,LineString
from shapely.affinity import affine_transform
from pyproj import Transformer
R=Path(__file__).resolve().parents[3];out=R/'tmp/landform-assets/detail';out.mkdir(parents=True,exist_ok=True)
docs=R/'docs/3d-city-sandbox/landform-pilot'
attrs={r['uid']:r for file in ['lod1-release/buildings.csv','lod1-2a/2a-objects.csv'] for r in csv.DictReader((docs.parent/file).open(encoding='utf-8-sig'))}
fs=[f for group in ['lod1-first','lod1-2a-input'] for f in json.loads((R/'tmp'/group/'features.json').read_bytes())]
sites=json.loads((R/'web/src/map/nature/landformSites.json').read_bytes())
colors={'industrial':'929d99','office':'a3afb1','public':'bcac97','commercial':'ad9c8b','residential':'ad9980','unknown':'a4a197'}
def rgb(code):
 c=np.array(list(bytes.fromhex(code)))/255
 return np.where(c<=.04045,c/12.92,((c+.055)/1.055)**2.4)
rows=[]
for site in [s for s in sites if s['key']!='moshan']:
 key=site['key'];cx,cy=site['cameras'][2][:2];limit=box(cx-.005,cy-.004,cx+.005,cy+.004)
 project=Transformer.from_crs(4326,3857,always_xy=True).transform
 # MercatorCoordinate uses the IUGG mean radius; EPSG:3857 uses the WGS84 semimajor axis.
 X,Y=project(cx,cy);sc=math.cos(math.radians(cy))*6371008.8/6378137
 pos=[];col=[];normal=[]
 def triangle(points,color):
  a=np.asarray(points,dtype=float);n=np.cross(a[1]-a[0],a[2]-a[0]);m=np.linalg.norm(n)
  if m<1e-8:return
  pos.extend(points);col.extend([rgb(color)]*3);normal.extend([n/m]*3)
 def surface(geom,height,color):
  for poly in sh.get_parts(geom):
   if poly.geom_type!='Polygon' or poly.area<.03:continue
   for tri in sh.get_parts(sh.constrained_delaunay_triangles(poly)):
    pts=[(x,height,-y) for x,y in list(tri.exterior.coords)[:3]]
    if np.cross(np.subtract(pts[1],pts[0]),np.subtract(pts[2],pts[0]))[1]<0:pts.reverse()
    triangle(pts,color)
 for f in fs:
  g=shape(f['geometry'])
  if not limit.covers(g) or f.get('review') or f.get('owner')=='legacy':continue
  a=attrs[f['id']];kind=a['kind'];h=float(a['h']);start=len(pos)
  if a.get('roof') and a['roof'] not in ['flat','yes']:continue
  for part in sh.get_parts(g):
   p=affine_transform(sh.transform(part,project,interleaved=False),[sc,0,0,sc,-X*sc,-Y*sc])
   if p.area<75:continue
   # A thin visual cap (centimetre depth bias) follows all exterior and courtyard edges.
   surface(p.buffer(-.22,join_style='mitre'),h+.025,colors.get(kind,colors['unknown']))
   rim=p.buffer(-.3,join_style='mitre').difference(p.buffer(-.7,join_style='mitre'))
   surface(rim,h+.05,'bcb7a6')
   if kind=='industrial' and p.area>=800:
    rec=list(p.minimum_rotated_rectangle.exterior.coords)
    vx,vy=max([(b[0]-a[0],b[1]-a[1]) for a,b in zip(rec,rec[1:])],key=lambda t:math.hypot(*t))
    length=math.hypot(vx,vy);u,v=vx/length,vy/length;ox,oy=p.centroid.coords[0];inner=p.buffer(-2)
    for k in range(-math.ceil(length/10),math.ceil(length/10)+1):
     x,y=ox-v*k*10,oy+u*k*10
     band=LineString([(x-u*length,y-v*length),(x+u*length,y+v*length)]).buffer(.32,cap_style='flat')
     surface(inner.intersection(band),h+.065,'b5bcb6')
   # Window ribbons on long, straight outside faces. Preserve the base and leave courtyards open.
   if kind in ('commercial','office','public','residential') and h>=7:
    edges=list(p.exterior.coords)
    for (x,y),(u,v) in zip(edges,edges[1:]):
     length=math.hypot(u-x,v-y)
     if length<10:continue
     for level in np.arange(float(a['base'] or 0)+2.7,h-1,3.4):
      for k in range(int(length//4)):
       f1=(k*4+1)/length;f2=(k*4+3)/length
       a1=(x+(u-x)*f1,y+(v-y)*f1);a2=(x+(u-x)*f2,y+(v-y)*f2)
       pts=[(a1[0],level,-a1[1]),(a2[0],level,-a2[1]),(a2[0],level+.8,-a2[1]),(a1[0],level+.8,-a1[1])]
       triangle(pts[:3],'768382');triangle([pts[0],pts[2],pts[3]],'768382')
  if len(pos)>start:rows.append([key,f['id'],kind,h,a['src'],(len(pos)-start)//3])
 arrays=[np.array(x,dtype='<f4') for x in (pos,normal,col)];assert len(pos)>0
 views=[];access=[];buf=b''
 for arr in arrays:
  b=arr.tobytes();views.append(dict(buffer=0,byteOffset=len(buf),byteLength=len(b),target=34962));buf+=b
  access.append(dict(bufferView=len(views)-1,componentType=5126,count=len(arr),type='VEC3',min=arr.min(0).tolist(),max=arr.max(0).tolist()))
 gltf=dict(asset={'version':'2.0','generator':'WUHAN FLOW landform pilot'},scene=0,scenes=[{'nodes':[0]}],nodes=[{'mesh':0}],buffers=[dict(byteLength=len(buf))],bufferViews=views,accessors=access,materials=[{'doubleSided':True,'pbrMetallicRoughness':{'metallicFactor':0,'roughnessFactor':.94}}],meshes=[{'primitives':[{'attributes':{'POSITION':0,'NORMAL':1,'COLOR_0':2},'material':0}]}])
 raw=json.dumps(gltf,separators=(',',':')).encode();raw+=b' '*(-len(raw)%4)
 (out/(key+'.glb')).write_bytes(struct.pack('<4sIII4s',b'glTF',2,28+len(raw)+len(buf),len(raw),b'JSON')+raw+struct.pack('<I4s',len(buf),b'BIN\0')+buf)
 print(key,len(pos)//3,'triangles')
with (docs/'detail-faces.csv').open('w',newline='') as f:
 w=csv.writer(f);w.writerow(['site','uid','kind','height_m','height_source','detail_triangles']);w.writerows(rows)
