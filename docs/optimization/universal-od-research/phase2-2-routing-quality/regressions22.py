"""Source-graph regressions for restricted nodes, turn history and nonwaiting labels."""
import ctypes as ct
import json
import numpy as np
from contracts import E,load,dump
from service import Worker
from access import documented_gate_access,node_holds
from turn_rules import inventory
from proofs import Limits,Stats
from judge import verify,Rejected
from audit_special import legs

def main():
    w=Worker();net=w.net
    assert documented_gate_access({'barrier':'gate','motor_vehicle':'yes'})
    for extra in ({'access':'private'},{'opening_hours':'24/7'},{'hgv':'no'},{'locked':'yes'}):
        assert not documented_gate_access(dict(barrier='gate',motor_vehicle='yes',**extra))
    data=load(E/'witnesses/OD0639-simulation.json.gz');r=data['scenarios']['S1']['routes'][0];p=legs(r)
    verify(w.db,data['request'],'S1',data['snaps'],p,r['wait'],float('inf'))
    # Confirm a reachable interior cut and the inaccessible end of the same source segment.
    i=next(i for i,e in enumerate(p) if e.u in node_holds() or e.v in node_holds())
    edge=p[i];assert i in (0,len(p)-1)
    a=net.arc(edge.sid*2+int(edge.sign<0))
    assert a.u in node_holds() or a.v in node_holds()
    picks=[dict(s) for s in data['snaps']];p[i]=a
    end=0 if i==0 else 1
    picks[end]['fraction']=int((a.sign<0) if end==0 else (a.sign>0))
    try:verify(w.db,data['request'],'S1',picks,p,r['wait'],float('inf'))
    except Rejected as ex:assert str(ex)=='经过隔离节点'
    else:raise AssertionError('held node traversal accepted')
    # Check the recorded direction at every decoded source via; ordinary through movement remains possible.
    relations=[]
    for (way,node),rule in inventory(w.db)[0].items():
        arrivals=np.flatnonzero((net.s['way'][net.raw_from//2]==way)&(net.v[net.raw_from]==node))
        kept=0
        for idx in arrivals:
            a,b=net.raw_from[idx],net.raw_to[idx]
            candidates=net.neighbors[net.offsets[a]:net.offsets[a+1]]
            if b in candidates:
                kept+=1;assert (a//2==b//2)==(rule=='only_u_turn')
        relations.append(dict(way=way,via=node,rule=rule,registeredTransitions=len(arrivals),retained=kept))
    assert any(x['retained'] for x in relations)
    # Two distinct times reach the same directed edge. Only the later label can traverse the last cut.
    n=12;links={0:[2,4],2:[6],4:[6],6:[10]}
    offsets=np.r_[0,np.cumsum([len(links.get(i,[])) for i in range(n)])].astype('i4')
    adj=np.array([2,4,6,6,10],dtype='i4')
    spans=np.zeros(n+3,dtype='i4');spans[-1]=1
    arrays=[offsets,adj,np.ones(n,dtype='u1'),np.array([0,1,2,1,0,1],dtype='f8'),np.array([0,1,3,1,0,1],dtype='f8'),
            np.zeros(n),np.zeros(n),spans,np.array([0.,1.]),np.array([0.,3.5]),np.arange(n,dtype='i8')]
    c=Limits(n,0,10,100,1,1,0,0,1,1,10,10,10,0);stats=Stats();out=np.empty(n,dtype='i4')
    k=net.resources(ct.byref(c),*[v.ctypes.data for v in arrays],0.,out.ctypes.data,ct.byref(stats))
    assert out[:k].tolist()==[4,6] and stats.lower==4 and stats.termination==1
    dump(E/'regressions22.json',dict(heldSegment=edge.sid,heldNode=int(next(n for n in (edge.u,edge.v) if n in node_holds())),
        qualifiedGatesRejected=4,sameWayRelations=relations,laterArrival=dict(path=out[:k].tolist(),bound=stats.lower,wait=0)))
if __name__=='__main__':main()

