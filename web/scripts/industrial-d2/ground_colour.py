"""Use low-frequency, registered Sentinel-2 colour beneath the measured footprints."""
import json
import numpy as np
from PIL import Image,ImageDraw,ImageFilter
from pyproj import Transformer
from scipy.ndimage import gaussian_filter,distance_transform_edt
from shapely.ops import transform
from shapely.geometry import Polygon
import shapely as sh

def colour(assets, buildings, span, size):
    meta=json.loads((assets/'sentinel-window.json').read_bytes())
    optical=np.array(Image.open(assets/'sentinel-visual.png'))
    scl=np.array(Image.open(assets/'sentinel-scl.png'))
    v=meta['visual'];q=meta['scl']
    to_utm=Transformer.from_crs(3857,meta['crs'],always_xy=True).transform
    def image_coords(x,y):
        return ((x-v['x'])/v['step'],(v['y']-y)/v['step'])
    def raster(poly):
        im=Image.new('1',(optical.shape[1],optical.shape[0]));d=ImageDraw.Draw(im)
        for p in sh.get_parts(poly):
            if p.is_empty or not isinstance(p,Polygon):continue
            d.polygon([image_coords(*xy) for xy in p.exterior.coords],fill=1)
            for r in p.interiors:d.polygon([image_coords(*xy) for xy in r.coords],fill=0)
        return np.array(im,dtype=bool)
    rows,cols=np.indices(optical.shape[:2])
    classes=scl[np.floor((q['y']-(v['y']-(rows+.5)*v['step']))/q['step']).astype(int),
                np.floor((v['x']+(cols+.5)*v['step']-q['x'])/q['step']).astype(int)]
    clear=np.isin(classes,[4,5])
    valid=clear.copy(); roofs={}
    for uid,g,r in buildings:
        poly=transform(to_utm,g)
        inside=raster(poly.buffer(-12))&clear
        if inside.sum()>=5:
            median=np.median(optical[inside],axis=0)
            # Display albedo is compressed into a restrained range. Colour is a dated observation.
            graded=np.clip(64+median*.53,78,200).astype('uint8')
            roofs[uid]={'samples':int(inside.sum()),'median':median.tolist(),'display':'#'+''.join(f'{k:02x}' for k in graded)}
        valid &= ~raster(poly.buffer(9+min(17,float(r['h'])*.7)))
    # Extend nearby valid ground chroma across excluded roofs only for interpolating the ground plane.
    indices=distance_transform_edt(~valid,return_distances=False,return_indices=True)
    rgb=gaussian_filter(optical[tuple(indices)].astype('float32'),sigma=(.52,.52,0))
    grey=rgb@np.array([.27,.56,.17]);rgb=grey[:,:,None]*.28+rgb*.72
    rgb=np.clip(38+rgb*.54,39,170)
    left,top,res=span;w,h=size
    a,b,c=[image_coords(*to_utm(x,y)) for x,y in [(left,top),(left+w*res,top),(left,top-h*res)]]
    affine=((b[0]-a[0])/w,(c[0]-a[0])/h,a[0],(b[1]-a[1])/w,(c[1]-a[1])/h,a[1])
    check=image_coords(*to_utm(left+w*res,top-h*res))
    residual=np.linalg.norm(np.array(check)-(np.array(b)+np.array(c)-a))
    assert residual<.03
    warped=Image.fromarray(np.uint8(rgb)).transform(size,Image.Transform.AFFINE,affine,Image.Resampling.BICUBIC)
    return np.array(warped,dtype='float32'),dict(item=meta['item'],datetime=meta['datetime'],clearGroundPixels=int(valid.sum()),
        sclCounts={int(k):int(n) for k,n in zip(*np.unique(classes,return_counts=True))},roofColour=roofs,affineMaxCornerErrorPixels=float(residual))
