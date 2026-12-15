"""Trace the supplied policy illustration, not an invented hull.

The registration is deliberately labelled cartographic reference. It is NOT
survey GIS and is never used for observed-traffic spatial membership.
"""
import json, math
from pathlib import Path
import numpy as np
from PIL import Image
from scipy import ndimage

src=Path('tmp/policy-reference/相关政策及思考/image1.png')
im=np.asarray(Image.open(src).convert('RGB')).astype(float)
mask=(im[:,:,0]>220)&(im[:,:,1]<80)&(im[:,:,2]<100)
# Isolate the red policy stroke, not the orange basemap roads. Close the printed
# dash gaps, fill their interior, then undo dilation before contour extraction.
mask=ndimage.binary_erosion(ndimage.binary_fill_holes(ndimage.binary_dilation(mask,iterations=5)),iterations=5)
labels,_=ndimage.label(mask)
assert labels[375,495]!=0, 'Policy outline did not enclose the reference seed'
area=ndimage.binary_fill_holes(labels==labels[375,495])
edges={}
for y,x in np.argwhere(area):
 for a,b,ny,nx in [((x,y),(x+1,y),y-1,x),((x+1,y),(x+1,y+1),y,x+1),((x+1,y+1),(x,y+1),y+1,x),((x,y+1),(x,y),y,x-1)]:
  if ny<0 or nx<0 or ny>=area.shape[0] or nx>=area.shape[1] or not area[ny,nx]:edges[a]=b
start=min(edges);ring=[start];p=edges[start]
while p!=start: ring.append(p);p=edges[p]
ring.append(start)
def simplify(p,tol):
 if len(p)<=2:return p
 a,b=np.array(p[0]),np.array(p[-1]);v=b-a;norm=np.dot(v,v)
 ds=[np.linalg.norm(np.array(q)-a-v*max(0,min(1,np.dot(np.array(q)-a,v)/norm))) if norm else np.linalg.norm(np.array(q)-a) for q in p]
 i=int(np.argmax(ds))
 return simplify(p[:i+1],tol)[:-1]+simplify(p[i:],tol) if ds[i]>tol else [p[0],p[-1]]
# Split the closed ring before simplification, so its equal endpoints do not
# collapse the whole polygon. 1.5 pixels retains bends without dashed-line teeth.
mid=len(ring)//2
ring=simplify(ring[:mid+1],1.5)[:-1]+simplify(ring[mid:],1.5)
# Policy-map anchors: named road junctions in LT-01, independently measured OSM
# reference coordinates. Pixel picking uncertainty and map distortion remain.
anchors=[([314,228],[114.3020967,30.5983301]),([295,214],[114.2959681,30.6010324]),
         ([146,303],[114.246074,30.5741871]),([145,321],[114.2455962,30.5703957]),
         ([227,336],[114.2735274,30.5644458])]
merc=lambda p:[p[0],math.degrees(math.log(math.tan(math.pi/4+math.radians(p[1])/2)))]
A=np.array([[*p,1] for p,_ in anchors]);B=np.array([merc(q) for _,q in anchors]);fit=np.linalg.lstsq(A,B,rcond=None)[0]
coords=[]
for p in ring:
 lon,y=np.array([*p,1])@fit
 coords.append([round(float(lon),7),round(math.degrees(2*math.atan(math.exp(math.radians(y)))-math.pi/2),7)])
coords[-1]=coords[0]
residual=np.linalg.norm((A@fit-B)*np.array([95700,95700]),axis=1)
result={'code':'LT-02','geometry':{'type':'Polygon','coordinates':[coords]},
 'boundary_status':'policy_map_reference','geometry_source':'相关政策及思考.docx / image1.png（政策范围图示）',
 'accuracy_note':'政策图示仿射配准参考，非正式测绘GIS；像素拾取、底图坐标和远离控制点的误差未获定量验证，不用于正式空间统计',
 'registration':{'anchors':anchors,'pixel_ring':[[int(x),int(y)] for x,y in ring],'fit':fit.tolist(),'anchor_residual_m':residual.tolist()}}
Path('tools/geo-source/policy/map-reference-LT-02.json').write_text(json.dumps(result,ensure_ascii=False,indent=2),encoding='utf-8')
print({'vertices':len(coords),'anchor_residual_m':residual.tolist(),'bounds':[min(p[0] for p in coords),min(p[1] for p in coords),max(p[0] for p in coords),max(p[1] for p in coords)]})
