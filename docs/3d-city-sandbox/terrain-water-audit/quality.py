"""Independent source checks: named bodies, DSM water spread, mapped peaks and empty 5 km cells."""
import csv
import gzip
import json
from collections import defaultdict
import numpy as np
from PIL import Image
import osmium
import shapely as sh
from shapely.geometry import shape, box, Point
from prepare import D,OUT,SNAP,project,writecsv,parts

bounds={n:shape(g) for n,g in json.loads((OUT/"districts.json").read_bytes()).items()}
city=sh.union_all(list(bounds.values()))
ff=json.load(gzip.open(OUT/"osm.geojson.gz"))["features"]
cats=defaultdict(list); byid={}
for f in ff:
    p=f["properties"];g=shape(f["geometry"]);cats[p["class"]].append(g);byid[p["uid"],p["class"]]=(p,g)
water=sh.union_all(cats["water"])
veg=sh.union_all(cats["wood"]+cats["green"])
def tagged_variable(p):
    return p.get("intermittent")=="yes" or p.get("landuse")=="basin"
steady=sh.union_all([g for (uid,c),(p,g) in byid.items() if c=="water" and not tagged_variable(p)])
counts=[["区","5km格正面积片","未命中水面","未命中林地或低植被"]]
for n,shape_ in bounds.items():
    g=project(shape_);w,s,e,h=g.bounds;tot=mw=mv=0
    candidates=[]
    for i in range(int(w//5000),int(e//5000)+1):
        for j in range(int(s//5000),int(h//5000)+1):
            patch=g.intersection(box(i*5000,j*5000,(i+1)*5000,(j+1)*5000))
            if patch.area>0:candidates.append(patch)
    # Evaluate against true district-clipped polygons, never against their enclosing rectangles.
    wm=project(water.intersection(shape_));vm=project(veg.intersection(shape_))
    counts.append([n,len(candidates),sum(p.intersection(wm).area==0 for p in candidates),sum(p.intersection(vm).area==0 for p in candidates)])
writecsv("grid-gaps.csv",counts)
peaks=[["OSM ID","版本","地名","lon","lat","ele原标签"]]
for o in osmium.FileProcessor(SNAP,osmium.osm.NODE).with_filter(osmium.filter.KeyFilter("natural")):
    if o.tags.get("natural")=="peak" and city.covers(Point(o.location.lon,o.location.lat)):
        peaks.append(["node/"+str(o.id),o.version,o.tags.get("name",""),o.location.lon,o.location.lat,o.tags.get("ele","")])
writecsv("peaks.csv",peaks)
dem=np.full((3600,3600),np.nan,dtype="float32")
for r in json.loads((D/"dem-files.json").read_bytes()):
    y,x=r["cell"]; dem[(31-y)*1200:(32-y)*1200,(x-113)*1200:(x-112)*1200]=np.array(Image.open(OUT/"dem"/r["url"].split("/")[-1]))
body=[["名称","源对象","取样经度","取样纬度","面内验证","内环数","DSM格点","P05_m","P50_m","P95_m","极差_m"]]
for label,uid in [("武汉长江大桥江段","relation/14069780"),("东湖","relation/20174744"),("汤逊湖","relation/14515078"),("沙湖","relation/7160933"),("南湖","relation/10811688")]:
    _,g=byid[uid,"water"];p=g.representative_point();assert g.contains(p)
    xs=113+np.arange(3600)/1200;ys=32-np.arange(3600)/1200
    w,s,e,n=g.bounds;xx=np.nonzero((xs>=w)&(xs<=e))[0];yy=np.nonzero((ys>=s)&(ys<=n))[0]
    z=dem[np.ix_(yy,xx)][sh.contains_xy(g,xs[xx][None,:],ys[yy][:,None])]
    body.append([label,uid,p.x,p.y,True,sum(len(k.interiors) for k in parts(g,"Polygon")),len(z),*np.round(np.quantile(z,[.05,.5,.95]),2),round(float(z.max()-z.min()),2)])
writecsv("water-dsm.csv",body)
print("no-variable union",project(steady).area/1e6,"km2; mapped peaks",len(peaks)-1)
