"""Independent source footprints, lake interior controls, and output raster seam samples."""
import csv, gzip, json
from pathlib import Path
import numpy as np
import shapely as sh
from shapely.geometry import shape, Polygon
from pyproj import Transformer
from PIL import Image

root=Path(__file__).resolve().parents[3]
out=root/"docs/3d-city-sandbox/nature-p1/evidence"
out.mkdir(parents=True,exist_ok=True)
def read(p):return json.loads((root/p).read_bytes())
project=Transformer.from_crs(4326,32650,always_xy=True).transform
features=json.load(gzip.open(root/"tmp/terrain-water-audit/osm.geojson.gz"))["features"]
waters=[f for f in features if f["properties"]["class"]=="water"]
geos=np.array([shape(f["geometry"]) for f in waters])
ids=[f["properties"]["uid"] for f in waters]
idx=sh.STRtree(geos)
controls=[]
for f,g in zip(waters,geos):
    p=f["properties"]
    if p.get("name") not in ("东湖","汤逊湖","金银湖","沙湖","南湖") and p["uid"]!="relation/14069780":continue
    for part in sh.get_parts(g):
        regions=[("water",part)]+[("island",Polygon(r)) for r in part.interiors]
        for kind,ring in regions:
            pt=ring.representative_point()
            contained=idx.query(pt,predicate="within")
            controls.append(dict(name=p.get("name") or "长江桥江段",source=p["uid"],kind=kind,xy=[pt.x,pt.y],
                contains=sorted(ids[i] for i in contained),clearance_m=round(sh.transform(ring.boundary,project,interleaved=False).distance(sh.transform(pt,project,interleaved=False)),2)))
(out/"lake-controls.json").write_text(json.dumps(controls,ensure_ascii=False),encoding="utf8")
with (out/"building-water-review.csv").open("w",encoding="utf-8-sig",newline="") as fp:
    wr=csv.writer(fp);wr.writerow(["batch","building","water","intersection_m2","part_of_building_pct","source_review"])
    for batch,path in [("first","tmp/lod1-first/features.json"),("2A","tmp/lod1-2a-input/features.json")]:
        for f in read(path):
            g=shape(f["geometry"])
            for i in idx.query(g,predicate="intersects"):
                cross=sh.intersection(g,geos[i]);area=sh.transform(cross,project,interleaved=False).area
                if area<1:continue
                wr.writerow([batch,f["id"],ids[i],round(area,2),round(100*area/sh.transform(g,project,interleaved=False).area,2),f.get("review")])
pack=root/"tmp/nature-p1-r1/geo/nature/20261210-r1"
keys=set(json.loads((pack/"surface.json").read_bytes())["relief"])
samples=[]
for key in sorted(keys):
    z,x,y=map(int,key.split("/"));a=np.array(Image.open(pack/"relief"/(key+".png")),dtype=int)
    for side,other in [("east",f"{z}/{x+1}/{y}"),("south",f"{z}/{x}/{y+1}")]:
        if other not in keys:continue
        b=np.array(Image.open(pack/"relief"/(other+".png")),dtype=int)
        l,r=(a[:,-1],b[:,0]) if side=="east" else (a[-1,:],b[0,:])
        ok=(l[:,3]>0)&(r[:,3]>0)
        if ok.any():samples.append((key,other,int(ok.sum()),round(float(abs(l[ok,0]-r[ok,0]).mean()),2),int(abs(l[ok,0]-r[ok,0]).max())))
with (out/"raster-seams.csv").open("w",newline="") as fp:
    wr=csv.writer(fp);wr.writerow(["xyz","neighbor","valid_pixel_pairs","mean_gray_delta","max_gray_delta"]);wr.writerows(samples)
districts=read("tmp/terrain-water-audit/districts.json")
district_shapes=[shape(g) for g in districts.values()]
for g in district_shapes:sh.prepare(g)
counts=np.zeros((len(districts),2),dtype=np.int64)
extent=sh.total_bounds(district_shapes)
tx=lambda lon:int((lon+180)/360*4096)
ty=lambda lat:int((1-np.arcsinh(np.tan(np.radians(lat)))/np.pi)*2048)
for x,y in ((x,y) for x in range(tx(extent[0]),tx(extent[2])+1) for y in range(ty(extent[3]),ty(extent[1])+1)):
    z=12;key=f"{z}/{x}/{y}"
    axis=(np.arange(256)+.5)/256
    lon=(x+axis)/2**z*360-180
    lat=np.degrees(np.arctan(np.sinh(np.pi*(1-2*(y+axis)/2**z))))
    xx,yy=np.meshgrid(lon,lat)
    alpha=np.asarray(Image.open(pack/"relief"/(key+".png")))[:,:,3] if key in keys else np.zeros((256,256),dtype=np.uint8)
    for i,g in enumerate(district_shapes):
        w,s,e,n=g.bounds
        if w>lon[-1] or s>lat[0] or e<lon[0] or n<lat[-1]:continue
        mask=sh.contains_xy(g,xx,yy)
        counts[i]+=[np.count_nonzero(mask),np.count_nonzero(mask&(alpha>0))]
with (out/"district-raster.csv").open("w",encoding="utf-8-sig",newline="") as fp:
    wr=csv.writer(fp);wr.writerow(["district","z12_pixel_centers_inside","z12_nontransparent_inside"])
    for name,values in zip(districts,counts):wr.writerow([name,*values])
assert np.all(counts[:,0]>0) and np.all(counts[:,0]==counts[:,1])
print("lake probes",len(controls),"adjacent relief edges",len(samples))
