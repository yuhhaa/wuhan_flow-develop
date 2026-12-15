"""Constrain the outside texels of each child to its decoded parent, including neighboring gutters."""
from pathlib import Path
from functools import lru_cache
import json
import numpy as np
from PIL import Image
root=Path(__file__).resolve().parents[3]/'tmp/terrain-d3-assets-v2'
size=128
@lru_cache(maxsize=32)
def pixels(key):
    f=root/'joined'/(key+'.png')
    if not f.exists(): return np.zeros((size,size))
    p=np.asarray(Image.open(f),dtype=float)
    return p[:,:,0]*256+p[:,:,1]+p[:,:,2]/256-32768
def parent_field(z,x,y):
    # The half-texel gutter uses immediate neighbors even at four-tile corners.
    px,py=x//2,y//2
    mosaic=np.block([[pixels(f'{z-1}/{px+i}/{py+j}') for i in (-1,0,1)] for j in (-1,0,1)])
    u=size+(x%2)*size/2+(np.arange(size)+.5)/2-.5
    v=size+(y%2)*size/2+(np.arange(size)+.5)/2-.5
    i,j=np.floor(u).astype(int),np.floor(v).astype(int)
    return sum(mosaic[np.ix_(j+b,i+a)]*np.outer(1-abs(v-j-b),1-abs(u-i-a)) for a in (0,1) for b in (0,1))
axis=np.minimum(np.arange(size),np.arange(size)[::-1])
t=np.clip(np.minimum.outer(axis,axis)/3,0,1)
weight=t*t*(3-2*t)
for key in sorted(json.loads((root/'keys.json').read_bytes())['dem'],key=lambda k:tuple(map(int,k.split('/')))):
    z,x,y=map(int,key.split('/'))
    p=np.asarray(Image.open(root/'dem'/(key+'.png')),dtype=float)
    original=p[:,:,0]*256+p[:,:,1]+p[:,:,2]/256-32768
    field=original if z==9 else original*weight+parent_field(z,x,y)*(1-weight)
    c=np.rint((32768+field)*256).astype(np.uint32)
    target=root/'joined'/(key+'.png');target.parent.mkdir(exist_ok=True,parents=True)
    Image.fromarray(np.stack((c>>16,(c>>8)&255,c&255),axis=-1).astype('uint8')).save(target)
print('Built parent-constrained child tile borders.')
