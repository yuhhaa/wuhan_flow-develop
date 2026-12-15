"""Build continuous 256px Web Mercator relief and reproducible crown instances in versioned staging."""
import csv, hashlib, json, math, shutil
from collections import defaultdict
from pathlib import Path
import gzip
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter, map_coordinates
import shapely as sh
from shapely.geometry import box, shape
from pyproj import Transformer
import osmium

ROOT=Path(__file__).resolve().parents[3]
AUDIT=ROOT/"docs/3d-city-sandbox/terrain-water-audit"
SRC=ROOT/"tmp/terrain-water-audit"
OUT=ROOT/"tmp/nature-p1-r1/geo/nature/20261210-r1"
OUT.mkdir(parents=True,exist_ok=True)
def read(path): return json.loads(path.read_bytes())
def write(path,value):
    path.parent.mkdir(parents=True,exist_ok=True)
    path.write_text(json.dumps(value,ensure_ascii=False,separators=(",",":")),encoding="utf8")
def xyz(x,y,z):
    return (int((x+180)/360*2**z),int((1-math.asinh(math.tan(math.radians(y)))/math.pi)*2**(z-1)))
def latitude(y,n):return np.degrees(np.arctan(np.sinh(np.pi*(1-2*y/n))))

def relief(city):
    grid=np.full((3600,3600),np.nan,np.float32)
    for meta in read(AUDIT/"dem-files.json"):
        f=SRC/"dem"/meta["url"].split("/")[-1]
        assert hashlib.sha256(f.read_bytes()).hexdigest()==meta["sha256"]
        y,x=meta["cell"]
        with Image.open(f) as im:
            assert im.size==(1200,1200) and im.tag_v2[33922][3:5]==(x,y+1)
            a=np.array(im);a[a==-32767]=np.nan
            if 42113 in im.tag_v2:a[a==float(im.tag_v2[42113])]=np.nan
            grid[(31-y)*1200:(32-y)*1200,(x-113)*1200:(x-112)*1200]=a
    # Slope is calculated once on the source lattice, including both sides of each degree seam.
    dy,dx=np.gradient(grid)
    dy/=92.6
    dx/=92.6*np.cos(np.radians(32-np.arange(3600)/1200))[:,None]
    light=np.clip((.65-.50*dx+.57*dy)/np.sqrt(1+dx*dx+dy*dy),.12,1)
    valid=np.isfinite(light)
    keys=[]
    w,s,e,n=city.bounds;sh.prepare(city)
    for z in range(7,13):
        scale=2**z
        sigma=max(.01,156543*math.cos(math.radians(30.6))/scale/85*.45)
        source=gaussian_filter(np.nan_to_num(light),sigma)
        weight=gaussian_filter(valid.astype("float32"),sigma)
        np.divide(source,weight,out=source,where=weight>0)
        x0,y0=xyz(w,n,z);x1,y1=xyz(e,s,z)
        for x in range(x0,x1+1):
            for y in range(y0,y1+1):
                bounds=box(x/scale*360-180,latitude(y+1,scale),(x+1)/scale*360-180,latitude(y,scale))
                if not city.intersects(bounds):continue
                xx=(x+(np.arange(256)+.5)/256)/scale*360-180
                yy=latitude(y+(np.arange(256)+.5)/256,scale)
                lon,lat=np.meshgrid(xx,yy);coords=np.array([(32-lat)*1200,(lon-113)*1200])
                lum=map_coordinates(source,coords,order=1,prefilter=False)
                alpha=sh.contains_xy(city,lon,lat)&(map_coordinates(valid.astype("uint8"),coords,order=0)>0)
                rgb=np.clip(np.array([44,58,66])+((lum-.65)*158)[:,:,None],0,255).astype("uint8")
                path=OUT/"relief"/str(z)/str(x)/f"{y}.png";path.parent.mkdir(parents=True,exist_ok=True)
                Image.fromarray(np.dstack((rgb,alpha.astype("uint8")*255))).save(path)
                keys.append(f"{z}/{x}/{y}")
    return keys

def crowns(city,features):
    project=Transformer.from_crs(4326,32650,always_xy=True).transform
    reverse=Transformer.from_crs(32650,4326,always_xy=True).transform
    def metric(g):return sh.transform(g,project,interleaved=False)
    woods=sh.union_all([metric(shape(f["geometry"])) for f in features if f["properties"]["class"]=="wood"])
    water=[metric(shape(f["geometry"])) for f in features if f["properties"]["class"] in ("water","channel")]
    forbidden=water[:]
    pbf=ROOT/"tmp/citywide-lod1-audit/ranges/hubei-261201.osm.pbf"
    fac=osmium.geom.WKBFactory()
    for obj in osmium.FileProcessor(pbf).with_areas(osmium.filter.KeyFilter("building","building:part")).with_filter(osmium.filter.EntityFilter(osmium.osm.AREA)).with_filter(osmium.filter.KeyFilter("building","building:part")):
        try:g=sh.from_wkb(fac.create_multipolygon(obj))
        except RuntimeError:continue
        if city.intersects(g):forbidden.append(metric(g))
    for obj in osmium.FileProcessor(pbf).with_locations().with_filter(osmium.filter.EntityFilter(osmium.osm.WAY)).with_filter(osmium.filter.KeyFilter("highway","railway")):
        try:g=sh.from_wkb(fac.create_linestring(obj))
        except RuntimeError:continue
        if city.intersects(g): forbidden.append(metric(g))
    # Additional setback for roads accommodates carriageway widths. Conservatively exclude the existing tree-model corridor.
    obstacles=sh.STRtree(forbidden)
    legacy=metric(box(114.255,30.540,114.315,30.593))
    tiles=defaultdict(list);tested=0
    for poly in sh.get_parts(woods):
        w,s,e,n=poly.bounds;seed=int.from_bytes(hashlib.sha256(poly.wkb).digest()[:4],"little")
        rng=np.random.default_rng(seed)
        step=round(48+seed%26)
        ix,iy=np.meshgrid(np.arange(w+step/2,e,step),np.arange(s+step/2,n,step))
        xs=ix.ravel()+rng.uniform(-.28,.28,ix.size)*step;ys=iy.ravel()+rng.uniform(-.28,.28,iy.size)*step
        keep=sh.contains_xy(poly.buffer(-6),xs,ys)&~sh.contains_xy(legacy,xs,ys)
        xs=xs[keep];ys=ys[keep];pts=sh.points(xs,ys);tested+=len(pts)
        blocked=obstacles.query(pts,predicate="dwithin",distance=22)[0]
        keep=np.ones(len(pts),bool);keep[blocked]=False
        lon,lat=reverse(xs[keep],ys[keep])
        for x,y in zip(lon,lat):
            tx,ty=xyz(x,y,14);tiles[f"14/{tx}/{ty}"].append([round(x,7),round(y,7),int(rng.integers(0,256))])
    for k,rows in tiles.items():write(OUT/"trees"/(k+".json"),rows)
    return sorted(tiles),dict(candidates=tested,instances=sum(map(len,tiles.values())),clearance_m=22,forest_setback_m=6)

if __name__=="__main__":
    pbf=ROOT/"tmp/citywide-lod1-audit/ranges/hubei-261201.osm.pbf"
    assert hashlib.sha256(pbf.read_bytes()).hexdigest()==read(AUDIT/"inventory.json")["pbf_sha256"]
    assert hashlib.sha256((SRC/"districts.json").read_bytes()).hexdigest()=="93e982b45145864c18dcc663bfac7d221544ee476d9b22d95b390079cf31c8fe"
    assert hashlib.sha256((SRC/"osm.geojson.gz").read_bytes()).hexdigest()=="535d22e9a1889b220092386d5b35014f1b525f93026f4e3efb22e6640edcdeaa"
    city=sh.union_all([shape(g) for g in read(SRC/"districts.json").values()]);sh.prepare(city)
    fs=json.load(gzip.open(SRC/"osm.geojson.gz"))["features"]
    keys=relief(city); trees,quality=crowns(city,fs)
    Image.new("RGBA",(256,256)).save(OUT/"transparent.png")
    for row in csv.DictReader((AUDIT/"tile-check.csv").open(encoding="utf-8-sig")):
        name=f"{row['z']}/{row['x']}/{row['y']}.png"
        dst=OUT/"dem"/name;dst.parent.mkdir(parents=True,exist_ok=True);shutil.copyfile(SRC/"tiles"/name,dst)
    shutil.copyfile(AUDIT/"notice.txt",OUT/"notice.txt")
    write(OUT/"surface.json",dict(relief=keys,trees=trees,quality=quality,bounds=city.bounds))
    print(len(keys),len(trees),quality)
