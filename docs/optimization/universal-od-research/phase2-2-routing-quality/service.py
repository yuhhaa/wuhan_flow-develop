"""Planner shared by the interactive HTTP handler and the sealed OD replay."""
import hashlib
import heapq
import itertools
import json
import math
import time
import ctypes
from itertools import groupby
from functools import lru_cache
from contracts import A,inputs,request,load
from collections import Counter
import numpy as np
from study import HERE, network, normalize, VERSION
from access import options, CONFLICTS, HELD
from citygraph import Network,Trip,index
from proofs import enclosing_window,optimize
from search import Policy, costs, departure_offsets
from judge import verify, Rejected
from shapely.geometry import Point,shape

def digest(value):
    return hashlib.sha256(json.dumps(value,sort_keys=True,separators=(",",":"),ensure_ascii=False).encode()).hexdigest()

@lru_cache(1)
def model_hash():
    files=("study.py","access.py","citygraph.py","turn_rules.py","search.py","proofs.py","judge.py","service.py","native.sha256","source-nodes.json","node-holds.json")
    return digest([(f,hashlib.sha256((HERE/f).read_bytes()).hexdigest()) for f in files])

def peak_bytes():
    class Counters(ctypes.Structure):
        _fields_=[("size",ctypes.c_ulong),("faults",ctypes.c_ulong)]+[(s,ctypes.c_size_t) for s in
            ("peak","working","peakPaged","paged","peakNonPaged","nonPaged","pagefile","peakPagefile")]
    c=Counters();c.size=ctypes.sizeof(c)
    return c.peak if ctypes.windll.psapi.GetProcessMemoryInfo(ctypes.c_void_p(-1),ctypes.byref(c),c.size) else None

def offsets(path,q,policy,limit):
    ranges=departure_offsets(policy,path[0],q,limit);drive=0.;prev=None
    for e in path:
        dt,_=costs(e,q)
        ranges=policy.extend(e,q["depart"]+drive,dt,ranges,prev)
        if not ranges:return []
        drive+=dt;prev=e
    return [(a,min(b,math.floor(q["deadline"]-drive))) for a,b in ranges if a<=q["deadline"]-drive]

def temporal(trip,q,policy,cap,objective,limit,consider):
    # A label retains its complete turn/time/resource history. No intermediate waiting.
    serial=itertools.count();queue=[];n=0;blocked=set()
    lower=trip.lower_bounds(q["energy"] if objective=="kg" else objective)
    def push(e,trail,seen,m,drive,kg,ranges):
        nonlocal n
        if e.v!="D" and e.v in seen:return
        dt,co=costs(e,q);m+=e.meters;kg+=co
        if m>cap or drive+dt>q["deadline"]:return
        ranges=policy.extend(e,q["depart"]+drive,dt,ranges,trail[-1] if trail else None)
        if not ranges:blocked.add(e.sid);return
        rem=0 if e.v=="D" else lower[index(e.sid,e.sign)]
        key=m if objective=="distance" else drive+dt if objective=="time" else kg
        if not math.isfinite(rem) or (objective=="distance" and key+rem>cap+1e-7):return
        heapq.heappush(queue,(key+rem,next(serial),(*trail,e),seen|{e.v},m,drive+dt,kg,ranges))
        n+=1
    for e in trip.next(None):push(e,(),frozenset(),0,0,0,departure_offsets(policy,e,q,limit))
    # This bounded alternative search never issues an optimality or no-path certificate.
    while queue and n<2400:
        _,_,trail,seen,m,drive,kg,ranges=heapq.heappop(queue)
        if trail[-1].v=="D":
            if consider(list(trail),"time_labels"):return "verified_label",n,blocked
            continue
        for e in trip.next(trail[-1]):push(e,trail,seen,m,drive,kg,ranges)
    return ("transition_budget" if queue else "simple_labels_exhausted"),n,blocked

@lru_cache(1)
def baseline_requests():
    return {digest(normalize(request(case))):case for case in inputs()}

@lru_cache(1)
def certificates():
    folder=HERE/"evidence";path=folder/"offline-certificates.json";signature=folder/"offline.sha256"
    if not signature.exists():return {}
    if hashlib.sha256(path.read_bytes()).hexdigest()!=signature.read_text("ascii").strip():raise ValueError("离线清单指纹错误")
    return load(path)

class Worker:
    def __init__(self):
        self.db=network.connect()
        with network.DB.open("rb") as f:
            if hashlib.file_digest(f,"sha256").hexdigest()!=CONFLICTS["dbSha256"]:raise ValueError("数据库哈希错误")
        self.net=Network(self.db)
        self._diagnostics={}

    def diagnostics(self,q):
        from connectivity import Diagnostics
        mask=self.net.usable(q["mode"],q["vehicle"],q["massT"])
        key=hashlib.sha256(mask).digest()
        if key not in self._diagnostics:
            # Keep a single large per-profile index resident.
            self._diagnostics.clear()
            self._diagnostics[key]=Diagnostics(self.net,mask)
        return self._diagnostics[key]

    def run(self,raw,*,budget=65000,seeds=None,diagnose=True,use_offline=True):
        began=time.perf_counter();q=normalize(raw)
        result=dict(modelSha256=model_hash(),nativeSha256=self.net.binary_hash,version=VERSION,graphSha256=CONFLICTS["dbSha256"],ruleSha256=digest(q["rules"]),request=q,
                    mode=q["mode"],timezone="Asia/Shanghai",endpointStatus=[],snaps=[],scenarios={})
        def done(status):
            result.update(status=status,workerMs=(time.perf_counter()-began)*1000,workerPeakWorkingSet=peak_bytes())
            result["requestSha256"]=digest([VERSION,model_hash(),result["graphSha256"],q,result["snaps"]])
            return result
        for side in ("origin","destination"):
            ep=q[side];res=options(self.db,ep["point"],q["mode"],q["vehicle"],q["massT"])
            c=next((c for c in res["options"] if (c["sid"],c["direction"])==(ep.get("sid"),ep.get("direction"))),None)
            result["snaps"].append(c)
            reason=c["roadAccessEvidence"] if c else res["diagnosis"]
            side_conflict=c and c["selectable"] and any(shape(r["geometry"]).contains(Point(ep["point"])) !=
                shape(r["geometry"]).contains(Point(c["snapped"])) and not shape(r["geometry"]).boundary.intersects(Point(ep["point"])) for r in q["rules"])
            result["endpointStatus"].append("zone_side_ambiguous" if side_conflict else None if c and c["selectable"] else reason)
        if any(result["endpointStatus"]):return done(next(s for s in result["endpointStatus"] if s))
        mask=self.net.usable(q["mode"],q["vehicle"],q["massT"])
        trip=Trip(self.net,*result["snaps"],mask);result["searchStarted"]=True
        paths={}
        def static(obj,exterior=False):
            key=(obj,exterior)
            if key not in paths:
                allowed=lambda e:True
                eligible=mask
                if exterior:
                    eligible=mask.copy()
                    for r,_,_ in policy.rules:
                        if any(abs(x)>=len(self.net.s) for field in ("includeSegments","excludeSegments") for x in r.get(field,[])):
                            raise ValueError("边界段不在版本内")
                        eligible[self.net.affected(json.dumps(r,sort_keys=True))]=0
                    allowed=lambda e:not any(policy.spans(r,g,e) for r,g,_ in policy.rules)
                paths[key]=trip.static(obj,eligible,allowed)
            return paths[key]
        base=static("distance")
        if not base:
            if diagnose:
                result["connectivity"]=self.diagnostics(q).record(*result["snaps"])
                if result["connectivity"]["layers"]["access"]:raise AssertionError("independent reachability disagrees")
            return done("directed_disconnected")
        if seeds is None:
            case=baseline_requests().get(digest(q))
            archive=A/"evidence/witnesses"/(case+"-simulation.json.gz") if case else None
            if archive and archive.exists():
                prior=load(archive)
                if prior["request"]==q:seeds=prior["scenarios"]
        cert=certificates().get(digest(q)) if use_offline else None
        identity=digest([VERSION,model_hash(),result["graphSha256"],q,result["snaps"]])
        if cert and (cert["native"],cert["graph"],cert["version"],cert["requestHash"])!=(self.net.binary_hash,result["graphSha256"],VERSION,identity):cert=None
        meters=sum(e.meters for e in base);cap=meters*(1+q["maxDetour"]/100)
        baseline=None
        for scenario in ("S0","S1","S2"):
            scenario_start=time.perf_counter()
            policy=Policy(q,scenario!="S0");limit=q["window"] if scenario=="S2" else 0
            objective="kg" if scenario=="S2" else q["objective"];field={"distance":"meters","kg":"kg","time":"drive"}[objective]
            obj=q["energy"] if objective=="kg" else objective
            relaxed=static(obj);lower=sum(e.meters if obj=="distance" else costs(e,q)[0 if obj=="time" else 1] for e in relaxed)
            checked={};seen=set();failures=[];provenance={};blocked=set();count=0
            def consider(path,source):
                if not path:return
                # A revisit can be required by a turn ban. Try the precise splice with
                # the original incoming direction before allowing it to consume time.
                visits={};loop_checks=[]
                for i,e in enumerate(path[:-1]):
                    if e.v in visits:
                        j=visits[e.v]
                        next_edge=path[i+1]
                        legal=any((t.sid,t.sign)==(next_edge.sid,next_edge.sign) for t in trip.next(path[j]))
                        if legal:
                            return consider(path[:j+1]+path[i+1:],source+"_loop_removed")
                        loop_checks.append(dict(node=e.v,fromSid=path[j].sid*path[j].sign,toSid=next_edge.sid*next_edge.sign,
                                                reason="splice_violates_registered_turn_or_immediate_reversal"))
                    visits[e.v]=i
                key=tuple((e.sid,e.sign,e.lo,e.hi) for e in path)
                if key in seen:
                    if key in checked:provenance[key].append(source)
                    return key in checked
                seen.add(key)
                if sum(e.meters for e in path)>cap+1e-7:return
                ranges=offsets(path,q,policy,limit)
                if not ranges:return
                try: route=verify(self.db,q,scenario,result["snaps"],path,ranges[0][0],cap)
                except Rejected as exc:failures.append(str(exc));return
                route["loopChecks"]=loop_checks
                route["witnessSha256"]=digest(route["edges"])
                checked[key]=(route,path);provenance[key]=[source]
                return True
            for old_route in (seeds or {}).get(scenario,{}).get("routes",[]):
                legs=old_route["edges"]
                if len(legs)==1:
                    if trip.direct:consider([trip.direct],"previous_reverified")
                else:
                    candidate=[trip.first,*[self.net.arc(index(e["sid"],e["direction"])) for e in legs[1:-1]],trip.last]
                    consider(candidate,"previous_reverified")
            if scenario=="S1" and cert:
                signed=cert["edges"]
                if signed and signed[0]==trip.first.sid*trip.first.sign and signed[-1]==trip.last.sid*trip.last.sign:
                    old_path=[trip.first,*[self.net.arc(index(abs(k),k)) for k in signed[1:-1]],trip.last] if len(signed)>1 else [trip.direct] if trip.direct else []
                    consider(old_path,"offline_reverified")
            if baseline:consider(baseline,"S0_replay")
            consider(relaxed,"relaxed_"+objective)
            if policy.rules:
                consider(static(obj,True),"exterior_"+objective)
            if objective!="distance":consider(base,"distance_control")
            if not checked:consider(static("time"),"fastest_control")
            def upper():return min((r[field] for r,_ in checked.values()),default=None)
            # Same directed sequence as the exact static minimizer proves attainment.
            relaxed_key=tuple((e.sid,e.sign,e.lo,e.hi) for e in relaxed)
            proved=relaxed_key in checked
            termination="static_bound_attained" if proved else "candidate_comparison"
            def can_depart(first):
                dt=costs(first,q)[0]
                possible=policy.extend(first,q["depart"],dt,departure_offsets(policy,first,q,limit),None)
                if not possible or first.v=="D":return bool(possible)
                # A node-aligned click can have a zero-length first cut. Check the
                # first necessary turn as well before issuing an endpoint certificate.
                return any(policy.extend(e,q["depart"]+dt,costs(e,q)[0],possible,first) for e in trip.next(first))
            forced=not any(can_depart(e) for e in trip.next(None))
            full_closure,event_proof=enclosing_window(trip,q,policy)
            relaxed_lower=lower
            if full_closure:
                outer=static(obj,True)
                outer_key=tuple((e.sid,e.sign,e.lo,e.hi) for e in outer)
                if outer_key in checked:
                    proved=True;lower=checked[outer_key][0][field];termination="exterior_bound_attained"
                elif not outer or obj=="distance" and sum(e.meters for e in outer)>cap+1e-7:
                    forced=True;termination="full_window_exterior_infeasible"
            if not checked and sum(costs(e,q)[0] for e in static("time"))>q["deadline"]+1e-8:
                forced=True;termination="fastest_exceeds_deadline"
            if not checked and not forced and trip.i!=trip.j and trip.last.meters>0:
                fastest=sum(costs(e,q)[0] for e in static("time"))
                last_dt=costs(trip.last,q)[0]
                for r,g,windows in policy.rules:
                    if r["mode"]!="occupancy":continue
                    for x,y in policy.spans(r,g,trip.last):
                        earliest_leave=q["depart"]+fastest-(1-y)*last_dt
                        latest_enter=q["depart"]+q["deadline"]-(1-x)*last_dt
                        if any(start<earliest_leave-1e-7 and latest_enter+1e-7<end for start,end in windows):
                            forced=True;termination="fixed_destination_policy_conflict";blocked.add(trip.last.sid)
            proof=None
            if objective=="distance" and not proved and not forced:
                proof=optimize(trip,q,policy,cap,upper,consider,full_closure,budget)
                if proof and proof["closed"]:
                    lower=upper();proved=True;termination="resource_bound_attained"
                elif proof:lower=max(lower,proof["lower"])
            if not proved and not forced:
                termination,count,blocked=temporal(trip,q,policy,cap,objective,limit,consider)
            if forced and termination not in ("full_window_exterior_infeasible","fastest_exceeds_deadline","fixed_destination_policy_conflict"):termination="fixed_origin_policy_conflict";blocked.add(trip.first.sid)
            offline_bound=None
            if scenario=="S1" and cert and any(r["witnessSha256"]==cert["witness"] for r,_ in checked.values()):
                if upper()+1e-7<cert["lower"]:raise AssertionError("offline lower exceeds new witness")
                offline_bound=cert["lower"];lower=max(lower,offline_bound)
                if not proved and cert["proved"] and abs(upper()-lower)<=1e-7:
                    proved=True;termination="offline_bound_reverified"
            ranked=sorted(checked,key=lambda k:(checked[k][0][field],checked[k][0]["hairpins"],checked[k][0]["wait"]))
            routes=[]
            for k in ranked:
                r,path=checked[k]
                if scenario=="S0" and baseline is None:baseline=path
                ref=result["scenarios"].get("S0",{}).get("routes",[]) or ([checked[ranked[0]][0]] if scenario=="S0" else [])
                structures=[{"type":"桥" if e["bridge"] and e["bridge"]!="no" else "隧道","name":e["name"] or str(e["way"]),"way":e["way"]} if
                    e["bridge"] not in ("","no") or e["tunnel"] not in ("","no") else None for e in r["edges"]]
                r["structures"]=[s for s,_ in groupby(structures) if s is not None]
                vertices=[e["to"] for e in r["edges"][:-1] if e["meters"]>0]
                r["revisitedNodes"]=len(vertices)-len(set(vertices))
                r.update(sources=provenance[k],deltaMeters=r["meters"]-ref[0]["meters"] if ref else None,
                         deltaSeconds=r["drive"]+r["wait"]-ref[0]["drive"]-ref[0]["wait"] if ref else None,
                         detourPct=(r["meters"]/ref[0]["meters"]-1)*100 if ref and ref[0]["meters"] else None,
                         shorterVerifiedAlternative=any(checked[j][0]["meters"]<r["meters"] for j in ranked))
                routes.append(r)
            quality=dict(offlineBound=offline_bound,eventProof=event_proof,resourceSearch=proof,elapsedMs=(time.perf_counter()-scenario_start)*1000,
                         gap=None if upper() is None else max(0,upper()-lower),termination=termination,complete=proved or forced,lower=lower,relaxedLower=relaxed_lower,upper=upper(),objective=objective,
                         provedInScope=proved,frontier=None,blocked=sorted(blocked),labels=count)
            outside=next((r for r in routes if "exterior_"+objective in r["sources"]),None)
            main=next((r for r in routes if any(v!="exterior_"+objective for v in r["sources"])),None)
            comparison=dict(exteriorObjective=outside[field] if outside else None,nonExteriorObjective=main[field] if main else None,
                            exteriorImprovement=(main[field]-outside[field]) if main and outside else None,
                            recommendedExcess=(routes[0][field]-outside[field]) if outside else None)
            result["scenarios"][scenario]=dict(routes=routes,quality=quality,comparison=comparison,
                status="verified_feasible" if routes else "infeasible_in_scope" if forced else "budget_unknown",
                searchTermination=termination,objectiveUsed=objective,requestedObjective=q["objective"],
                unit={"kg":"kg CO2","distance":"m","time":"s"}[objective],
                optimalityScope="confirmed_directed_model" if proved else "verified_candidates_only",
                policyCheck="counterfactual_replay" if scenario=="S0" else "independently_verified" if routes else "no_witness",
                reason="；".join(sorted(set(failures))) or None)
        return done("evaluated")

_worker=None
def execute(raw):
    global _worker
    if _worker is None:_worker=Worker()
    return _worker.run(raw)

