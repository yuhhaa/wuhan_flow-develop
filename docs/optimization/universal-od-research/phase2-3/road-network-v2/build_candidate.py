"""Build an isolated versioned Wuhan highway database. Paths in the manifest are repo-relative."""
import argparse
import hashlib
import json
import math
import os
import re
import sqlite3
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[4]
M = json.loads((HERE / "input-manifest.json").read_bytes())
sys.path.insert(0, str(ROOT / "tmp/citywide-lod1-audit/pylib"))
sys.path.insert(0, str(HERE.parents[1] / "phase1-road-network"))
import osmium
import shapely
from shapely.geometry import LineString, Point, shape
from network import CAR, direction, XY

def sha(path):
    with Path(path).open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()

def packed(obj):
    return json.dumps(obj, ensure_ascii=False, separators=(",", ":"), sort_keys=True)

def check(path, digest):
    if sha(path) != digest:
        raise ValueError(f"SHA-256 mismatch: {path}")

LIMITS = {"maxweight", "maxheight", "maxwidth", "maxaxleload", "maxlength", "maxweightrating", "maxweight:hgv"}
MODES = {"hgv","goods","access","vehicle","motor_vehicle","oneway"}
def permission(t):
    road = t["highway"]
    if road == "road" or not road:
        return "missing", "unspecified road class"
    if road not in CAR or t.get("area") == "yes":
        return "excluded", "outside motor line profile"
    if not direction(t):
        return "unparsed", "unrecognized direction"
    qualifiers = [k for k in t if
                  (k.split(":")[0] in LIMITS and t[k]!="none" and not k.endswith(":signed")) or
                  (":" in k and k.split(":")[0] in MODES and k not in ("oneway:foot","oneway:bicycle")) or
                  (k in {"permit","hazmat","access_control","locked","seasonal","construction"} and t[k]!="no")]
    if qualifiers:
        numeric = [t[k] for k in qualifiers if k in LIMITS]
        if any(not re.fullmatch(r"\d+(?:\.\d+)?(?:\s*(?:t|m|kg))?",v) for v in numeric):
            return "unparsed", "dimension/weight value needs interpretation: "+",".join(qualifiers)
        return "conditional", "vehicle/time/direction/size or other qualifier: "+",".join(qualifiers)
    key = next((k for k in ("hgv","motor_vehicle","vehicle","access") if k in t), None)
    if key is None:
        return "unknown", "no HGV-specific positive evidence"
    value=t[key]
    if value in ("no","private"):
        if key!="hgv" and "goods" in t and t["goods"] not in ("no","private"):
            return "conditional","goods exception requires vehicle classification"
        return "denied", f"{key}={value}"
    if value in ("yes","designated","permissive"):
        if key=="hgv":
            return "allowed", f"hgv={value}; explicit HGV scope"
        return "unknown", f"{key}={value}; general access only"
    if value in ("delivery","destination","customers","agricultural","forestry","permit"):
        return "conditional", f"{key}={value}"
    return "unparsed", f"{key}={value}"

SCHEMA = """
pragma user_version=2;
create table meta(key text primary key,value text not null);
create table district(id integer primary key,name text unique,geometry text not null);
create table node(id integer primary key,lon real,lat real,tags text not null,hold integer not null);
create table way(id integer primary key,version integer,name text,highway text,mask integer,
 bridge text,tunnel text,layer text,level text,junction text,is_link integer,tags text,
 access_state text,reason text,raw_m real,clipped_m real);
create table way_node(way integer references way,seq integer,node integer references node,
 primary key(way,seq)) without rowid;
create table way_district(way integer references way,d integer references district,
 primary key(way,d)) without rowid;
create table seg(id integer primary key,way integer references way,seq integer,
 u integer references node,v integer references node,lo real,hi real,ax real,ay real,bx real,by real,
 owner integer references district,m real check(m>0),unique(way,seq,lo,hi));
create table seg_district(seg integer references seg,d integer references district,primary key(seg,d)) without rowid;
create table arc(id integer primary key,seg integer references seg,sign integer check(sign in(-1,1)),
 u integer references node,v integer references node, unique(seg,sign));
create virtual table box using rtree(id,xmin,xmax,ymin,ymax);
create table restriction(id integer primary key,version integer,tags text,members text,rule text,scope text,
 status text,reason text,f integer,via integer,t integer);
create table restriction_way(rid integer references restriction,way integer references way,
 primary key(rid,way)) without rowid;
create table turn_block(rid integer references restriction,src integer references arc,dst integer references arc,
 primary key(src,dst,rid)) without rowid;
create table anomaly(kind text,way integer,seq integer,detail text);
create index segowner on seg(owner);
create index arcfrom on arc(u);
create index arcto on arc(v);
create index arcseg on arc(seg);
create index restricted_way on restriction_way(way);
create view held_way as select distinct rw.way from restriction_way rw join restriction r on rw.rid=r.id where r.status='held';
create view topology_transition as select a.id src,b.id dst from arc a join arc b on a.v=b.u;
create view research_transition as select a.id src,b.id dst,w.access_state from_access,y.access_state to_access from arc a join arc b on a.v=b.u
 join seg s on a.seg=s.id join seg z on b.seg=z.id
 join way w on w.id=s.way join way y on y.id=z.way join node n on n.id=a.v
 where n.hold=0 and w.access_state not in ('denied','excluded','unparsed','missing','conditional')
 and y.access_state not in ('denied','excluded','unparsed','missing','conditional')
 and not exists(select 1 from held_way where way in (s.way,z.way))
 and not exists(select 1 from turn_block where src=a.id and dst=b.id);
create view candidate_transition as select src,dst from research_transition where from_access='allowed' and to_access='allowed';
"""
class Inventory(osmium.SimpleHandler):
    def __init__(self):
        super().__init__()
        self.nodes={}
        self.rules=[]
    def node(self,n):
        if len(n.tags):
            tags=dict(n.tags)
            hold=any(k.split(":")[0] in MODES|LIMITS|{"barrier","traffic_sign","permit","locked","construction","goods"} for k in tags)
            self.nodes[n.id]=(packed(tags),int(hold))
    def relation(self,r):
        if r.tags.get("type","").startswith("restriction") or "restriction" in r.tags:
            self.rules.append((r.id,r.version,dict(r.tags),[(m.type,m.ref,m.role) for m in r.members]))

class Roads(osmium.SimpleHandler):
    def __init__(self,db,districts,inventory):
        super().__init__()
        self.db=db
        self.inventory=inventory
        self.polys=[shape(g) for g in districts.values()]
        assert len(self.polys)==13 and all(p.is_valid for p in self.polys)
        self.tree=shapely.STRtree(self.polys)
        self.bounds=shapely.total_bounds(self.polys)
        for p in self.polys: shapely.prepare(p)
        self.cut=0
        self.nways=0

    def way(self,w):
        if "highway" not in w.tags:return
        if len(w.nodes)<2 or any(not n.location.valid() for n in w.nodes):
            raise ValueError(f"invalid source geometry {w.id}")
        nodes=[(n.ref,n.lon,n.lat) for n in w.nodes]
        ids,x,y=zip(*nodes)
        west,south,east,north=self.bounds
        if max(x)<west or min(x)>east or max(y)<south or min(y)>north:return
        hits=sorted(map(int,self.tree.query(LineString(zip(x,y)),predicate="intersects")))
        if not hits:return
        line=LineString(zip(x,y))
        fast=len(hits)==1 and self.polys[hits[0]].covers(line)
        ax,ay=XY.transform(x,y)
        lengths=[math.hypot(b-a,d-c) for a,b,c,d in zip(ax,ax[1:],ay,ay[1:])]
        t=dict(w.tags);mask=direction(t);state,reason=permission(t)
        d=self.db
        d.execute("insert into way values(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                  (w.id,w.version,t.get("name",""),t["highway"],mask,*[t.get(k,"") for k in ("bridge","tunnel","layer","level","junction")],
                   t["highway"].endswith("_link"),packed(t),state,reason,sum(lengths),0))
        d.executemany("insert or ignore into node values(?,?,?,?,?)",((i,a,b,*self.inventory.nodes.get(i,("{}",0))) for i,a,b in nodes))
        d.executemany("insert into way_node values(?,?,?)",((w.id,j,i) for j,i in enumerate(ids)))
        d.executemany("insert into way_district values(?,?)",((w.id,i) for i in hits))
        clipped=0
        for j,length in enumerate(lengths):
            if not length:
                d.execute("insert into anomaly values('zero_source_segment',?,?,?)",(w.id,j,str(ids[j])))
                continue
            if fast: parts=[(0.,1.,hits[0])]
            else:
                edge=LineString([(x[j],y[j]),(x[j+1],y[j+1])])
                parts=[]
                for i in hits:
                    for g in shapely.get_parts(edge.intersection(self.polys[i])):
                        if g.geom_type=="LineString" and g.length:
                            a,b=sorted(round(edge.project(Point(pt),normalized=True),12) for pt in (g.coords[0],g.coords[-1]))
                            if a<b:parts.append((a,b,i))
                            else:d.execute("insert into anomaly values('collapsed_interval',?,?,?)",(w.id,j,str(i)))
            breaks=sorted({v for a,b,_ in parts for v in (a,b)})
            cuts={0.:ids[j],1.:ids[j+1]}
            for lo,hi in zip(breaks,breaks[1:]):
                owners=sorted(i for a,b,i in parts if a<=(lo+hi)/2<=b)
                if not owners:continue
                for f in (lo,hi):
                    if f not in cuts:
                        self.cut-=1;cuts[f]=self.cut
                        d.execute("insert into node values(?,?,?,'{}',0)",(self.cut,x[j]+f*(x[j+1]-x[j]),y[j]+f*(y[j+1]-y[j])))
                dx=ax[j+1]-ax[j];dy=ay[j+1]-ay[j];m=(hi-lo)*length
                sid=d.execute("insert into seg(way,seq,u,v,lo,hi,ax,ay,bx,by,owner,m) values(?,?,?,?,?,?,?,?,?,?,?,?)",
                              (w.id,j,cuts[lo],cuts[hi],lo,hi,ax[j]+lo*dx,ay[j]+lo*dy,ax[j]+hi*dx,ay[j]+hi*dy,owners[0],m)).lastrowid
                d.executemany("insert into seg_district values(?,?)",((sid,i) for i in set(owners)))
                clipped+=m
        d.execute("update way set clipped_m=? where id=?",(clipped,w.id))
        if not clipped:d.execute("insert into anomaly values('boundary_touch_only',?,null,'')",(w.id,))
        self.nways+=1
        if self.nways%20000==0:print("clipped ways",self.nways,flush=True)

def classify_turn(db,tags,members,inside):
    rule=tags.get("restriction","")
    roles=[[ref for typ,ref,role in members if (typ,role)==pair] for pair in (("w","from"),("n","via"),("w","to"))]
    f,v,t=(r[0] if len(r)==1 else None for r in roles)
    blocks=[]
    if not inside:status="outside"
    elif any(k=="except" or ":" in k for k in tags) or tags.get("type")!="restriction":status="vehicle/conditional/qualified"
    elif any(typ=="w" and role=="via" for typ,_,role in members):status="via-way"
    elif None in (f,v,t) or len(members)!=3:status="incomplete or multiple roles"
    elif rule not in {p+s for p in ("no_","only_") for s in ("left_turn","right_turn","straight_on","u_turn")}:status="unknown rule"
    else:
        inc=list(db.execute("select a.id,a.seg,s.way from arc a join seg s on s.id=a.seg where a.v=? and s.way=?",(v,f)))
        out=list(db.execute("select a.id,a.seg,s.way from arc a join seg s on s.id=a.seg where a.u=?",(v,)))
        target=[a for a in out if a[2]==t]
        same=f==t and rule.endswith("u_turn")
        if not inc or not target:status="missing directed via connection"
        elif (f==t and not same) or (not same and (len(inc)!=1 or len(target)!=1)):status="ambiguous directed members"
        elif same and any(not any(b[1]==a[1] for b in target) for a in inc):status="ambiguous u-turn"
        else:
            for a in inc:
                for b in out:
                    matches=b[2]==t and (not same or a[1]==b[1])
                    if matches==rule.startswith("no_"):blocks.append((a[0],b[0]))
            status="supported"
    return status,(f,v,t),blocks

def populate(d,pbf,districts,version):
    d.executescript(SCHEMA)
    geos=json.loads(districts.read_bytes())
    d.executemany("insert into district values(?,?,?)",((i,n,packed(g)) for i,(n,g) in enumerate(geos.items())))
    inv=Inventory();inv.apply_file(str(pbf))
    roads=Roads(d,geos,inv);roads.apply_file(str(pbf),locations=True,idx="flex_mem")
    d.executescript("""
    insert into arc(seg,sign,u,v) select s.id,1,s.u,s.v from seg s join way w on w.id=s.way where w.mask&1 order by s.id;
    insert into arc(seg,sign,u,v) select s.id,-1,s.v,s.u from seg s join way w on w.id=s.way where w.mask&2 order by s.id;
    insert into box select id,min(ax,bx),max(ax,bx),min(ay,by),max(ay,by) from seg;
    """)
    ways={r[0] for r in d.execute("select id from way")}
    for rid,ver,tags,members in inv.rules:
        inside=sorted({ref for typ,ref,role in members if typ=="w" and ref in ways})
        status,roles,blocks=classify_turn(d,tags,members,inside)
        d.execute("insert into restriction values(?,?,?,?,?,?,?,?,?,?,?)",(rid,ver,packed(tags),packed(members),tags.get("restriction",""),
                  "city" if inside else "province",status if status in ("outside","supported") else "held",status,*roles))
        d.executemany("insert into restriction_way values(?,?)",((rid,w) for w in inside))
        d.executemany("insert into turn_block values(?,?,?)",((rid,a,b) for a,b in blocks))
    meta={**M,"version":version,"schema":2,"boundary_cut_nodes":-roads.cut}
    d.executemany("insert into meta values(?,?)",((k,packed(v)) for k,v in meta.items()))
    d.commit()

def main():
    cli=argparse.ArgumentParser()
    for name in ("pbf","pbf-sha256","districts","district-sha256","output","version"):cli.add_argument("--"+name,required=True)
    a=cli.parse_args();pbf=Path(a.pbf).resolve();districts=Path(a.districts).resolve();dst=Path(a.output).resolve()
    if dst.parent!=HERE/"candidate" or dst.exists():raise ValueError("use a new file inside candidate/")
    if (a.pbf_sha256,a.district_sha256,a.version)!=(M["pbf_sha256"],M["district_sha256"],M["version"]):raise ValueError("manifest contract mismatch")
    check(pbf,a.pbf_sha256);check(districts,a.district_sha256)
    with osmium.io.Reader(str(pbf)) as r:
        h=r.header()
        assert h.get("osmosis_replication_timestamp")==M["snapshot_utc"] and int(h.get("osmosis_replication_sequence_number"))==M["sequence"]
    dst.parent.mkdir(exist_ok=True)
    fd,name=tempfile.mkstemp(prefix="build-",suffix=".partial",dir=dst.parent);os.close(fd)
    db=sqlite3.connect(name)
    try:
        db.execute("pragma foreign_keys=on");populate(db,pbf,districts,a.version)
        assert db.execute("pragma integrity_check").fetchall()==[("ok",)] and not db.execute("pragma foreign_key_check").fetchall()
    finally:db.close()
    Path(name).rename(dst)
    print("published",dst.name,sha(dst),flush=True)

if __name__=="__main__":main()
