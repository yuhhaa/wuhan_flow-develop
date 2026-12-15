"""Bake a spatially anchored, illustrative finish on the surveyed industrial land-use boundary."""
import csv
import json
import math
from pathlib import Path

import numpy as np
import shapely as sh
from PIL import Image, ImageDraw, ImageFilter
from pyproj import Transformer
from shapely.affinity import translate
from shapely.geometry import LineString, Polygon, mapping, shape
from shapely.ops import transform
from ground_colour import colour

root = Path(__file__).resolve().parents[3]
assets = root / 'tmp/industrial-d2-assets'
docs = root / 'docs/3d-city-sandbox/industrial-d2'
docs.mkdir(parents=True, exist_ok=True)
read = lambda p: json.loads(p.read_bytes())
forward = Transformer.from_crs(4326, 3857, always_xy=True).transform
inverse = Transformer.from_crs(3857, 4326, always_xy=True).transform
scale = 1 / math.cos(math.radians(30.4775))
def metric(feature):
    return transform(forward, shape(feature['geometry']))
raw = read(assets/'source.geojson')['features']
parcel = next(f for f in raw if f['properties']['uid']=='way/189224268')
site = metric(parcel)
domain = site.buffer(48*scale)
water = sh.union_all([metric(f) for f in raw if f['properties']['tags'].get('natural')=='water'])
records = {r['uid']:r for r in csv.DictReader((root/'docs/3d-city-sandbox/lod1-release/buildings.csv').open(encoding='utf-8-sig'))}
buildings = []
for f in read(root/'tmp/lod1-first/features.json'):
    if not sh.intersects(shape(f['geometry']),transform(inverse,domain).envelope):continue
    g=metric(f)
    if domain.intersects(g):
        buildings.append((f['id'],g,records[f['id']]))
solid = sh.union_all([g for _,g,_ in buildings])
courts = sh.union_all([Polygon(r) for _,g,_ in buildings for p in sh.get_parts(g) for r in p.interiors])
blocked = sh.union_all([solid,courts,water])
left,bottom,right,top = domain.bounds
width=1408
resolution=(right-left)/width
height=math.ceil((top-bottom)/resolution)
bottom=top-height*resolution
corners=[inverse(x,y) for x,y in [(left,top),(right,top),(right,bottom),(left,bottom)]]
def mask(geom):
    result=Image.new('L',(width,height))
    draw=ImageDraw.Draw(result)
    def points(ring):
        return [((x-left)/resolution,(top-y)/resolution) for x,y in ring.coords]
    for poly in sh.get_parts(geom):
        if poly.geom_type!='Polygon':continue
        draw.polygon(points(poly.exterior),fill=255)
        for hole in poly.interiors:draw.polygon(points(hole),fill=0)
    return result
rng=np.random.default_rng(189224268)
def noise(metres):
    step=metres*scale/resolution
    sample=rng.normal(128,40,(max(3,math.ceil(height/step)),max(3,math.ceil(width/step))))
    image=Image.fromarray(np.uint8(np.clip(sample,0,255))).resize((width,height),Image.Resampling.BICUBIC)
    return (np.asarray(image,dtype='float32')-128)/40
inside=np.asarray(mask(site).filter(ImageFilter.GaussianBlur(1.2)),dtype='float32')/255
# Two material responses and multiscale grain. Luminance fluctuations encode no land-cover classes.
wear=noise(69)*3.8+noise(13)*2.5+noise(3)*1.9+noise(.7)*1.15
observed,colour_log=colour(assets,buildings,(left,top,resolution),(width,height))
weight=.83*inside[:,:,None]+.63*(1-inside[:,:,None])
neutral=np.array([91,94,88])+inside[:,:,None]*np.array([11,10,9])
colors=np.uint8(np.clip(observed*weight+neutral*(1-weight)+wear[:,:,None]*.42,0,255))
alpha=mask(site.buffer(15*scale)).filter(ImageFilter.GaussianBlur(10*scale/resolution))
alpha=np.asarray(alpha).copy();alpha[np.asarray(mask(water))>0]=0
image=Image.fromarray(colors);image.putalpha(Image.fromarray(alpha))
image.save(assets/'ground.webp',quality=90,method=6)
features=[]; road_log=[]
def add(geometry,**properties):
    if geometry.is_empty:return
    g=transform(inverse,geometry)
    features.append(dict(type='Feature',properties=properties,geometry=mapping(g)))
for f in raw:
    t=f['properties']['tags'];g=metric(f);uid=f['properties']['uid']
    if g.geom_type!='LineString' or t.get('layer','0')!='0' or t.get('bridge') or t.get('tunnel'):continue
    road=t.get('highway');rail=t.get('railway')=='rail'
    if not road and not rail:continue
    line=g.intersection(site.buffer(30*scale))
    if line.is_empty:continue
    w=float(t.get('width') or (3.1*int(t['lanes']) if t.get('lanes','').isdigit() else 3.5 if rail else 4.5))
    surface=line.buffer(w*scale/2,cap_style='flat')
    intrusion=surface.intersection(blocked).area/(scale**2)
    road_log.append(dict(uid=uid,kind=road or 'rail',name=t.get('name'),metres=line.length/scale,
        width_m=w,width_source='tag' if t.get('width') else 'display estimate',clipped_m2=intrusion))
    for kind,pad in [('edge',.48),('pavement',0)]:
        add(line.buffer((w/2+pad)*scale,cap_style='flat').difference(blocked),kind=('rail-' if rail else '')+kind,uid=uid)
    if rail or (t.get('oneway')=='yes' and t.get('lanes')=='2'):
        for piece in sh.get_parts(line.difference(blocked.buffer(.8*scale))):
            if piece.geom_type=='LineString':add(piece,kind='rails' if rail else 'lane',uid=uid)
# Each stepped band has its own opacity. Union at each distance before differencing avoids double darkening.
covered=sh.GeometryCollection()
castings=[]
for uid,g,r in buildings:
    if float(r['base'])>0 or r['review']:continue
    h=float(r['h']);dx=h*scale/math.tan(math.radians(40))/math.sqrt(2)
    swept=[g,translate(g,dx,-dx)]
    for p in sh.get_parts(g):
        for ring in [p.exterior,*p.interiors]:
            for a,b in zip(ring.coords,list(ring.coords)[1:]):
                swept.append(Polygon([a,b,(b[0]+dx,b[1]-dx),(a[0]+dx,a[1]-dx)]))
    cast=sh.union_all(swept)
    castings.append((uid,g,cast,r))
# Clip neighbouring ownership and protect footprints, passages, water and courtyards.
for band,radius,opacity in [('foot',.65,.48),('contact',1.5,.38),('cast',-.5,.31),('soft',.25,.24),('penumbra',1,.15),('outer',1.9,.065)]:
    batch=[]
    for uid,g,cast,r in castings:
        target=(g if band in ['foot','contact'] else cast).buffer(radius*scale,quad_segs=3)
        visible=target.intersection(domain).difference(blocked).difference(covered)
        if not visible.is_empty:
            add(visible.simplify(.07*scale),kind='shade',uid=uid,alpha=opacity,h=float(r['h']),district=r['district'],use=r['use'])
            covered=covered.union(visible)

(assets/'surfaces.geojson').write_text(json.dumps(dict(type='FeatureCollection',features=features),separators=(',',':')),encoding='utf8')
(assets/'extent.json').write_text(json.dumps(corners))
(docs/'sources.json').write_text(json.dumps(dict(parcel=parcel['properties'],area_m2=site.area/scale**2,
   corners=corners,image=[width,height],pixel_m=resolution/scale,buildings=[dict(uid=k,h=r['h'],base=r['base'],heightSource=r['src']) for k,g,r in buildings],
   roads=road_log,optical=colour_log,vectorFeatures=len(features),sunAzimuth=315,sunElevation=40,licence='OSM contributors, ODbL 1.0',snapshot='Hubei 2026-12-01',seed=189224268),ensure_ascii=False,indent=2),encoding='utf8')
targets=json.loads((root/'docs/3d-city-sandbox/industrial-lod2/parts.json').read_bytes())['buildings']
palette={t['uid']:colour_log['roofColour'][t['uid']]['display'] for t in targets}
Path(__file__).with_name('palette.json').write_text(json.dumps(palette,indent=2)+'\n')
print('parcel area',site.area/scale**2,'buildings',len(buildings),'road segments',len(road_log),'features',len(features),'corners',corners)
