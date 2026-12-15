"""Intersect every physical centerline with the LT-01 interior in the planner's WGS84 geometry."""
from adapter.paths import DB, META, OUT, ROOT, load, ro, write
import csv
from collections import Counter
import numpy as np
import shapely
from exact_geometry import ExactPolygon
from pyproj import Transformer
from shapely.geometry import shape

REGIONS = ROOT / "web/public/geo/regions.geojson"
def polygon():
    return shape(next(f["geometry"] for f in load(REGIONS)["features"] if f["properties"]["code"]=="LT-01"))

def inventory(label, path):
    db=ro(path); zone=polygon(); boundary=zone.boundary; exact=ExactPolygon(zone)
    project=Transformer.from_crs(32650,4326,always_xy=True)
    west,south,east,north=zone.bounds
    cur=db.execute("select s.id,s.way,s.seq,s.ax,s.ay,s.bx,s.by,w.mask from seg s join way w on w.id=s.way order by s.id")
    counts=Counter()
    with (OUT/"runs"/(label+"-lt01.csv")).open("w",newline="",encoding="utf8") as f:
        w=csv.writer(f);w.writerow(["sid","way","seq","direction","enterFraction","leaveFraction"])
        while batch:=cur.fetchmany(25000):
            ar=np.array([tuple(r) for r in batch]);x,y=project.transform(ar[:,3],ar[:,4]);X,Y=project.transform(ar[:,5],ar[:,6])
            counts["physical"]+=len(batch)
            ix=np.flatnonzero((np.minimum(x,X)<=east)&(np.minimum(y,Y)<=north)&(np.maximum(x,X)>=west)&(np.maximum(y,Y)>=south))
            if not len(ix):continue
            lines=shapely.linestrings(np.stack([np.column_stack((x[ix],y[ix])),np.column_stack((X[ix],Y[ix]))],axis=1))
            inner=shapely.relate_pattern(lines,zone,"T********")
            counts["touchOnly"]+=int(np.count_nonzero(shapely.intersects(lines,zone)&~inner))
            near_boundary=shapely.dwithin(lines,boundary,1e-10)
            for j in np.flatnonzero(inner | near_boundary):
                r=batch[ix[j]]; line=lines[j]
                if near_boundary[j]:
                    intervals=exact.spans(*line.coords)
                    counts["exactBoundaryTests"]+=1
                else:intervals=[(0.,1.)]
                if not intervals:
                    counts['nearBoundaryWithoutInterior']+=1
                    continue
                counts["physicalInside"]+=1
                for sign,bit in ((1,1),(-1,2)):
                    if r["mask"]&bit:
                        counts["directedInside"]+=1
                        for a,b in intervals:
                            u,v=(a,b) if sign==1 else (1-b,1-a)
                            w.writerow((r["id"],r["way"],r["seq"],sign,u,v));counts["intervals"]+=1
    db.close()
    return dict(network=label,**counts)

if __name__=="__main__":
    write(OUT/"runs/lt01-summary.csv",[inventory("old",ROOT/META["old_db"]),inventory("new",DB)])

