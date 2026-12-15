"""Reverse potential and Pareto labels over incoming arcs, preserving time-consuming cycles."""
import heapq
import math
import numpy as np
from dataclasses import dataclass
from proofs import estimate
from search import costs,departure_offsets

@dataclass(slots=True)
class Label:
    arc:int
    cost:float
    seconds:float
    meters:float
    prev:object
    ranges:tuple
    live:bool=True

def solve(trip,q,policy,cap,objective,wait,upper,consider,full,budget):
    net=trip.net
    metric=q["energy"] if objective=="kg" else objective
    values=net.weights[metric]
    eligible=trip.mask
    if full:
        import json
        eligible=eligible.copy()
        for rule,g,windows in policy.rules:
            eligible[net.affected(json.dumps(rule,sort_keys=True))]=0
    temporal=not full and any(a<q["depart"]+q["deadline"] and b>q["depart"] for r,g,windows in policy.rules for a,b in windows)
    direct=trip.direct
    if direct is not None:return None
    def cut_ok(e):
        return not full or all(not policy.spans(r,g,e) for r,g,_ in policy.rules)
    if not cut_ok(trip.first) or not cut_ok(trip.last):return None
    def key(edge):
        dt,kg=costs(edge,q)
        return kg if objective=="kg" else dt if objective=="time" else edge.meters
    # Weighted scalarizations give feasible incumbents and a nonnegative deadline multiplier.
    times=net.weights["time"]
    multiplier=0.;trials=0
    low=0.;high=.1 if metric in ("electric","fuel") else 50.
    if objective!="time" and not temporal:
        trial_path=None
        for _ in range(14):
            mid=(low+high)/2
            path=trip.static(metric,eligible,cut_ok,values+mid*times)
            if not path:break
            trials+=1
            if sum(costs(e,q)[0] for e in path)>q["deadline"]:low=mid
            else:
                high=mid
                trial_path=path
        multiplier=low
        if trial_path:consider(trial_path,"dual_incumbent")
    potential=estimate(trip,values+multiplier*times,eligible)
    remaining_time=estimate(trip,times,eligible)
    best=upper()
    ceiling=best if best is not None else math.inf
    # A bound on kg implies a bound on metres; only drop that dominance dimension if redundant.
    redundant=objective=="distance" or objective=="kg" and ceiling*100000/(55 if q["energy"]=="electric" else 63.6)<cap-1e-6
    stats=dict(budget=budget,expansions=0,labels=0,transitions=0,dominated=0,boundPruned=0,
               deadlinePruned=0,timePruned=0,weightedSearches=trials,multiplier=multiplier,
               dynamic=temporal,termination="frontier_exhausted",peakQueue=0)
    queue=[];fronts={};incumbent=ceiling
    def push(idx,parent,meters,dt,cost,arc):
        nonlocal incumbent
        secs=dt+(parent.seconds if parent else 0.)
        length=meters+(parent.meters if parent else 0.)
        total=cost+(parent.cost if parent else 0.)
        if length>cap+1e-7 or secs+(remaining_time[idx] if idx>=0 else 0)>q["deadline"]+1e-7:
            stats["deadlinePruned"]+=1
            return
        bound=total if idx<0 else total+max(0.,potential[idx]-multiplier*(q["deadline"]-secs))
        if bound>incumbent+1e-8:
            stats["boundPruned"]+=1
            return
        ranges=parent.ranges if parent else tuple(departure_offsets(policy,trip.first,q,wait))
        if temporal:
            ranges=tuple((a,min(b,math.floor(q["deadline"]-secs))) for a,b in ranges if a<=q["deadline"]-secs)
            previous=None if parent is None else trip.first if parent.prev is None else net.arc(parent.arc)
            ranges=tuple(policy.extend(arc,q["depart"]+(parent.seconds if parent else 0.),dt,ranges,previous))
            if not ranges:
                stats["timePruned"]+=1
                return
        state=Label(idx,total,secs,length,parent,ranges)
        if idx>=0:
            # For changing windows, keep different arrival times and different offset sets.
            front=fronts.setdefault((idx,secs,ranges) if temporal else idx,[])
            for previous in front:
                if previous.live and previous.cost<=total and previous.seconds<=secs and (redundant or previous.meters<=length):
                    stats["dominated"]+=1
                    return
            for previous in front:
                if previous.live and total<=previous.cost and secs<=previous.seconds and (redundant or length<=previous.meters):
                    previous.live=False
            front.append(state)
        stats["labels"]+=1
        heapq.heappush(queue,(bound,stats["labels"],state))
        stats["peakQueue"]=max(stats["peakQueue"],len(queue))
    first=trip.first;last=trip.last
    push(trip.i,None,first.meters,costs(first,q)[0],key(first),first)
    lower=ceiling
    while queue:
        bound,_,state=heapq.heappop(queue)
        if not state.live:continue
        if bound>=incumbent-1e-9:
            lower=incumbent;stats["termination"]="incumbent_bound";break
        if state.arc<0:
            path=[last];walker=state.prev
            while walker.prev:
                path.append(net.arc(walker.arc));walker=walker.prev
            path.append(first);path.reverse()
            if consider(path,"pareto_astar") and upper() is not None:
                incumbent=min(incumbent,upper())
                lower=min(incumbent,bound);stats["termination"]="minimum_verified_label"
            else:
                lower=bound;stats["termination"]="unverified_lower_label"
            break
        if stats["expansions"]>=budget:
            stats["termination"]="adaptive_budget";lower=bound;break
        stats["expansions"]+=1
        for raw in net.neighbors[net.offsets[state.arc]:net.offsets[state.arc+1]]:
            nxt=int(raw);stats["transitions"]+=1
            if nxt==trip.j:
                push(-1,state,last.meters,costs(last,q)[0],key(last),last)
                continue
            if eligible[nxt]:
                sid=nxt//2
                push(nxt,state,net.length[sid],times[sid],values[sid],net.arc(nxt) if temporal else None)
    stats.update(lower=float(lower) if math.isfinite(lower) else None,
        closed=bool(math.isfinite(incumbent) and abs(incumbent-lower)<=1e-7))
    return stats

