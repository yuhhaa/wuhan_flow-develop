"""Independent SCC condensation and exhaustive directed reachability; diagnostics return no relaxed path."""
from functools import lru_cache
import itertools
import numpy as np
from scipy.sparse import csr_matrix
from scipy.sparse.csgraph import connected_components,breadth_first_order
from access import source_nodes,node_holds,turning_nodes,options
from citygraph import Trip,index
from study import network

def matrix(a,b,n):
    g=csr_matrix((np.ones(len(a),dtype=np.bool_),(a,b)),shape=(n,n))
    return g

class Reach:
    def __init__(self,a,b,n):
        g=matrix(a,b,n)
        count,self.component=connected_components(g,directed=True,connection="strong")
        a=self.component[a];b=self.component[b];use=a!=b
        self.dag=matrix(a[use],b[use],count)
        self.reverse=self.dag.T.tocsr()
        self.sizes=np.bincount(self.component,minlength=count)
        self.cyclic=np.asarray(g.diagonal(),dtype=bool)

    @lru_cache(64)
    def cone(self,c,back=False):
        visits=breadth_first_order(self.reverse if back else self.dag,c,directed=True,return_predecessors=False)
        return frozenset(map(int,visits)),int(self.sizes[visits].sum())

    def possible(self,i,j,direct=False):
        if i==j:return bool(direct or self.sizes[self.component[i]]>1 or self.cyclic[i])
        return int(self.component[j]) in self.cone(int(self.component[i]))[0]

class Diagnostics:
    def __init__(self,net,mask):
        self.net=net;self.mask=mask
        ways=[w for w,(tags,reason,level) in net.ways.items() if level in network.CAR and tags.get("area")!="yes"]
        motor=np.isin(net.s["way"],ways)
        nodes,self.node_ix=np.unique(np.r_[net.s["u"],net.s["v"]],return_inverse=True)
        self.node_ix=self.node_ix.reshape(2,-1)
        physical=matrix(self.node_ix[0,motor],self.node_ix[1,motor],len(nodes))
        _,self.weak=connected_components(physical,directed=False)
        a=net.raw_from;b=net.raw_to
        use=motor[a//2]&motor[b//2];a=a[use];b=b[use]
        self.directed=Reach(a,b,net.n)
        from turn_rules import turn_mask
        legal=turn_mask(net,a,b)
        self.turns=Reach(a[legal],b[legal],net.n)
        # Keep unsigned/unknown permissions open in this diagnostic relaxation.
        # If removing proven prohibitions alone disconnects the trip, missing
        # positive truck evidence cannot explain that particular failure.
        from access import way_evidence
        denied_ways=[w for w,(tags,reason,_) in net.ways.items() if way_evidence(tags,reason,"medium",None)=="denied"]
        denied_nodes=[n for n,entry in source_nodes().items() if any(entry["tags"].get(k) in {"private","no"}
                      for k in ("access","vehicle","motor_vehicle"))]
        explicit=legal&~np.isin(net.v[a],denied_nodes)&~np.isin(net.s["way"][a//2],denied_ways)&~np.isin(net.s["way"][b//2],denied_ways)
        self.explicit=Reach(a[explicit],b[explicit],net.n)
        active=legal & mask[a].astype(bool)&mask[b].astype(bool)&~np.isin(net.v[a],list(node_holds()))
        self.final=Reach(a[active],b[active],net.n)

    def record(self,o,d):
        t=Trip(self.net,o,d,self.mask);i,j=t.i,t.j;direct=t.direct is not None
        levels=dict(physical=bool(self.weak[self.node_ix[0,i//2]]==self.weak[self.node_ix[0,j//2]]),
                    direction=self.directed.possible(i,j,direct),turns=self.turns.possible(i,j,direct),
                    access=self.final.possible(i,j,direct))
        a,na=self.final.cone(int(self.final.component[i]))
        b,nb=self.final.cone(int(self.final.component[j]),True)
        label=next((k for k,v in levels.items() if not v),"connected")
        endpoints=[]
        for side,p,idx in (("origin",o,i),("destination",d,j)):
            forward=side=="origin";node=int(self.net.v[idx] if forward else self.net.u[idx])
            col="u" if forward else "v"
            rows=self.net.db.execute("select s.*,w.highway,w.name,w.reason,w.tags from seg s join way w on w.id=s.way where s.u=? or s.v=?",(node,node)).fetchall()
            adj=self.net.neighbors[self.net.offsets[idx]:self.net.offsets[idx+1]] if forward else self.net.before[self.net.reverse_offsets[idx]:self.net.reverse_offsets[idx+1]]
            links=[]
            for r in rows:
                sign=1 if r[col]==node else -1;k=index(r["id"],sign)
                direction=bool(r["mask"]&(1 if sign==1 else 2))
                links.append(dict(sid=r["id"],sign=sign,way=r["way"],road=r["name"],highway=r["highway"],
                    node=node,direction=direction,turn=k in adj,access=bool(self.mask[k]),wayReason=r["reason"],
                    restrictions=[dict(row) for row in self.net.db.execute("select id,rule,from_way,to_way from restriction where via_node=?",(node,))],
                    heldNodes=[dict(id=n,tags=source_nodes()[n]["tags"]) for n in {r["u"],r["v"]}&node_holds()]))
            endpoints.append(dict(side=side,sid=p["sid"],direction=p["direction"],node=node,road=p["name"],cut=p["snapped"],
                location=list(self.net.arc(idx).b if forward else self.net.arc(idx).a),level=p["layer"],outOrIn=sum(bool(self.mask[k]) for k in adj),incident=links))
        # Locate the first blocked transition on the smaller reachable side,
        # with a restriction or source tag. A frontier sample alone is not a unique real-world cause.
        back=nb<na;cone=b if back else a
        state_mask=np.isin(self.final.component,list(cone))
        src=self.net.raw_to if back else self.net.raw_from
        dst=self.net.raw_from if back else self.net.raw_to
        hits=np.flatnonzero(state_mask[src]&~state_mask[dst])
        boundary=[]
        for ix in hits:
            x=int(src[ix]);y=int(dst[ix]);arc=self.net.arc(y)
            if arc.level not in network.CAR:continue
            node=int(self.net.u[x] if back else self.net.v[x])
            denied=not self.mask[y]
            held=node in node_holds()
            relations=[dict(r) for r in self.net.db.execute("select id,rule,from_way,to_way from restriction where via_node=?",(node,))]
            cause="held_node" if held else "access" if denied else "turn_relation" if relations else "model_turn"
            boundary.append(dict(node=node,sid=arc.sid,sign=arc.sign,way=arc.way,location=list(arc.b if back else arc.a),
                cause=cause,sourceTags=self.net.ways[arc.way][0],nodeTags=source_nodes().get(node,{}).get("tags"),relations=relations))
            if len(boundary)>=8:break
        return dict(knownDenialsAloneDisconnect=levels["turns"] and not self.explicit.possible(i,j,direct),layers=levels,stage=label,complete=True,forwardStates=na,reverseStates=nb,
                    sharedComponents=len(a&b),endpoints=endpoints,frontierSide="destination" if back else "origin",frontier=boundary,
                    scope="retained_source_graph",timeWindow="not_reached" if not levels["access"] else "evaluate_plan")

    def candidates(self,w,q,picks,limit=16):
        lists=[options(w.db,q[k]["point"],q["mode"],q["vehicle"],q["massT"])["options"] for k in ("origin","destination")]
        pairs=[]
        for o,d in itertools.product(*lists):
            if not(o["selectable"] and d["selectable"]):continue
            ids=[(v["sid"],v["direction"]) for v in (o,d)]
            changes=sum(k!=(p["sid"],p["direction"]) for k,p in zip(ids,picks))
            if not changes:continue
            t=Trip(self.net,o,d,self.mask)
            if self.final.possible(t.i,t.j,t.direct is not None):
                pairs.append(((changes,o["meters"]+d["meters"],ids),o,d))
        pairs.sort(key=lambda x:x[0]);attempts=0
        for _,o,d in pairs[:limit]:
            q2=dict(q)
            for k,p in zip(("origin","destination"),(o,d)):
                q2[k]=dict(point=q[k]["point"],sid=p["sid"],direction=p["direction"])
            reply=w.run(q2,diagnose=False);attempts+=1
            routes=reply["scenarios"].get("S1",{}).get("routes",[])
            if routes:
                return dict(alternative=dict(request=q2,snaps=reply["snaps"],meters=routes[0]["meters"],witnessSha256=routes[0]["witnessSha256"],
                    snapDeltaMeters=[new["meters"]-old["meters"] for old,new in zip(picks,(o,d))]),
                    reachPairs=len(pairs),attempts=attempts),reply
        return dict(alternative=None,reachPairs=len(pairs),attempts=attempts,exhausted=attempts==len(pairs)),None

