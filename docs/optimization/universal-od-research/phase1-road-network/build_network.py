"""Build a new, independent highway research database from the dated local OSM PBF."""
import collections
import hashlib
import json
import sqlite3
import sys
from pathlib import Path
from network import HERE, SOURCE, DISTRICTS, XY, VERSION, DB, LIMIT, ACCESS, direction, access
import osmium
import shapely
from shapely.geometry import shape, LineString
from shapely.ops import transform

def sha(p):
    with p.open("rb") as f:return hashlib.file_digest(f,"sha256").hexdigest()

class RestrictionInventory(osmium.SimpleHandler):
    def __init__(self):
        super().__init__()
        self.rules=[]; self.held=set(); self.node_limits=set()
    def node(self,n):
        if any(t.k=="barrier" or t.k.split(":")[0] in (*ACCESS,*LIMIT,"goods","traffic_sign") for t in n.tags):
            self.node_limits.add(n.id)
    def relation(self,r):
        tags=dict(r.tags)
        if not (tags.get("type","").startswith("restriction") or "restriction" in tags):return
        members=[(m.type,m.ref,m.role) for m in r.members]
        f=[n for t,n,k in members if k=="from" and t=="w"]
        v=[n for t,n,k in members if k=="via" and t=="n"]
        to=[n for t,n,k in members if k=="to" and t=="w"]
        rule=tags.get("restriction","")
        supported=(len(members)==3 and len(f)==len(v)==len(to)==1 and f!=to and
             tags.get("type")=="restriction" and (rule.startswith("no_") or rule.startswith("only_")) and
             not any(k=="except" or ":" in k for k in tags))
        if not supported:self.held.update(n for t,n,k in members if t=="w")
        self.rules.append((r.id,rule,int(supported),f[0] if f else None,v[0] if v else None,to[0] if to else None,members,tags))

def pieces(geom):
    if geom.is_empty:return
    if geom.geom_type=="LineString":yield geom
    elif hasattr(geom,"geoms"):
        for p in geom.geoms:yield from pieces(p)

class Roads(osmium.SimpleHandler):
    def __init__(self,db,inventory):
        super().__init__()
        self.db=db;self.inventory=inventory;self.ways=set();self.anomaly=collections.Counter()
        raw=json.loads(DISTRICTS.read_text("utf8"))
        self.districts=list(raw)
        self.geo=[shape(g) for g in raw.values()]
        self.tree=shapely.STRtree(self.geo)
        for g in self.geo:shapely.prepare(g)
        self.bounds=shapely.union_all(self.geo).bounds
        self.cut_id=0
    def way(self,w):
        if "highway" not in w.tags:return
        nodes=[(n.ref,n.lon,n.lat) for n in w.nodes if n.location.valid()]
        if len(nodes)!=len(w.nodes) or len(nodes)<2:
            self.anomaly["unlocatable_source_way_province"]+=1;return
        xs=[n[1] for n in nodes]; ys=[n[2] for n in nodes]
        west,south,east,north=self.bounds
        if max(xs)<west or min(xs)>east or max(ys)<south or min(ys)>north:return
        line=LineString(zip(xs,ys))
        hits=self.tree.query(line,predicate="intersects")
        if not len(hits):return
        tags=dict(w.tags);state,reason=access(tags,w.id in self.inventory.held)
        mask=direction(tags)
        ax,ay=XY.transform(xs,ys)
        whole=next((int(i) for i in hits if self.geo[i].covers(line)),None)
        segments=[]
        for j,(u,v) in enumerate(zip(nodes,nodes[1:])):
            if u[1:]==v[1:]:
                self.anomaly["zero_length_segment"]+=1;continue
            parts=[]
            if whole is not None:parts=[(0.,1.,whole)]
            else:
                edge=LineString([u[1:],v[1:]])
                for i in hits:
                    for cut in pieces(edge.intersection(self.geo[i])):
                        if cut.length>0:
                            ends=[edge.project(shapely.Point(p),normalized=True) for p in (cut.coords[0],cut.coords[-1])]
                            parts.append((*sorted(ends),int(i)))
            # Split at administrative boundaries only along the same original OSM segment.
            # Rounded parametric positions identify a cut on this segment, never a nearby road.
            cuts={0.:u[0],1.:v[0]}
            intervals=sorted({round(a,12) for lo,hi,i in parts for a in (lo,hi)})
            for lo,hi in zip(intervals,intervals[1:]):
                mid=(lo+hi)/2
                owners=[i for a,b,i in parts if a<=mid<=b]
                if not owners:continue
                for t in (lo,hi):
                    if t not in cuts:
                        self.cut_id-=1;cuts[t]=self.cut_id
                status=state
                if state=="allowed" and (cuts[lo] in self.inventory.node_limits or cuts[hi] in self.inventory.node_limits):
                    status="conditional"
                dx=ax[j+1]-ax[j];dy=ay[j+1]-ay[j]
                segments.append((w.id,j,cuts[lo],cuts[hi],lo,hi,ax[j]+lo*dx,ay[j]+lo*dy,
                  ax[j]+hi*dx,ay[j]+hi*dy,self.districts[min(owners)],mask,status))
        # Keep boundary touches in the ledger even when no positive-length line lies in the city.
        self.ways.add(w.id)
        self.db.execute("insert into way values (?,?,?,?,?,?,?,?,?,?,?)",(w.id,tags.get("name",""),tags["highway"],
          tags.get("layer",""),tags.get("bridge",""),tags.get("tunnel",""),mask,state,reason,json.dumps(tags,ensure_ascii=False),w.version))
        self.db.executemany("insert into seg(way,seq,u,v,lo,hi,ax,ay,bx,by,district,mask,status) values (?,?,?,?,?,?,?,?,?,?,?,?,?)",segments)

def main():
    dst=Path(sys.argv[1]) if len(sys.argv)>1 else DB
    if dst.exists():raise FileExistsError(dst)
    if sha(SOURCE)!="af20476662a63add65717b8dd39faf2c8c721eb8e77ac80410130ef34de531b8":raise ValueError("unexpected source hash")
    inv=RestrictionInventory();inv.apply_file(str(SOURCE))
    db=sqlite3.connect(dst.with_suffix(".building"))
    try:
        db.executescript("""
          create table way(id integer primary key,name,highway,layer,bridge,tunnel,mask,state,reason,tags,version);
          create table seg(id integer primary key,way integer,seq integer,u integer,v integer,lo real,hi real,ax real,ay real,bx real,by real,district,mask integer,status);
          create table restriction(id integer primary key,rule,supported,from_way,via_node,to_way,members,tags);
          create table meta(key primary key,value);
        """)
        roads=Roads(db,inv);roads.apply_file(str(SOURCE),locations=True,idx="flex_mem")
        for rid,rule,ok,f,v,t,members,tags in inv.rules:
            if any(kind=="w" and n in roads.ways for kind,n,k in members):
                db.execute("insert into restriction values (?,?,?,?,?,?,?,?)",(rid,rule,ok,f,v,t,json.dumps(members),json.dumps(tags,ensure_ascii=False)))
        db.executescript("""create index wayseg on seg(way,seq);create index seg_u on seg(u);create index seg_v on seg(v);
            create index turns on restriction(from_way,via_node);
            create virtual table box using rtree(id,xmin,xmax,ymin,ymax);
            insert into box select id,min(ax,bx),max(ax,bx),min(ay,by),max(ay,by) from seg;""")
        with osmium.io.Reader(str(SOURCE)) as reader:
            stamp=reader.header().get("osmosis_replication_timestamp")
        for k,v in dict(version=VERSION,pbf_sha256=sha(SOURCE),district_sha256=sha(DISTRICTS),
                snapshot=stamp,anomalies=dict(roads.anomaly),boundary_nodes=-roads.cut_id).items():
            db.execute("insert into meta values (?,?)",(k,json.dumps(v)))
        db.commit()
    finally:db.close()
    dst.with_suffix(".building").rename(dst)
    print(dst,flush=True)
if __name__=="__main__":main()
