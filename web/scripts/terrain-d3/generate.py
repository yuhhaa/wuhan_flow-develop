"""Build common-datum display terrain, draped land cover and display-only bridge profiles."""
from pathlib import Path
import csv, gzip, hashlib, json, math, sys
from collections import defaultdict
ROOT=Path(__file__).resolve().parents[3]
sys.path.insert(0,str(ROOT/'tmp/citywide-lod1-audit/pylib'))
import numpy as np
from PIL import Image,ImageDraw
from scipy.ndimage import gaussian_filter,median_filter,map_coordinates,distance_transform_edt,maximum_filter,minimum_filter
import shapely as sh
from shapely.geometry import shape,box
import osmium
A=ROOT/'tmp/terrain-d3-assets-v2';D=ROOT/'docs/3d-city-sandbox/terrain-d3';S=ROOT/'tmp/terrain-water-audit'
A.mkdir(exist_ok=True);D.mkdir(exist_ok=True)
read=lambda p:json.loads(p.read_bytes())
def write(p,data):
    p.parent.mkdir(parents=True,exist_ok=True);p.write_text(json.dumps(data,ensure_ascii=False,separators=(',',':')),encoding='utf8')
# Posts lie on integer multiples of three arcseconds (GeoTIFF RasterPixelIsPoint).
N=1200;west=113.65;north=31.40;H=1764;W=1776
raw=np.full((H,W),np.nan,'f4')
for meta in read(ROOT/'docs/3d-city-sandbox/terrain-water-audit/dem-files.json'):
    f=S/'dem'/meta['url'].split('/')[-1];assert hashlib.sha256(f.read_bytes()).hexdigest()==meta['sha256']
    y,x=meta['cell']
    with Image.open(f) as im:
        assert im.size==(N,N) and im.tag_v2[33922][3:5]==(x,y+1)
        assert abs(im.tag_v2[33550][0]-1/N)<1e-12
        a=np.array(im);a[(a==float(im.tag_v2.get(42113,-32767)))|(a==-32767)]=np.nan
    i,j=round((north-y-1)*N),round((x-west)*N)
    i0,j0=max(0,i),max(0,j);i1,j1=min(H,i+N),min(W,j+N)
    raw[i0:i1,j0:j1]=a[i0-i:i1-i,j0-j:j1-j]
def mask(geom):
    x0,y0,x1,y1=geom.bounds
    j0,i0=max(0,math.floor((x0-west)*N)-1),max(0,math.floor((north-y1)*N)-1)
    j1,i1=min(W,math.ceil((x1-west)*N)+2),min(H,math.ceil((north-y0)*N)+2)
    if j1<=j0 or i1<=i0:return None
    im=Image.new('1',(j1-j0,i1-i0));draw=ImageDraw.Draw(im)
    def ring(r):return [(round((x-west)*N-j0),round((north-y)*N-i0)) for x,y in r.coords]
    for poly in sh.get_parts(geom):
        if poly.geom_type!='Polygon':continue
        draw.polygon(ring(poly.exterior),fill=1)
        for hole in poly.interiors:draw.polygon(ring(hole),fill=0)
    return (slice(i0,i1),slice(j0,j1)),np.asarray(im)
def setmask(out,g,value):
    m=mask(g)
    if m:sl,inside=m;out[sl][inside]=value
district={k:shape(v) for k,v in read(S/'districts.json').items()}
city=sh.union_all(list(district.values()));land=np.zeros(raw.shape,bool);setmask(land,city,True)
valid=np.isfinite(raw);missing=int((land&~valid).sum())
nearest=distance_transform_edt(~valid,return_indices=True,return_distances=False)
filled=raw[tuple(nearest)]; urban=np.zeros(raw.shape,bool)
for line in (ROOT/'tmp/city-procedural-assets/land.ndjson').open(encoding='utf8'):
    f=json.loads(line);setmask(urban,shape(f['geometry']),True)
# Broader urban median suppresses canopy/roof spikes. Merge into ridge-preserving rural surface.
med=median_filter(filled,size=3);urban_ref=median_filter(filled,size=7)
weight=gaussian_filter(urban.astype('f4'),1.5)
base=gaussian_filter(np.minimum(filled,med+4)*(1-weight)+np.minimum(med,urban_ref+1.5)*weight,.63)
fs=json.load(gzip.open(S/'osm.geojson.gz'))['features']
water=[f for f in fs if f['properties']['class']=='water' and not f['properties'].get('variable') and f['geometry']['type'] in ('MultiPolygon','Polygon')]
wet=np.zeros(raw.shape,bool);levels=np.zeros_like(raw)
river_sl=(slice(round((north-30.56)*N),round((north-30.545)*N)),slice(round((114.277-west)*N),round((114.289-west)*N)))
river_mask=np.zeros(raw.shape,bool)
for f in water:
    if f['properties'].get('water')=='river':setmask(river_mask,shape(f['geometry']),True)
datum=float(np.median(raw[river_sl][river_mask[river_sl]&valid[river_sl]]))
assert np.isfinite(datum)
water_records=[]
# Larger mapped water bodies own their interior when a second, smaller area overlaps.
# The mask keeps each original multipolygon hole, so separate basins on islands survive.
for f in sorted(water,key=lambda f:shape(f['geometry']).area):
    g=shape(f['geometry']);m=mask(g)
    if not m:continue
    sl,inside=m;posts=inside&valid[sl]
    if not posts.any():continue
    value=float(np.median(raw[sl][posts]))
    if f['properties'].get('water')=='river' and (f['properties'].get('name') in ('长江','汉江') or g.intersects(box(114.28,30.55,114.284,30.553))):value=datum
    wet[sl][inside]=True;levels[sl][inside]=value
    if f['properties'].get('name') in ('东湖','汤逊湖','汉江','长江'):water_records.append([f['properties']['uid'],f['properties']['name'],value])
dist,near=distance_transform_edt(~wet,sampling=(92.6,79.6),return_indices=True)
t=np.clip(dist/150,0,1);blend=t*t*(3-2*t)
height=(base*blend+levels[tuple(near)]*(1-blend)-datum).astype('f4')
# Natural low-relief plains retain a level approximation. Transition continuously to full amplitude.
def smooth(v):v=np.clip(v,0,1);return v*v*(3-2*v)
height*=smooth(abs(height)/7)
inside_dist=distance_transform_edt(land,sampling=(92.6,79.6))
height*=smooth(inside_dist/320);height[~valid]=0
farms=np.zeros_like(wet);fac=osmium.geom.WKBFactory()
for feat in osmium.FileProcessor(ROOT/'tmp/citywide-lod1-audit/ranges/hubei-261201.osm.pbf').with_areas(osmium.filter.KeyFilter('landuse')).with_filter(osmium.filter.EntityFilter(osmium.osm.AREA)):
    if feat.tags.get('landuse') not in ('farmland','orchard','allotments'):continue
    try:g=sh.from_wkb(fac.create_multipolygon(feat))
    except RuntimeError:continue
    if city.intersects(g):setmask(farms,g,True)
dy,dx=np.gradient(height);el=np.radians(40)
u=np.cos(el)/math.sqrt(2);east=dx/79.6;south=dy/92.6
light=(np.sin(el)+u*east+u*south)/np.sqrt(1+east**2+south**2)-np.sin(el)
def xy(lon,lat,z):
    return int((lon+180)/360*2**z),int((1-np.arcsinh(np.tan(np.radians(lat)))/np.pi)*2**(z-1))
def axes(tx,ty,z,pixels):
    a=(np.arange(pixels)+.5)/pixels
    return np.meshgrid((tx+a)/2**z*360-180,np.degrees(np.arctan(np.sinh(np.pi*(1-2*(ty+a)/2**z)))))
def sample(field,x,y,order=1):
    return map_coordinates(field,[(north-y)*N,(x-west)*N],order=order,mode='nearest',prefilter=False)
def save(file,pixels):
    file.parent.mkdir(parents=True,exist_ok=True);Image.fromarray(pixels).save(file)
save(A/'flat.png',np.tile(np.array([128,0,0],dtype='uint8'),(128,128,1)))
save(A/'empty.png',np.zeros((256,256,4),dtype='uint8'))
keys={'dem':[],'surface':[]};active={};w,s,e,n=city.bounds
for z in range(7,14):
    x0,y0=xy(w,n,z);x1,y1=xy(e,s,z)
    for x in range(x0,x1+1):
        for y in range(y0,y1+1):
            X,Y=axes(x,y,z,128);key=f'{z}/{x}/{y}'
            if not city.intersects(box(X.min()-.003,Y.min()-.003,X.max()+.003,Y.max()+.003)):continue
            if z>=9:
                v=sample(height,X,Y);encoded=np.rint((32768+v)*256).astype(np.uint32)
                save(A/'dem'/(key+'.png'),np.stack((encoded>>16,(encoded>>8)&255,encoded&255),axis=-1).astype('uint8'))
                keys['dem'].append(key)
                if z==12:active[f'{x}/{y}']=[round(float(v.max()-v.min()),1),round(float(v.max()),1)]
            if z<=12:
                X,Y=axes(x,y,z,256);shade=sample(light,X,Y);fld=sample(farms.astype('uint8'),X,Y,0)
                rgb=np.array([55,68,69])+fld[:,:,None]*np.array([24,19,-4])+shade[:,:,None]*173
                alpha=sample(land.astype('uint8'),X,Y,0)*255
                save(A/'surface'/(key+'.png'),np.dstack((np.clip(rgb,0,255).astype('uint8'),alpha)));keys['surface'].append(key)
write(A/'keys.json',keys)
write(ROOT/'web/scripts/terrain-d3/relief-index.json',active)
np.savez_compressed(A/'fields.npz',raw=raw,display=height,wet=wet)
# Select a real summit outside the old two preset bounds in the north-east.
xx,yy=np.meshgrid(west+np.arange(W)/N,north-np.arange(H)/N)
sl,interior=mask(district['新洲区'].buffer(-.023));sel=np.zeros_like(land);sel[sl]=interior;sel&=xx>114.8
iy,ix=np.unravel_index(np.argmax(np.where(sel,height,-1e9)),height.shape)
sites={'两江桥头':[114.284,30.552,15.15,58,-38],'东湖磨山':[114.4116,30.5531,14.68,58,-30],
'木兰山外延':[114.380,31.069,13.2,60,36],'东北山脊':[round(float(xx[iy,ix]),6),round(float(yy[iy,ix]),6),13.9,55,-117],'沌口平原':[114.1796,30.4787,15.85,53,-38]}
write(ROOT/'web/scripts/terrain-d3/sites.json',sites)
with (D/'districts.csv').open('w',encoding='utf-8-sig',newline='') as f:
    out=csv.writer(f);out.writerow(['district','source_posts','missing','display_min_m','display_max_m','active_terrain_posts_z15','planar_posts_z15'])
    for name,g in district.items():
        sl,region=mask(g);ok=region&valid[sl];v=height[sl][ok]
        ox=np.floor((xx[sl][ok]+180)/360*4096).astype(int);oy=np.floor((1-np.arcsinh(np.tan(np.radians(yy[sl][ok])))/np.pi)*2048).astype(int)
        indices,ct=np.unique(ox*4096+oy,return_counts=True);act=sum(int(num) for key,num in zip(indices,ct) if active.get(f'{key//4096}/{key%4096}',[0])[0]>=23)
        out.writerow([name,int(region.sum()),int((region&~valid[sl]).sum()),round(float(v.min()),2),round(float(v.max()),2),act,len(v)-act])
write(D/'field.json',dict(reference_egm2008_m=datum,source_spacing_arcsec=3,nodata_inside=missing,urban_posts=int((urban&land).sum()),water_posts=int((wet&land).sum()),farmland_posts=int((farms&land).sum()),water_levels=water_records,tiles={k:len(v) for k,v in keys.items()},outside_preset=sites['东北山脊'],peak_m=float(height[iy,ix]),exaggeration=1))
print(sites,datum,{k:len(v) for k,v in keys.items()},flush=True)
