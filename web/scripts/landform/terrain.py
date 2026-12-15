"""Derive bounded terrain relative to the local DSM reference. All pixels sample one lattice."""
import csv, hashlib, json, gzip, math
from pathlib import Path
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter, map_coordinates, distance_transform_edt
from scipy.interpolate import LinearNDInterpolator
import shapely as sh
from shapely.geometry import shape, box
R=Path(__file__).resolve().parents[3]
D=R/'docs/3d-city-sandbox/landform-pilot'
P=R/'tmp/landform-assets'
S=R/'tmp/terrain-water-audit'
def read(p): return json.loads(p.read_bytes())
def xyz(x,y,z):return (int((x+180)/360*2**z),int((1-math.asinh(math.tan(math.radians(y)))/math.pi)*2**(z-1)))
def lat(ty,n):return np.degrees(np.arctan(np.sinh(np.pi*(1-2*ty/n))))
def span(bounds,z):
 w,s,e,n=bounds
 l,t=xyz(w,n,z);r,b=xyz(e,s,z)
 return ((x,y) for x in range(l,r+1) for y in range(t,b+1))
def smooth(a):
 a=np.clip(a,0,1);return a*a*(3-2*a)
def axes(x,y,z,size):
 axis=(np.arange(size)+.5)/size
 return np.meshgrid((x+axis)/2**z*360-180,lat(y+axis,2**z))
def save(path,a):
 path.parent.mkdir(parents=True,exist_ok=True);Image.fromarray(a).save(path)
if __name__=='__main__':
 sites=read(R/'web/src/map/nature/landformSites.json')
 meta=next(m for m in read(R/'docs/3d-city-sandbox/terrain-water-audit/dem-files.json') if m['cell']==[30,114])
 f=S/'dem'/meta['url'].split('/')[-1]
 assert hashlib.sha256(f.read_bytes()).hexdigest()==meta['sha256']
 with Image.open(f) as im:
  raw=np.array(im);assert im.size==(1200,1200) and im.tag_v2[33922][3:5]==(114,31)
  no=float(im.tag_v2.get(42113,-32767))
 fs=json.load(gzip.open(S/'osm.geojson.gz'))['features']
 patch=[114.392,30.540,114.432,30.567]
 water=sh.union_all([shape(g['geometry']).intersection(box(*patch).buffer(.01)) for g in fs if g['properties']['class']=='water' and shape(g['geometry']).intersects(box(*patch).buffer(.01)) and g['properties'].get('landuse')!='basin'])
 lake=next(shape(g['geometry']) for g in fs if g['properties']['class']=='water' and g['properties']['uid']=='relation/20174744')
 cols=np.arange(450,550);rows=np.arange(495,570)
 lon,latitude=np.meshgrid(114+cols/1200,31-rows/1200)
 a=raw[np.ix_(rows,cols)].copy()
 assert np.isfinite(a).all() and not np.any(a==no)
 lakeMask=sh.contains_xy(lake,lon,latitude)
 base=float(np.median(a[lakeMask]))
 # Exclude DSM samples on known building footprints; interpolate from neighbouring dry ground or canopy.
 built=[]
 for group in ['lod1-first','lod1-2a-input']:
  for g in read(R/'tmp'/group/'features.json'):
   geom=shape(g['geometry'])
   if geom.intersects(box(*patch)):built.append(geom)
 builtMask=sh.contains_xy(sh.union_all(built),lon,latitude)
 yy,xx=np.indices(a.shape)
 a[builtMask]=LinearNDInterpolator(np.column_stack([yy[~builtMask],xx[~builtMask]]),a[~builtMask])(yy[builtMask],xx[builtMask])
 assert np.isfinite(a).all()
 # 1/4 source cell output grid for shoreline clipping. Actual elevation resolution is still 3 arcsec.
 step=1/4800;west,south,east,north=patch
 x=west+np.arange(math.ceil((east-west)/step)+1)*step
 y=north-np.arange(math.ceil((north-south)/step)+1)*step
 X,Y=np.meshgrid(x,y)
 coords=np.array([(31-Y)*1200-rows[0],(X-114)*1200-cols[0]])
 h=map_coordinates(gaussian_filter(a,.45),coords,order=1,mode='nearest')
 wet=sh.intersects_xy(water.buffer(.00032),X,Y)
 dryDistance=distance_transform_edt(~wet,sampling=(step*111200,step*95800))
 margin=np.minimum.reduce([(X-west)*95800,(east-X)*95800,(north-Y)*111200,(Y-south)*111200])
 zgrid=np.maximum(h-base,0)*smooth(margin/270)*smooth(dryDistance/115)
 def heights(X,Y):return map_coordinates(zgrid,[(north-Y)/step,(X-west)/step],order=1,mode='constant',cval=0)
 for z in range(10,14):
  for tx,ty in span(patch,z):
   X,Y=axes(tx,ty,z,128);v=np.rint((heights(X,Y)+32768)*256).astype('uint32')
   rgb=np.stack((v>>16,(v>>8)&255,v&255),axis=-1).astype('uint8');save(P/'dem'/str(z)/str(tx)/f'{ty}.png',rgb)
 # Relight only the three pilot windows, feather into frozen R1. Pixelwise normals in east/north/up.
 zraw=raw.astype(float);valid=np.isfinite(zraw)&(zraw!=no)
 zraw[~valid]=0
 source=gaussian_filter(zraw,.6)
 southSlope,eastSlope=np.gradient(source);southSlope/=92.66;eastSlope/=92.66*np.cos(np.radians(31-np.arange(1200)/1200))[:,None]
 el=np.radians(40);u=np.cos(el)/np.sqrt(2)
 light=(np.sin(el)+u*eastSlope+u*southSlope)/np.sqrt(1+eastSlope**2+southSlope**2)
 root=R/'tmp/nature-p1-r1/geo/nature/20261210-r1/relief'
 keys=0
 for z in range(9,13):
  tiles=set(t for s in sites for t in span(s['bounds'],z))
  for tx,ty in tiles:
   rel=Path(str(z))/str(tx)/f'{ty}.png'
   if not (root/rel).exists():continue
   old=np.array(Image.open(root/rel).convert('RGBA'));X,Y=axes(tx,ty,z,256)
   alpha=np.zeros(X.shape)
   for s in sites:
    w,b,e,n=s['bounds']
    # A soft elliptical blend avoids making the staging rectangle visible in a city view.
    radius=np.hypot((2*X-w-e)/(e-w),(2*Y-b-n)/(n-b))
    alpha=np.maximum(alpha,smooth((1-radius)/.65))
   shade=map_coordinates(light,[(31-Y)*1200,(X-114)*1200],order=1,mode='nearest')-np.sin(el)
   new=np.array([49.,62.,66.])+shade[:,:,None]*125
   old[:,:,:3]=np.clip(old[:,:,:3]*(1-alpha[:,:,None])+new*alpha[:,:,None],0,255).astype('uint8')
   save(P/'relief'/rel,old);keys+=1
 record=dict(source_sha256=meta['sha256'],patch=patch,reference_m=base,lake_sample_count=int(lakeMask.sum()),masked_building_samples=int(builtMask.sum()),masked_footprints=len(built),nodata_in_source_window=int((a==no).sum()),max_relative_m=float(zgrid.max()),shore_mask_max_m=float(zgrid[wet].max()),exaggeration=1,dem_tiles=len(list((P/'dem').rglob('*.png'))),relief_tiles=keys,terrain_resolution_arcsec=3,display_tile_px=128)
 (D/'terrain.json').write_text(json.dumps(record,indent=2));print(record)
