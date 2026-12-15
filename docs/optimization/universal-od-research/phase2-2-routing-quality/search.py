"""Bounded best-first search on confirmed directed roads, with integer depot-offset intervals."""
import heapq
import math
import time
from collections import Counter
from dataclasses import dataclass
from datetime import date,timedelta
from itertools import count
from shapely.geometry import LineString,Point,shape
from study import speed

def interiors(a,b,polygon):
    if a==b:return []
    line=LineString([a,b])
    if not line.intersects(polygon):return []
    # Intersect with the boundary, including collinear overlap endpoints.
    cuts={0.,1.}
    def collect(g):
        if g.is_empty:return
        if hasattr(g,"geoms"):
            for part in g.geoms:collect(part)
        else:
            for point in g.coords:cuts.add(line.project(Point(point),normalized=True))
    collect(line.intersection(polygon.boundary))
    cuts=sorted(cuts)
    return [(lo,hi) for lo,hi in zip(cuts,cuts[1:]) if polygon.contains(line.interpolate((lo+hi)/2,normalized=True))]

def calendar(rule,q):
    base=date.fromisoformat(q["date"]);windows=[]
    for i in range(-2,1+(q["depart"]+q["deadline"])//86400+1):
        day=base+timedelta(days=i)
        if rule["from"]<=day.isoformat()<=rule["to"] and day.weekday() in rule["weekdays"]:
            a=i*86400+rule["start"]
            b=i*86400+rule["end"]+(86400 if rule["end"]<rule["start"] else 0)+rule["margin"]
            windows.append((a,b))
    return windows

def subtract(ranges,l,h):
    if h<l:return ranges
    keep=[]
    for a,b in ranges:
        if a<l:keep.append((a,min(l-1,b)))
        if b>h:keep.append((max(h+1,a),b))
    return keep

class Policy:
    def __init__(self,q,enabled):
        self.rules=[(r,shape(r["geometry"]),calendar(r,q)) for r in q["rules"]
            if enabled and (q.get("avoid",False) or q["vehicle"] in r["vehicles"] and q["energy"] not in r["exempt"])]
        self.cache={}
        self.bounds={r["id"]:g.bounds for r,g,_ in self.rules}
        self.avoid=q.get("avoid",False) and enabled
    def spans(self,r,g,e):
        k=(r["id"],e.sid,e.sign,e.a,e.b)
        if k not in self.cache:
            signed=e.sid*e.sign
            w,s,east,n=self.bounds[r["id"]]
            if signed in r.get("excludeSegments",[]) or e.meters==0: self.cache[k]=[]
            elif signed in r.get("includeSegments",[]): self.cache[k]=[(0.,1.)]
            elif max(e.a[0],e.b[0])<w or min(e.a[0],e.b[0])>east or max(e.a[1],e.b[1])<s or min(e.a[1],e.b[1])>n: self.cache[k]=[]
            else:self.cache[k]=interiors(e.a,e.b,g)
        return self.cache[k]
    def extend(self,e,t,dt,ranges,prev):
        for rule,g,windows in self.rules:
            for lo,hi in self.spans(rule,g,e):
                if self.avoid:return []
                enter,leave=t+lo*dt,t+hi*dt
                if rule["mode"]=="entry" and lo==0 and prev and any(y==1 for _,y in self.spans(rule,g,prev)):continue
                for start,end in windows:
                    first=math.ceil(start-enter) if rule["mode"]=="entry" else math.floor(start-leave)+1
                    ranges=subtract(ranges,first,math.ceil(end-enter)-1)
                    if not ranges:return []
        return ranges

def departure_offsets(policy,first,q,limit):
    ranges=[(0,limit)]
    for r,g,windows in policy.rules:
        if first.sid*first.sign in r.get("excludeSegments",[]):continue
        if r["mode"]!="occupancy" or not (g.contains(Point(first.a)) or first.sid*first.sign in r.get("includeSegments",[])):continue
        for start,end in windows:
            if end>q["depart"]:
                ranges=subtract(ranges,max(1,math.floor(start-q["depart"])+1),limit)
    return ranges

def costs(e,q):
    v=speed(e.level);rate,factor=(100,.55) if q["energy"]=="electric" else (24,2.65)
    usage=e.meters/100000*rate*(1+.00065*(v-35)**2)
    return e.meters*3.6/v,usage*factor

def base_distance(graph,q):
    heap=[];serial=count();best={}
    for e in graph.next(None):
        heapq.heappush(heap,(e.meters if q["objective"]=="distance" else costs(e,q)[0],next(serial),e,e.meters))
    while heap:
        score,_,e,m=heapq.heappop(heap)
        if e.v=="D":return m
        key=(e.sid,e.sign)
        if score>=best.get(key,math.inf):continue
        best[key]=score
        for n in graph.next(e):
            w=n.meters if q["objective"]=="distance" else costs(n,q)[0]
            heapq.heappush(heap,(score+w,next(serial),n,m+n.meters))
    return None

@dataclass(slots=True)
class Label:
    edge:object
    parent:object
    meters:float
    drive:float
    kg:float
    offsets:list

def solve(graph,q,scenario,base,transitions=100000,wall=1.8):
    policy=Policy(q,scenario!="S0");serial=count();heap=[]
    last_wait=q["window"] if scenario=="S2" else 0
    heapq.heappush(heap,(0.,0.,next(serial),Label(None,None,0.,0.,0.,[(0,last_wait)])))
    found=[];rejected=Counter();blocked=set();attempts=0;start=time.perf_counter()
    cap=base*(1+q["maxDetour"]/100)
    stop="exhausted";unfinished=None
    while heap:
        if time.perf_counter()-start>=wall:stop="wall_budget";break
        score,_,_,state=heapq.heappop(heap)
        if state.edge and state.edge.v=="D":
            edges=[];s=state
            while s.edge:edges.append(s.edge);s=s.parent
            found.append((list(reversed(edges)),state.offsets[0][0],score))
            if len(found)==3:
                stop="three_witnesses" if heap else "exhausted";break
            continue
        for e in graph.next(state.edge):
            if attempts>=transitions:
                unfinished=score;stop="transition_budget";break
            attempts+=1;ds,kg=costs(e,q)
            meters=state.meters+e.meters;drive=state.drive+ds
            if meters>cap:rejected["detour"]+=1;continue
            latest=math.floor(q["deadline"]-drive)
            offsets=[(a,min(b,latest)) for a,b in state.offsets if a<=latest]
            if not offsets:rejected["deadline"]+=1;continue
            offsets=policy.extend(e,q["depart"]+state.drive,ds,offsets,state.edge)
            if not offsets:
                rejected["policy"]+=1;blocked.add(e.sid);continue
            total=state.kg+kg
            key=total if scenario=="S2" else meters if q["objective"]=="distance" else drive
            heapq.heappush(heap,(key,drive+offsets[0][0],next(serial),Label(e,state,meters,drive,total,offsets)))
        if unfinished is not None:break
    lb=min([v for v in (unfinished,heap[0][0] if heap else None,found[0][2] if found else None) if v is not None],default=None)
    return found,dict(termination=stop,complete=stop=="exhausted",frontier=len(heap)+int(unfinished is not None),
        lower=lb,upper=found[0][2] if found else None,objective="kg" if scenario=="S2" else q["objective"],
        transitions=attempts,rejected=dict(rejected),blocked=sorted(blocked),durationMs=(time.perf_counter()-start)*1000)
