"""Topology and observed river crossings. Use dated PBF centerlines independent of bridge names."""
import gzip
import json
from functools import lru_cache
from study import network
from replay import EVIDENCE,save_csv
import osmium
import shapely
from shapely.geometry import LineString

class Rivers(osmium.SimpleHandler):
    def __init__(self):
        super().__init__();self.names=[];self.lines=[]
    def way(self,w):
        name=w.tags.get("name","")
        if w.tags.get("waterway")!="river" or name not in {"长江","汉江","汉水"}:return
        points=[(n.lon,n.lat) for n in w.nodes if n.location.valid()]
        if len(points)>1:
            self.names.append("汉江" if name=="汉水" else name);self.lines.append(LineString(points))
def main():
    rivers=Rivers();rivers.apply_file(str(network.SOURCE),locations=True,idx="flex_mem")
    assert set(rivers.names)=={"长江","汉江"}
    tree=shapely.STRtree(rivers.lines)
    @lru_cache(150000)
    def cuts(a,b):
        if a==b:return ()
        line=LineString([a,b]);hits=[]
        for i in tree.query(line,predicate="intersects"):
            cross=line.intersection(rivers.lines[i])
            for pt in shapely.get_parts(cross):
                if pt.geom_type=="Point":
                    hits.append((line.project(pt,normalized=True),rivers.names[i],tuple(pt.coords[0])))
        return sorted(hits)
    rows=[]
    for file in sorted((EVIDENCE/"witnesses").glob("*.gz")):
        result=json.load(gzip.open(file));baseline=None
        for s,rep in result["scenarios"].items():
            for n,r in enumerate(rep["routes"]):
                crossings=[];previous=None;position=0.
                for e in r["edges"]:
                    for f,river,xy in cuts(*map(tuple,e["coordinates"])):
                        at=position+f*e["meters"]
                        if previous is None or previous[0]!=river or abs(previous[1]-at)>.01:
                            crossings.append({"river":river,"sid":e["sid"],"way":e["way"],"road":e["name"],"lonLat":xy})
                        previous=(river,at)
                    position+=e["meters"]
                if s=="S0" and n==0:baseline=len(crossings)
                rows.append(dict(id=file.name[:6],scenario=s,candidate=n+1,repeatedDirected=r["repeatedDirected"],
                    reverseRetraces=r["reverseRetraces"],revisitedTopologyNodes=r["revisitedNodes"],sharpBends=r["hairpins"],turns=r["turns"],
                    servicePct=100*r["serviceMeters"]/r["meters"] if r["meters"] else 0,
                    additionalMeters=r["deltaMeters"],additionalPct=r["detourPct"],riverCenterlineHits=len(crossings),
                    additionalRiverHits=len(crossings)-baseline if baseline is not None else None,riverEvidence=json.dumps(crossings,ensure_ascii=False),
                    loopChecks=json.dumps(r.get("loopChecks"),ensure_ascii=False)))
    save_csv("route-metrics.csv",rows)
    print(len(rows),"route metrics;",len(rivers.lines),"named river centerline ways")
if __name__=="__main__":main()

