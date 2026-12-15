"""Derive continuous schematic decks from original graph nodes and the display field."""
from pathlib import Path
from collections import defaultdict
import math,json
import numpy as np
from scipy.ndimage import map_coordinates
root=Path(__file__).resolve().parents[3];out=root/'tmp/terrain-d3-assets-v2'
dem=np.load(out/'fields.npz')['display']
ways=json.loads((root/'web/public/geo/citywide-network.json').read_bytes())['ways']
key=lambda p:tuple(p[:2])
def terrain(points):
    p=np.asarray(points);return map_coordinates(dem,[(31.4-p[:,1])*1200,(p[:,0]-113.65)*1200],order=1,mode='nearest')
def length(a,b):return math.hypot((a[0]-b[0])*95800,(a[1]-b[1])*111100)
major={'osm-28908192','osm-455183575'}
deckHeight=round(max(float(z) for w in ways if w['id'] in major for z in terrain([w['coordinates'][0],w['coordinates'][-1]])),2)
nodes={};raised={}
for w in ways:
    t=w['tags']
    if t.get('tunnel','no')!='no':continue
    try:level=int(t.get('layer','0'))
    except ValueError:level=0
    if level<=0 and t.get('bridge','no')=='no':continue
    clearance=min(24,4.5*max(1,level))
    pts=w['coordinates'];end=terrain([pts[0],pts[-1]])
    raised[w['id']]=clearance
    for i,z in zip([0,-1],end):
        k=w['nodes'][i];nodes[k]=max(nodes.get(k,-1e5),float(z)+clearance)
for w in ways:
    if w['id'] in major:
        for k in w['nodes']:nodes[k]=deckHeight
tiles=defaultdict(list);total=0
for w in ways:
    pts=w['coordinates'];ns=w['nodes'];wid=w['id']
    if len(pts)<2 or not(wid in raised or ns[0] in nodes or ns[-1] in nodes) or w['tags'].get('tunnel','no')!='no':continue
    d=[0.]
    for a,b in zip(pts,pts[1:]):d.append(d[-1]+length(a,b))
    if d[-1]<1:continue
    # Insert display-only samples on long edges; no edits to way vertices or routing records.
    dist=np.unique(np.r_[d,np.arange(0,d[-1],40)])
    line=np.column_stack([np.interp(dist,d,np.array(pts)[:,i]) for i in (0,1)])
    ground=terrain(line);h0=nodes.get(ns[0],ground[0]);h1=nodes.get(ns[-1],ground[-1])
    if wid in major:surface=np.full_like(ground,deckHeight)
    elif wid in raised:surface=np.maximum(ground,np.interp(dist,[0,d[-1]],[h0,h1]))
    else:
        fade0=np.maximum(0,1-dist/min(150,d[-1]));fade1=np.maximum(0,1-(d[-1]-dist)/min(150,d[-1]))
        surface=ground+(h0-ground[0])*fade0+(h1-ground[-1])*fade1
    path=[[round(x,7),round(y,7),round(float(h),2),round(float(h-g),2)] for (x,y),h,g in zip(line,surface,ground)]
    record=[wid,w['tags'].get('highway',''),path,int(wid in major)]
    keys={(int((x+180)/360*4096),int((1-math.asinh(math.tan(math.radians(y)))/math.pi)*2048)) for x,y in line}
    for x,y in keys:tiles[x,y].append(record)
    total+=1
for (x,y),records in tiles.items():
    f=out/'roads'/str(x)/f'{y}.json';f.parent.mkdir(exist_ok=True,parents=True);f.write_text(json.dumps(records,separators=(',',':')),encoding='utf8')
p=root/'web/scripts/terrain-d3/roads-index.json';p.write_text(json.dumps({'deck':deckHeight,'tiles':[f'{x}/{y}' for x,y in sorted(tiles)]},separators=(',',':')),encoding='utf8')
print('profile count, tiles, display-only bridge height:',total,len(tiles),deckHeight)
