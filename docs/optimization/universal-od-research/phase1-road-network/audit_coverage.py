"""Publish per-way, per-district, component and grid measurements from the immutable extract."""
import collections
import csv
import json
import math
import numpy as np
from scipy.sparse import csr_matrix
from scipy.sparse.csgraph import connected_components
from network import HERE, DB, DISTRICTS, XY, connect
from shapely.geometry import shape,box
from shapely.ops import transform
import shapely
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.collections import PatchCollection
from matplotlib.patches import Rectangle
from matplotlib.colors import LogNorm

def output(name,fields,rows):
    with (HERE/name).open("w",encoding="utf-8-sig",newline="") as f:
        w=csv.writer(f);w.writerow(fields);w.writerows(rows)

def components(db):
    rows=[]; summary={}
    for profile,clause in [("mapped_motor","w.state in ('unknown','allowed','conditional') and w.reason!='unsupported_turn_relation'"),("strict","s.status='allowed'")]:
        dt=np.dtype([("u","i8"),("v","i8"),("sid","i8"),("length","f8")])
        a=np.fromiter((tuple(r) for r in db.execute(f"""select u,v,s.id,sqrt((bx-ax)*(bx-ax)+(by-ay)*(by-ay))
            from seg s join way w on w.id=s.way where {clause} and s.mask>0""")),dt)
        nodes,idx=np.unique(np.r_[a["u"],a["v"]],return_inverse=True)
        u,v=np.split(idx,2)
        g=csr_matrix((np.ones(len(a),bool),(u,v)),shape=(len(nodes),)*2)
        count,labels=connected_components(g,directed=False)
        n=np.bincount(labels); segments=np.bincount(labels[u]); km=np.bincount(labels[u],weights=a["length"])/1000
        first=np.full(count,-1);first[labels[u]]=a["sid"]
        summary[profile]={"weakComponents":int(count),"nodes":len(nodes),"largestNodes":int(n.max()),"segments":len(a)}
        for c in np.argsort(-n):
            rows.append((profile,c,int(n[c]),int(segments[c]),round(km[c],4),int(first[c]),"single_segment_review" if segments[c]==1 else "separate_osm_component"))
    output("disconnected-components.csv",["profile","component","nodes","segments","km","sampleSegment","flag"],rows)
    return summary

def main():
    db=connect()
    ledger=[]; byway={}; per=collections.defaultdict(collections.Counter); states=collections.Counter()
    for way,d,s,n,km in db.execute("""select way,district,status,count(*),sum(sqrt((ax-bx)*(ax-bx)+(ay-by)*(ay-by)))/1000 from seg group by way,district,status"""):
        rec=byway.setdefault(way,{"d":set(),"status":set(),"n":0,"strict":0})
        rec["d"].add(d);rec["status"].add(s);rec["n"]+=n;rec["strict"]+=n if s=="allowed" else 0
        per[d]["segments"]+=n;per[d]["km"]+=km;per[d][s+"_km"]+=km
    fields="highway access vehicle motor_vehicle hgv oneway maxweight maxheight maxwidth maxaxleload bridge tunnel layer junction".split()
    rel=collections.defaultdict(list)
    for rid,mem in db.execute("select id,members from restriction"):
        for typ,w,role in json.loads(mem):
            if typ=="w":rel[w].append(str(rid))
    for r in db.execute("select * from way order by id"):
        tags=json.loads(r["tags"]); wid=r["id"];rec=byway.get(wid,{"d":set(),"status":set(),"n":0,"strict":0})
        for d in rec["d"]:
            per[d]["ways"]+=1
        if rec["strict"]:
            for d, in db.execute("select distinct district from seg where way=? and status='allowed'",(wid,)):
                per[d]["strict_ways"]+=1
        states[r["state"]]+=1
        ledger.append([wid,r["version"],r["name"],*map(tags.get,fields),"|".join(sorted(set(rel[wid]))),
            r["state"],r["reason"],r["mask"],rec["n"],rec["strict"],"|".join(sorted(rec["status"])),"|".join(sorted(rec["d"])),r["tags"]])
    output("road-inclusion-ledger.csv",["way","osmVersion","name",*fields,"turnRelationIds","wayAccess","reason","directionMask","clippedSegments","strictSegments","segmentStates","districts","rawTagsJSON"],ledger)
    output("turn-relations.csv",["id","rule","supported","from","via","to","members","tags"],db.execute("select * from restriction order by id"))
    grid=collections.defaultdict(lambda:[0.,0.])
    district_grid=collections.defaultdict(lambda:[0.,0.])
    step=2000
    for x,y,endx,endy,s,district in db.execute("select ax,ay,bx,by,status,district from seg"):
        dx=endx-x;dy=endy-y;l=math.hypot(dx,dy)
        cuts=[0.,1.]
        for a,b in [(x,endx),(y,endy)]:
            for k in range(math.floor(min(a,b)/step)+1,math.ceil(max(a,b)/step)):
                cuts.append((k*step-a)/(b-a))
        cuts.sort()
        for lo,hi in zip(cuts,cuts[1:]):
            t=(lo+hi)/2
            key=(math.floor((x+t*dx)/step),math.floor((y+t*dy)/step))
            for g in (grid[key],district_grid[(district,*key)]):
                g[0]+=l*(hi-lo)
                if s=="allowed":g[1]+=l*(hi-lo)
    districts={k:transform(XY.transform,shape(g)) for k,g in json.loads(DISTRICTS.read_text("utf8")).items()}
    city=shapely.union_all(list(districts.values()));shapely.prepare(city)
    west,south,east,north=city.bounds
    cells=[]
    district_cells=[]
    for i in range(math.floor(west/step),math.ceil(east/step)):
        for j in range(math.floor(south/step),math.ceil(north/step)):
            tile=box(i*step,j*step,(i+1)*step,(j+1)*step)
            if not city.intersects(tile):continue
            area=city.intersection(tile).area/1e6
            if area<=0:continue
            raw,strict=grid[i,j];cells.append((i,j,area,raw/1000,strict/1000))
            for d,g in districts.items():
                if not g.intersects(tile):continue
                piece_area=g.intersection(tile).area/1e6
                if piece_area<=0:continue
                raw_piece,strict_piece=district_grid[d,i,j]
                district_cells.append((d,i,j,piece_area,raw_piece/1000,strict_piece/1000))
                per[d]["grid_pieces"]+=1
                per[d]["raw_blank_pieces"]+=int(raw_piece==0)
                per[d]["strict_blank_pieces"]+=int(strict_piece==0)
    p95=float(np.percentile([km/area for i,j,area,km,_ in cells if area>=1],95))
    output("grid-2km.csv",["utm50EIndex","utm50NIndex","cityKm2","rawKm","strictKm","densityFlag"],[(i,j,a,r,s,"raw_blank" if not r else "strict_blank" if not s else "covered") for i,j,a,r,s in cells])
    output("district-grid-2km.csv",["district","utm50EIndex","utm50NIndex","districtKm2","rawKm","strictKm"],district_cells)
    # High densities are candidates for review, including dual carriageways.
    output("high-density-cells.csv",["utm50EIndex","utm50NIndex","kmPerKm2","p95"],[(i,j,r/a,p95) for i,j,a,r,s in cells if a>=1 and r/a>=p95])
    cols=["ways","strict_ways","segments","km","allowed_km","unknown_km","conditional_km","denied_km","excluded_km","missing_km","grid_pieces","raw_blank_pieces","strict_blank_pieces"]
    output("district-coverage.csv",["district","areaKm2",*cols],[(d,round(g.area/1e6,3),*[round(per[d][k],4) for k in cols]) for d,g in districts.items()])
    fig,axes=plt.subplots(1,2,figsize=(12,7),layout="constrained")
    for ax,field,title in zip(axes,[3,4],["All mapped highway lines","Explicit truck access subset"]):
        patches=[Rectangle((c[0]*2,c[1]*2),2,2) for c in cells]
        pc=PatchCollection(patches,cmap="viridis",norm=LogNorm(vmin=.02,vmax=20),linewidths=0)
        pc.cmap=pc.cmap.copy();pc.cmap.set_bad("#e6e8eb")
        pc.set_array(np.ma.masked_equal([c[field]/c[2] for c in cells],0))
        ax.add_collection(pc)
        for d,g in districts.items():
            polys=g.geoms if g.geom_type=="MultiPolygon" else [g]
            for poly in polys:
                xx,yy=poly.exterior.xy;ax.plot(np.array(xx)/1000,np.array(yy)/1000,color="#414a52",lw=.45)
        ax.autoscale();ax.set_aspect("equal");ax.set_title(title);ax.set_xlabel("UTM 50N easting (km)")
    axes[0].set_ylabel("Northing (km)")
    fig.colorbar(pc,ax=axes,label="Road km / city km² (2 km cells); gray = zero",shrink=.68)
    fig.suptitle("Wuhan road coverage  |  13 districts  |  OSM 2026-12-01")
    fig.text(.02,.014,"© OpenStreetMap contributors · ODbL 1.0   /   Geofabrik Hubei   /   Candidate network")
    fig.savefig(HERE/"coverage-map.png",dpi=150);plt.close(fig)
    report=dict(wayStates=dict(states),strictWays=sum(r["strict"]>0 for r in byway.values()),components=components(db),
        meta={r[0]:json.loads(r[1]) for r in db.execute("select * from meta")},
        gridCells=len(cells),blankRaw=sum(c[3]==0 for c in cells),blankStrict=sum(c[4]==0 for c in cells),
        highDensityCells=sum(a>=1 and r/a>=p95 for i,j,a,r,s in cells),highDensityCutoff=p95,
        sharedLayerNodes=db.execute("""select count(*) from (select node from (select u node,layer from seg join way on seg.way=way.id union all select v,layer from seg join way on seg.way=way.id) where node>0 group by node having count(distinct coalesce(nullif(layer,''),'0'))>1)""").fetchone()[0],
        sameXYDistinctNode=db.execute("""select count(*) from (select x,y from (select ax x,ay y,u n from seg union all select bx,by,v from seg) where n>0 group by x,y having min(n)<>max(n))""").fetchone()[0])
    (HERE/"coverage-summary.json").write_text(json.dumps(report,indent=2,ensure_ascii=False),"utf8")
if __name__=="__main__":main()
