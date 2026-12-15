"""Fetch only intersecting original COG tiles from the licensed Sentinel-2 archive."""
import io
import json
import struct
import zlib
from pathlib import Path

import numpy as np
import requests
from PIL import Image
from pyproj import Transformer

root=Path(__file__).resolve().parents[3]
output=root/'tmp/industrial-d2-assets'
item='S2B_50RKU_20251114_0_L2A'
catalog='https://earth-search.aws.element84.com/v1/collections/sentinel-2-l2a/items/'+item
session=requests.Session()
def retrieve(url,headers=None):
    response=session.get(url,headers=headers,timeout=35)
    response.raise_for_status()
    return response
def byte_range(url,lo,hi):
    # Unique query keeps intermediary caches from reusing a different byte range.
    r=retrieve(url+'?x-id=GetObject&part='+str(lo),{'Range':f'bytes={lo}-{hi}'})
    if r.status_code!=206:raise ValueError('Expected partial content')
    return r.content

def window(asset,rect):
    url=asset['href'];header=byte_range(url,0,16383)
    endian='<' if header[:2]==b'II' else '>'
    def unpack(s,buf,offset=0):return struct.unpack_from(endian+s,buf,offset)
    assert unpack('H',header,2)[0]==42
    ifd=unpack('I',header,4)[0];count=unpack('H',header,ifd)[0];tags={}
    for i in range(count):
        pos=ifd+2+i*12
        tag,kind,n=unpack('HHI',header,pos)
        if tag not in [256,257,258,259,262,277,284,317,322,323,324,325,347,33550,33922]:continue
        fmt={1:'B',3:'H',4:'I',7:'B',12:'d'}[kind]
        size=struct.calcsize(endian+fmt)*n;start=pos+8 if size<=4 else unpack('I',header,pos+8)[0]
        raw=header[start:start+size] if start+size<=len(header) else byte_range(url,start,start+size-1)
        tags[tag]=unpack(str(n)+fmt,raw)
    first=lambda k:tags[k][0]
    px=first(33550);ox,oy=tags[33922][3:5];tw,th=first(322),first(323)
    x0,y0,x1,y1=rect
    left,top=int((x0-ox)//px),int((oy-y1)//px)
    right,bottom=int(np.ceil((x1-ox)/px)),int(np.ceil((oy-y0)/px))
    assert 0<=left<right<=first(256) and 0<=top<bottom<=first(257)
    bands=first(277);assert first(258)==8 and tags.get(284,(1,))[0]==1
    cols=(first(256)+tw-1)//tw;cut=np.zeros((bottom-top,right-left,bands),dtype='uint8')
    for ty in range(top//th,(bottom-1)//th+1):
        for tx in range(left//tw,(right-1)//tw+1):
            i=ty*cols+tx;offset=tags[324][i];length=tags[325][i];chunk=byte_range(url,offset,offset+length-1)
            codec=first(259)
            if codec in (8,32946,1):
                data=chunk if codec==1 else zlib.decompress(chunk)
                pixels=np.frombuffer(data,dtype='uint8').reshape(th,tw,bands)
                if tags.get(317,(1,))[0]==2:pixels=np.cumsum(pixels,axis=1,dtype='uint8')
            elif codec==7:
                if 347 in tags:chunk=bytes(tags[347])[:-2]+chunk[2:]
                pixels=np.asarray(Image.open(io.BytesIO(chunk)).convert('RGB'))
            else:raise ValueError(('unsupported TIFF codec',codec))
            x=max(left,tx*tw);y=max(top,ty*th);r=min(right,(tx+1)*tw);b=min(bottom,(ty+1)*th)
            cut[y-top:b-top,x-left:r-left]=pixels[y-ty*th:b-ty*th,x-tx*tw:r-tx*tw]
    return cut,dict(x=ox+left*px,y=oy-top*px,step=px,url=url)
itemfile=output/'sentinel-item.json'
if not itemfile.exists():itemfile.write_bytes(retrieve(catalog).content)
meta=json.loads(itemfile.read_bytes())
crs=meta['properties'].get('proj:epsg',32650)
tf=Transformer.from_crs(4326,crs,always_xy=True)
corners=json.loads((output/'extent.json').read_bytes());cs=[tf.transform(*p) for p in corners]
rect=(min(x for x,y in cs)-40,min(y for x,y in cs)-40,max(x for x,y in cs)+40,max(y for x,y in cs)+40)
geo={}
for key in ['visual','scl']:
    pixels,info=window(meta['assets'][key],rect)
    path=output/('sentinel-'+key+'.png');Image.fromarray(pixels.squeeze()).save(path)
    print(key,pixels.shape,info)
    geo[key]=info
geo.update(crs=crs,item=item,datetime=meta['properties']['datetime'],catalog=catalog)
(output/'sentinel-window.json').write_text(json.dumps(geo,indent=2))
