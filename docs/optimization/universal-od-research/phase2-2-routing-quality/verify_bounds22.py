"""Independent SciPy edge-state distances with GEOS intersection-minus-boundary geometry."""
import heapq
import itertools
import math
import json
import numpy as np
from study import network
import shapely
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import dijkstra
from contracts import E,CASES,load,read,write
from judge import clip,conflict
from datetime import date
from citygraph import Trip
from service import Worker

def prewindow(trip,geometry,seconds):
    # Include both terminal cuts, begin at the user's exact start; max fleet speed is 45 km/h.
    count=itertools.count();queue=[(0,next(count),e) for e in trip.next(None)];tested=0
    while queue:
        t,_,edge=heapq.heappop(queue)
        if t>=seconds:break
        tested+=1;dt=edge.meters/12.5
        assert all(t+x*dt>=seconds for x,y in clip(edge.a,edge.b,geometry) if y>x)
        if t+dt<seconds and edge.v!='D':
            for e in trip.next(edge):heapq.heappush(queue,(t+dt,next(count),e))
    return tested

def endpoint_certificate(net,trip,q,rule,side):
    geom=rule['geometry'];day=date.fromisoformat(q['date'])
    def intervals(edge):
        dt=edge.meters*3.6/net.level_speed[edge.sid]
        return [(a*dt,b*dt) for a,b in clip(edge.a,edge.b,geom)]
    if side==-1:
        # Distance between snapped endpoints is an optimistic arrival bound at the maximum speed.
        src=network.XY.transform(*trip.first.a);dst=network.XY.transform(*trip.last.b)
        earliest=q['depart']+math.dist(src,dst)/12.5
        latest=q['depart']+q['deadline']
        dt=trip.last.meters*3.6/net.level_speed[trip.last.sid]
        assert any(earliest-dt+y>rule['start'] and latest-dt+x<rule['end'] for x,y in intervals(trip.last))
        return dict(earliestArrival=earliest,latestArrival=latest,mandatoryLastSid=trip.last.sid)
    edges=[trip.first] if trip.first.meters else trip.next(trip.first)
    if trip.direct:edges.append(trip.direct)
    assert edges
    cuts=[intervals(edge) for edge in edges]
    inside=bool(shapely.contains(shapely.from_geojson(json.dumps(geom)),shapely.Point(trip.first.a)))
    for wait in range(q['window']+1):
        depart=q['depart']+wait
        if wait and inside and conflict(rule,day,q['depart'],depart,False):continue
        assert all(any(conflict(rule,day,depart+x,depart+y,False) for x,y in spans) for spans in cuts)
    return dict(firstAlternatives=[e.sid*e.sign for e in edges],startInside=inside,integerDeparturesChecked=q['window']+1)

def main():
    w=Worker();net=w.net;assert net.level_speed.max()<=45
    output=[];endpoint_rows=[];mask=None
    for row in read(CASES/'policy-hits.csv'):
        case=row['id'];res=load(E/'witnesses'/(case+'-simulation.json.gz'))
        sc=res['scenarios'];s1=sc['S1'];q=res['request'];rule=q['rules'][0]
        if case=='OD1154':
            p=s1['routes'][0];z=next(z for e in p['edges'] for z in e['zones'] if z['active'])
            assert p['wait']==0 and z['enter']>=rule['end'] and s1['quality']['resourceSearch']['closed']
            output.append(dict(id=case,method='time-dependent exact search',prewindowStates='',lower=s1['quality']['resourceSearch']['lower'],meters=p['meters'],status=s1['status'],entry=z['enter']));continue
        if row['termination'].startswith('fixed_'):
            # Fixed cuts can be zero-length; check the first actual occupation along the baseline.
            side=0 if 'origin' in row['termination'] else -1
            edge=[e for e in sc['S0']['routes'][0]['edges'] if e['meters']>0][side]
            assert any(z['decision']=='基准冲突' for z in edge['zones'])
            assert not s1['routes'] and not sc['S2']['routes']
            t=Trip(net,*res['snaps'],net.usable(q['mode'],q['vehicle'],q['massT']))
            endpoint_rows.append(dict(id=case,side='origin' if side==0 else 'destination',evidence=json.dumps(endpoint_certificate(net,t,q,rule,side))))
            output.append(dict(id=case,method=row['termination'],prewindowStates='',lower='',meters='',status=s1['status'],entry=edge['enter']));continue
        g=rule['geometry']
        assert not rule.get('includeSegments') and not rule.get('excludeSegments')
        if mask is None:
            polygon=shapely.from_geojson(json.dumps(g));bbox=polygon.bounds
            ix=np.flatnonzero((np.maximum(net.lon,net.end_lon)>=bbox[0])&(np.maximum(net.lat,net.end_lat)>=bbox[1])&(np.minimum(net.lon,net.end_lon)<=bbox[2])&(np.minimum(net.lat,net.end_lat)<=bbox[3]))
            lines=shapely.linestrings(np.stack([np.column_stack([net.lon[ix],net.lat[ix]]),np.column_stack([net.end_lon[ix],net.end_lat[ix]])],axis=1))
            mask=np.zeros(len(net.length),dtype=bool);inner=shapely.contains_properly(polygon,lines)
            mask[ix[inner]]=True
            touch=(~inner)&shapely.intersects(polygon,lines)
            parts=shapely.intersection(lines[touch],polygon)
            mask[ix[touch]]=shapely.length(shapely.difference(parts,shapely.boundary(polygon)))>0
            geometry=g
        assert g==geometry
        allowed=net.usable(q['mode'],q['vehicle'],q['massT']);trip=Trip(net,*res['snaps'],allowed)
        states=prewindow(trip,g,max(0,rule['start']-q['depart']))
        assert q['depart']+q['deadline']<=rule['end']
        bound=math.inf
        if not (clip(trip.first.a,trip.first.b,g) or clip(trip.last.a,trip.last.b,g)):
            a=np.repeat(np.arange(net.n,dtype='i4'),np.diff(net.offsets));b=net.neighbors
            use=allowed[b].astype(bool)&~mask[b//2]
            last=a[b==trip.j]
            graph=coo_matrix((np.r_[net.length[b[use]//2],np.full(len(last),trip.last.meters)],(np.r_[a[use],last],np.r_[b[use],np.full(len(last),net.n)])),shape=(net.n+1,net.n+1)).tocsr()
            bound=trip.first.meters+dijkstra(graph,directed=True,indices=trip.i)[-1]
        if trip.direct and not clip(trip.direct.a,trip.direct.b,g):bound=min(bound,trip.direct.meters)
        if s1['routes']:
            meters=s1['routes'][0]['meters'];assert abs(bound-meters)<1e-7,(case,bound,meters)
        else:
            meters=None;assert bound>sc['S0']['quality']['relaxedLower']*(1+q['maxDetour']/100)
        output.append(dict(id=case,method='independent exterior Dijkstra',prewindowStates=states,lower=bound,meters=meters,status=s1['status'],entry=''))
    write(E/'fixed-policy-endpoints.csv',endpoint_rows)
    write(E/'policy-bounds.csv',output);print(len(output),'original conflicts checked')
if __name__=='__main__':main()

