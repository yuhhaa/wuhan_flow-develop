"""Immutable edge-state adjacency; native shortest path and Python time labels use the same turns."""
import ctypes
import json
import math
from functools import lru_cache
import numpy as np
import shapely
from study import HERE, Arc, LL, speed
from access import HELD, node_holds, turning_nodes, way_evidence, admitted

def index(sid,sign): return sid*2+int(sign<0)

class Network:
    def __init__(self,db):
        self.db=db
        self.ways={r["id"]:(json.loads(r["tags"]),r["reason"],r["highway"]) for r in db.execute("select * from way")}
        from turn_rules import inventory,turn_mask
        for way in inventory(db)[1]:
            if way in self.ways and self.ways[way][1]=="unsupported_turn_relation":self.ways[way]=(self.ways[way][0],"decoded_same_way_turn",self.ways[way][2])
        dtype=[(k,"i8") for k in ("id","way","seq","u","v","mask")]+[(k,"f8") for k in ("ax","ay","bx","by","lo","hi")]
        fields=",".join(k for k,_ in dtype)
        data=np.fromiter((tuple(r) for r in db.execute("select "+fields+" from seg order by id")),dtype=dtype)
        self.s=np.zeros(data["id"].max()+1,dtype=dtype)
        self.s[data["id"]]=data
        self.n=len(self.s)*2
        self.length=np.hypot(self.s["bx"]-self.s["ax"],self.s["by"]-self.s["ay"])
        self.lon,self.lat=LL.transform(self.s["ax"],self.s["ay"])
        self.end_lon,self.end_lat=LL.transform(self.s["bx"],self.s["by"])
        self.level_speed=np.array([speed(self.ways[w][2]) if w else 18 for w in self.s["way"]])
        self.weights={"distance":self.length,"time":self.length*3.6/self.level_speed}
        for energy,factor in (("electric",55),("fuel",63.6)):
            self.weights[energy]=self.length/100000*factor*(1+.00065*(self.level_speed-35)**2)
        self.physical=~np.isin(self.s["id"],list(HELD))
        masks=self.s["mask"]
        # Candidate transitions use source node IDs only. Exact XY overlaps never join two levels.
        u=np.stack([self.s["u"],self.s["v"]],axis=1).ravel()
        v=np.stack([self.s["v"],self.s["u"]],axis=1).ravel()
        arcs=np.flatnonzero(np.stack([masks&1,masks&2],axis=1).ravel()).astype("i4")
        order=arcs[np.argsort(u[arcs],kind="stable")]
        nodes=u[order]
        starts=np.searchsorted(nodes,v[arcs])
        counts=np.searchsorted(nodes,v[arcs],side="right")-starts
        a=np.repeat(arcs,counts)
        b=order[np.repeat(starts-np.cumsum(counts)+counts,counts)+np.arange(len(a))]
        self.raw_from=a;self.raw_to=b
        self.u=u;self.v=v
        legal=turn_mask(self,a,b)&~np.isin(v[a],list(node_holds()))
        self.neighbors=np.ascontiguousarray(b[legal],dtype="i4")
        self.offsets=np.r_[0,np.cumsum(np.bincount(a[legal],minlength=self.n))].astype("i4")
        to=self.neighbors
        reverse_order=np.argsort(to,kind="stable")
        self.before=np.ascontiguousarray(a[legal][reverse_order],dtype="i4")
        self.reverse_offsets=np.r_[0,np.cumsum(np.bincount(to,minlength=self.n))].astype("i4")
        from pathlib import Path
        import hashlib
        binary=HERE/"phase22-search.dll"
        self.binary_hash=hashlib.sha256(binary.read_bytes()).hexdigest()
        if self.binary_hash!=(HERE/"native.sha256").read_text("ascii").split()[0]:raise RuntimeError("本机搜索库指纹不符")
        library=ctypes.CDLL(str(binary))
        self.corridors=library.corridors
        self.corridors.argtypes=[ctypes.c_void_p]*12+[ctypes.c_double,ctypes.c_void_p]
        self.corridors.restype=ctypes.c_int
        self.resources=library.resources
        self.resources.argtypes=[ctypes.c_void_p]*12+[ctypes.c_double,ctypes.c_void_p,ctypes.c_void_p]
        self.resources.restype=ctypes.c_int
        self.bounds=library.bounds
        self.bounds.argtypes=[ctypes.c_int,*[ctypes.c_void_p]*4,ctypes.c_int,ctypes.c_double,ctypes.c_void_p]
        self.bounds.restype=None
        self.native=library.shortest
        self.native.argtypes=[ctypes.c_int,*[ctypes.c_void_p]*4,ctypes.c_int,ctypes.c_int,ctypes.c_void_p]
        self.output=np.empty(self.n,dtype="i4")

    @lru_cache(8)
    def usable(self,mode,vehicle,mass):
        eligible=[w for w,(tags,reason,_) in self.ways.items() if admitted(way_evidence(tags,reason,vehicle,mass),mode)]
        return np.repeat(self.physical & np.isin(self.s["way"],eligible),2).astype("u1")

    @lru_cache(16)
    def affected(self,encoded):
        rule=json.loads(encoded); geom=shapely.from_geojson(json.dumps(rule["geometry"]))
        w,s,e,n=geom.bounds
        ix=np.flatnonzero((np.minimum(self.lon,self.end_lon)<=e)&(np.maximum(self.lon,self.end_lon)>=w)&
                          (np.minimum(self.lat,self.end_lat)<=n)&(np.maximum(self.lat,self.end_lat)>=s))
        lines=shapely.linestrings(np.stack([np.column_stack([self.lon[ix],self.lat[ix]]),
                                            np.column_stack([self.end_lon[ix],self.end_lat[ix]])],axis=1))
        mask=np.zeros(self.n//2,dtype=bool)
        mask[ix]=shapely.relate_pattern(lines,geom,"T********")
        directed=np.repeat(mask,2)
        for key,included in (("includeSegments",True),("excludeSegments",False)):
            for signed in rule.get(key,[]):directed[index(abs(signed),signed)]=included
        return directed

    @lru_cache(60000)
    def arc(self,i):
        sid=i//2;sign=1 if i%2==0 else -1
        r=self.s[sid];a=(self.lon[sid],self.lat[sid]);b=(self.end_lon[sid],self.end_lat[sid])
        u,v,lo,hi=int(r["u"]),int(r["v"]),float(r["lo"]),float(r["hi"])
        if sign<0:a,b,u,v,lo,hi=b,a,v,u,hi,lo
        return Arc(sid,sign,int(r["way"]),int(r["seq"]),u,v,a,b,lo,hi,self.length[sid],self.ways[r["way"]][2])

class Trip:
    def __init__(self,net,o,d,mask):
        self.net=net;self.mask=mask
        self.i=index(o["sid"],o["direction"]);self.j=index(d["sid"],d["direction"])
        a=net.arc(self.i);b=net.arc(self.j)
        x=o["fraction"] if a.sign==1 else 1-o["fraction"]
        y=d["fraction"] if b.sign==1 else 1-d["fraction"]
        self.first=a.cut(x,1,"O",a.v);self.last=b.cut(0,y,b.u,"D")
        self.direct=a.cut(x,y,"O","D") if self.i==self.j and x<=y else None

    def static(self,objective,mask,allowed_cut,weights=None):
        if self.direct and allowed_cut(self.direct): return [self.direct]
        if not allowed_cut(self.first) or not allowed_cut(self.last):return []
        net=self.net
        ptr=lambda a:a.ctypes.data
        count=net.native(net.n,ptr(net.offsets),ptr(net.neighbors),ptr(net.weights[objective] if weights is None else weights),
                         ptr(mask),self.i,self.j,ptr(net.output))
        return [self.first,*[net.arc(int(i)) for i in net.output[:count]],self.last] if count>=0 else []

    def lower_bounds(self,objective):
        net=self.net
        weight=net.weights[objective]
        partial=weight[self.j//2]*self.last.meters/net.length[self.j//2]
        lower=np.empty(net.n,dtype="f8")
        net.bounds(net.n,net.reverse_offsets.ctypes.data,net.before.ctypes.data,weight.ctypes.data,self.mask.ctypes.data,self.j,partial,lower.ctypes.data)
        return lower

    def next(self,edge):
        if edge is None:return [self.first,self.direct] if self.direct else [self.first]
        i=index(edge.sid,edge.sign);net=self.net
        return [self.last if j==self.j else net.arc(int(j)) for j in net.neighbors[net.offsets[i]:net.offsets[i+1]] if self.mask[j]]

