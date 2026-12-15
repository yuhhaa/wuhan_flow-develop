"""Directed segment-state reachability. No time, cost, policy search or production worker."""
from collections import defaultdict, deque
from functools import lru_cache
import numpy as np
from scipy.sparse import csr_matrix
from scipy.sparse.csgraph import connected_components, breadth_first_order

class Topology:
    def __init__(self, db, strict):
        predicate="s.status='allowed'" if strict else """w.state in ('unknown','allowed','conditional')
          and w.reason!='unsupported_turn_relation'"""
        records=db.execute(f"""select s.id,s.u,s.v,s.way,s.mask from seg s join way w on w.id=s.way
          where {predicate} and s.mask>0 order by s.id""")
        dt=[(k,"i8") for k in ("sid","u","v","way","mask")]
        data=np.fromiter((tuple(r) for r in records),dtype=dt)
        f=data[data["mask"]&1!=0]; r=data[data["mask"]&2!=0]
        self.signed=np.r_[f["sid"],-r["sid"]]
        self.u=np.r_[f["u"],r["v"]];self.v=np.r_[f["v"],r["u"]]
        way=np.r_[f["way"],r["way"]]
        limit=int(db.execute("select max(id) from seg").fetchone()[0])+1
        self.ids=np.full(2*limit+1,-1,dtype="i4")
        self.ids[self.signed]=np.arange(len(self.u))
        inc=self.u.argsort(kind="stable")
        start=np.searchsorted(self.u[inc],self.v)
        end=np.searchsorted(self.u[inc],self.v,side="right")
        left=[];right=[]
        for k in range(int((end-start).max(initial=0))):
            i=np.flatnonzero(start+k<end)
            j=inc[start[i]+k]
            valid=self.u[i]!=self.v[j]
            left.append(i[valid]);right.append(j[valid])
        a=np.concatenate(left) if left else np.array([],int)
        b=np.concatenate(right) if right else np.array([],int)
        ok=np.ones(len(a),bool)
        order=self.v[a].argsort(kind="stable")
        turn_nodes=self.v[a][order]
        for rule,fr,via,to in db.execute("select rule,from_way,via_node,to_way from restriction where supported=1"):
            idx=order[np.searchsorted(turn_nodes,via):np.searchsorted(turn_nodes,via,side="right")]
            same_from=way[a[idx]]==fr
            to_match=way[b[idx]]==to
            ok[idx[same_from & (to_match if rule.startswith("no_") else ~to_match)]]=False
        n=len(self.u)
        self.edges=csr_matrix((np.ones(ok.sum(),np.int8),(a[ok],b[ok])),shape=(n,n))
        self.count,self.labels=connected_components(self.edges,directed=True,connection="strong")
        self.sizes=np.bincount(self.labels)
        src=self.labels[a[ok]];dst=self.labels[b[ok]]
        boundary=src!=dst
        self.dag=csr_matrix((np.ones(boundary.sum(),bool),(src[boundary],dst[boundary])),shape=(self.count,self.count))
        self.frontier=lru_cache(128)(self._reachable)
    def _reachable(self, source):
        return set(breadth_first_order(self.dag,source,directed=True,return_predecessors=False))
    def index(self,c):
        return int(self.ids[c["direction"]*c["sid"]])
    @staticmethod
    def downstream(a,b):
        return a["direction"]*(b["fraction"]-a["fraction"])>=0
    def reaches(self,a,b):
        i,j=self.index(a),self.index(b)
        if i<0 or j<0:return False
        x,y=self.labels[i],self.labels[j]
        if i==j and not self.downstream(a,b):return self.sizes[x]>1
        return x==y or y in self.frontier(int(x))
    def witness(self,a,b):
        if not self.reaches(a,b):return []
        i,j=self.index(a),self.index(b)
        if i==j and self.downstream(a,b):return [int(self.signed[i])]
        starts=[i] if i!=j else self.edges.indices[self.edges.indptr[i]:self.edges.indptr[i+1]]
        for root in starts:
            order,parent=breadth_first_order(self.edges,int(root),directed=True)
            if j!=root and parent[j]<0:continue
            path=[j]
            while path[-1]!=root:path.append(int(parent[path[-1]]))
            path.reverse()
            if i==j:path.insert(0,i)
            return self.signed[path].tolist()
        return []
