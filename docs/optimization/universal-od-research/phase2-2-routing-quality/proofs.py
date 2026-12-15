"""Event horizon certificates and resource-constrained A* for a confirmed trip."""
import ctypes as ct
import heapq
import itertools
import json
import math
from functools import lru_cache
import numpy as np
import shapely
from study import HERE
from search import costs,interiors
from citygraph import index

def before_opening(trip,policy,r,g,seconds):
    """Optimistic exploration, every edge traversed at the fleet-wide maximum speed."""
    serial=itertools.count();queue=[];best={};tested=0
    speed_upper=float(trip.net.level_speed.max())/3.6
    for edge in trip.next(None):heapq.heappush(queue,(0.,next(serial),edge))
    while queue:
        t,_,e=heapq.heappop(queue)
        if t>=seconds:break
        key=(e.sid,e.sign,e.lo,e.hi,e.v)
        if t>=best.get(key,math.inf):continue
        best[key]=t;tested+=1;dt=e.meters/speed_upper
        for a,b in policy.spans(r,g,e):
            if a<b and t+a*dt<seconds:return False,tested
        if e.v!="D" and t+dt<seconds:
            for n in trip.next(e):heapq.heappush(queue,(t+dt,next(serial),n))
    return True,tested

def enclosing_window(trip,q,policy):
    if not policy.rules:return False,[]
    if q["avoid"]:return True,[{"basis":"explicit_full_avoidance"}]
    records=[]
    for r,g,windows in policy.rules:
        if r["mode"]!="occupancy":return False,records
        match=next(((a,b) for a,b in windows if b>=q["depart"]+q["deadline"] and a<=q["depart"]+120),None)
        if match is None:return False,records
        a,b=match;gap=max(0,a-q["depart"])
        ok,n=before_opening(trip,policy,r,g,gap) if gap else (True,0)
        records.append(dict(rule=r["id"],start=a,end=b,optimisticSeconds=gap,states=n,
                            speedCeilingKmh=float(trip.net.level_speed.max()),noPreWindowOccupation=ok))
        if not ok:return False,records
    return True,records

class Limits(ct.Structure):
    _fields_=[(k,ct.c_int) for k in ("size","start","goal","budget","dynamic","windows")]+[(k,ct.c_double) for k in
        ("firstM","firstS","lastM","lastS","cap","deadline","upper","multiplier")]
class Stats(ct.Structure):
    _fields_=[(k,ct.c_int) for k in ("labels","expansions","transitions","termination")]+[("lower",ct.c_double)]

@lru_cache(8)
def records(net,encoded):
    rule=json.loads(encoded);active=net.affected(encoded)
    dirs=np.flatnonzero(active);sids=np.unique(dirs//2)
    geom=shapely.from_geojson(json.dumps(rule["geometry"]))
    lines=shapely.linestrings(np.stack([np.column_stack([net.lon[sids],net.lat[sids]]),
                                        np.column_stack([net.end_lon[sids],net.end_lat[sids]])],axis=1))
    inside=set(sids[shapely.contains_properly(geom,lines)])
    includes=set(rule.get("includeSegments",[]))
    ranges=[];counts=np.zeros(net.n+2,dtype="i4")
    for i in dirs:
        sid=int(i//2);sign=1 if i%2==0 else -1
        if sid in inside or sid*sign in includes:parts=[(0.,1.)]
        else:
            e=net.arc(int(i));parts=interiors(e.a,e.b,geom)
        ranges.extend(parts);counts[i]=len(parts)
    return np.r_[0,np.cumsum(counts)].astype("i4"),np.asarray(ranges,dtype="f8").ravel()

def estimate(trip,weights,eligible):
    net=trip.net;remaining=np.empty(net.n,dtype="f8");partial=weights[trip.j//2]*trip.last.meters/net.length[trip.j//2]
    net.bounds(net.n,net.reverse_offsets.ctypes.data,net.before.ctypes.data,weights.ctypes.data,eligible.ctypes.data,
               trip.j,partial,remaining.ctypes.data)
    return remaining

def optimize(trip,q,policy,cap,upper,consider,full,budget):
    net=trip.net;eligible=trip.mask
    window=np.empty(0,dtype="f8");offset=np.zeros(1,dtype="i4");spans=np.empty(0,dtype="f8");dynamic=False
    cut_allowed=lambda e:True
    if full:
        eligible=eligible.copy()
        for r,_,_ in policy.rules:eligible[net.affected(json.dumps(r,sort_keys=True))]=0
        cut_allowed=lambda e:not any(policy.spans(r,g,e) for r,g,_ in policy.rules)
        if not cut_allowed(trip.first) or not cut_allowed(trip.last):return None
    elif len(policy.rules)==1:
        r,g,ws=policy.rules[0]
        ws=[(a,b) for a,b in ws if a<q["depart"]+q["deadline"] and b>q["depart"]]
        if r["mode"]=="occupancy" and ws:
            window=np.asarray(ws,dtype="f8").ravel();dynamic=True
            base,fullspans=records(net,json.dumps(r,sort_keys=True))
            start=policy.spans(r,g,trip.first);end=policy.spans(r,g,trip.last)
            offset=base.copy();offset[-2]=offset[-3]+len(start);offset[-1]=offset[-2]+len(end)
            spans=np.concatenate([fullspans,np.asarray(start+end,dtype="f8").ravel()])
    # In unsupported multi-rule cases the native problem is a relaxation.
    # Only an independently feasible witness attaining its lower bound can close it.
    meters=net.weights["distance"];times=net.weights["time"]
    multiplier=0.
    if upper() is not None:
        shortest=trip.static("distance",eligible,cut_allowed)
        if shortest and sum(costs(e,q)[0] for e in shortest)>q["deadline"]:
            lo,hi=0.,100.
            for _ in range(13):
                mid=(lo+hi)/2;weights=meters+mid*times
                path=trip.static("distance",eligible,cut_allowed,weights)
                if not path:break
                if sum(costs(e,q)[0] for e in path)>q["deadline"]:lo=mid
                else:
                    hi=mid;consider(path,"deadline_weighted")
            multiplier=(lo+hi)/2
    rem=estimate(trip,meters+multiplier*times,eligible);rem_t=estimate(trip,times,eligible)
    upper_before=upper();ceiling=upper_before if upper_before is not None else cap
    settings=Limits(net.n,trip.i,trip.j,budget,dynamic,len(window)//2,trip.first.meters,costs(trip.first,q)[0],
                    trip.last.meters,costs(trip.last,q)[0],cap,q["deadline"],ceiling,multiplier)
    if dynamic and len(window)==2 and window[0]<=q["depart"]<window[1] and upper() is not None:
        inside=np.full(net.n+2,-1.)
        affected=np.flatnonzero(np.diff(offset))
        inside[affected]=spans[2*offset[affected]]
        for bias in (0.,1.,2.,2.8):
            pref=meters-bias*times
            if pref.min()<0:continue
            arrays=[net.offsets,net.neighbors,net.reverse_offsets,net.before,eligible,meters,times,pref,meters,inside,net.v]
            size=net.corridors(ct.byref(settings),*[a.ctypes.data for a in arrays],window[1]-q["depart"],net.output.ctypes.data)
            if size>=0:
                consider([trip.first,*[net.arc(int(i)) for i in net.output[:size]],trip.last],"release_corridor")
                settings.upper=upper()
    stats=Stats()
    arrays=[net.offsets,net.neighbors,eligible,meters,times,rem,rem_t,offset,spans,window,net.v]
    if dynamic:
        for heuristic in (3,2):
            settings.dynamic=heuristic
            trial=net.resources(ct.byref(settings),*[a.ctypes.data for a in arrays],q["depart"],net.output.ctypes.data,ct.byref(stats))
            if trial>=0:
                consider([trip.first,*[net.arc(int(i)) for i in net.output[:trial]],trip.last],"release_time_buckets")
                if upper() is not None:settings.upper=upper()
        settings.dynamic=1
    n=net.resources(ct.byref(settings),*[a.ctypes.data for a in arrays],q["depart"],net.output.ctypes.data,ct.byref(stats))
    if n>=0:
        path=[trip.first,*[net.arc(int(i)) for i in net.output[:n]],trip.last]
        consider(path,"resource_labels")
    feasible=upper()
    lower=min(stats.lower,feasible) if feasible is not None else stats.lower
    # A direct forward same-edge cut is separate from the terminal-turn graph.
    if trip.direct and cut_allowed(trip.direct):
        if not policy.rules or policy.extend(trip.direct,q["depart"],costs(trip.direct,q)[0],[(0,0)],None):
            lower=min(lower,trip.direct.meters)
    closed=feasible is not None and abs(lower-feasible)<=1e-7
    return dict(lower=lower,closed=closed,labels=stats.labels,transitions=stats.transitions,expansions=stats.expansions,
                termination={1:"minimum_label",2:"transition_budget",3:"bounded_frontier_exhausted"}[stats.termination],
                multiplier=multiplier,budget=budget)

