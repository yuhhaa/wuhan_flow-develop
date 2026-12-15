"""Inspect the delivered PNG samples independently of the terrain generator."""
from pathlib import Path
import json, csv, math
from functools import lru_cache
import numpy as np
from PIL import Image
from scipy.ndimage import map_coordinates
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
root=Path(__file__).resolve().parents[3]
assets=root/'tmp/terrain-d3-assets-v2'
out=root/'docs/3d-city-sandbox/terrain-d3'
fields=np.load(assets/'fields.npz')
@lru_cache(maxsize=48)
def tile(z,x,y):
    f=assets/'joined'/str(z)/str(x)/(str(y)+'.png')
    if not f.exists(): return np.zeros((128,128))
    p=np.asarray(Image.open(f),dtype=float)
    return p[:,:,0]*256+p[:,:,1]+p[:,:,2]/256-32768
def z_at(lon,lat,z):
    n=128*(2**z)
    u=(lon+180)/360*n-.5
    v=(1-math.asinh(math.tan(math.radians(lat)))/math.pi)*n/2-.5
    i,j=math.floor(u),math.floor(v)
    return sum(tile(z,a//128,b//128)[b%128,a%128]*(1-abs(u-a))*(1-abs(v-b)) for a in (i,i+1) for b in (j,j+1))
seams=[]
keys={tuple(map(int,k.split('/'))) for k in json.loads((assets/'keys.json').read_bytes())['dem']}
for z,x,y in sorted(keys):
    for dx,dy in ((1,0),(0,1)):
        if (z,x+dx,y+dy) not in keys:continue
        a,b=tile(z,x,y),tile(z,x+dx,y+dy)
        left,right=(a[:,-1],b[:,0]) if dx else (a[-1,:],b[0,:])
        # Sample the same world coordinate from the two padded tiles, half a texel inside the shared gutter.
        ab=left+.5*(right-left)
        ba=right+.5*(left-right)
        if dx:lon=(x+1)/2**z*360-180; yp=y+.5
        else:lon=(x+.5)/2**z*360-180; yp=y+1
        lat=math.degrees(math.atan(math.sinh(math.pi*(1-2*yp/2**z))))
        seams.append([z,x,y,dx,dy,float(max(abs(ab-ba))),float(max(abs(left-right))),round(abs(z_at(lon,lat,z)-z_at(lon,lat,z-1)),4) if z>9 else None])
with (out/'tile-seams.csv').open('w',newline='') as f:
    w=csv.writer(f);w.writerow(['zoom','x','y','east_neighbor','south_neighbor','shared_gutter_disagreement_m','raw_neighbor_pixel_center_delta_max_m','parent_child_midpoint_difference_m']);w.writerows(seams)
fig,axes=plt.subplots(2,1,figsize=(9,6),layout='constrained')
fig.suptitle('Wuhan terrain profiles / GLO-90 DSM')
with (out/'profiles.csv').open('w',newline='') as f:
    w=csv.writer(f);w.writerow(['section','distance_m','lon','lat','raw_EGM2008_m','display_plus_datum_m','z13_plus_datum_m','mapped_water_post'])
    for ax,(name,A,B) in zip(axes,[('Huangpi ridge',(114.34,31.055),(114.43,31.095)),('East Lake to Moshan',(114.399,30.550),(114.424,30.557))]):
        X,Y=np.linspace(A,B,171).T;d=np.hypot((X-X[0])*95800,(Y-Y[0])*111100)
        coords=[(31.4-Y)*1200,(X-113.65)*1200]
        raw=map_coordinates(fields['raw'],coords,order=1)
        disp=map_coordinates(fields['display'],coords,order=1)+15
        pix=np.array([z_at(x,y,13)+15 for x,y in zip(X,Y)])
        wet=map_coordinates(fields['wet'].astype('uint8'),coords,order=0)
        w.writerows([[name,*row] for row in zip(d,X,Y,raw,disp,pix,wet)])
        ax.plot(d/1000,raw,color='#9d7859',label='Source DSM')
        ax.plot(d/1000,disp,color='#206472',label='Display field + 15 m')
        ax.plot(d/1000,pix,'--',color='#4f829e',label='Decoded z13 tile + 15 m')
        ax.fill_between(d/1000,0,1,where=wet.astype(bool),transform=ax.get_xaxis_transform(),color='#88bada',alpha=.18)
        ax.set(title=name,xlabel='Distance along transect (km)',ylabel='Elevation (m)');ax.legend(fontsize=8);ax.grid(alpha=.2)
fig.savefig(out/'profiles.png',dpi=145)
print('neighbor pairs',len(seams),'largest same-level disagreement',max(r[5] for r in seams),'largest measured coarse/fine difference',max(r[7] or 0 for r in seams))
