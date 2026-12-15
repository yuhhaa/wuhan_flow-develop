"""Independent phase 2.4 worker based on the frozen 2.2 scenario contract."""
from local import *
import hashlib,json,time,math
from functools import lru_cache
from itertools import groupby
from gates import ledger
from adapter.v2 import install
install()
import access,judge,citygraph,connectivity
from service import peak_bytes,digest
from study import network,normalize
from proofs import enclosing_window
from search import Policy,costs,departure_offsets
from judge import verify,Rejected
from shapely.geometry import Point,shape
from citygraph import Trip,Network
from access import options,CONFLICTS
from referee import Referee
from bounded import solve
VERSION="phase2.4-local-v2"
HELD_NODES={n for n,r in ledger().items() if r["simulationHold"]}
for module in (access,judge,citygraph,connectivity):
    module.node_holds=lambda:HELD_NODES

@lru_cache(1)
def model_hash():
    return digest([sha(HERE24/f) for f in ("candidate.py","referee.py","gates.py","bounded.py")]+[sha(HISTORY/"adapter/v2.py"),sha(OLD/"changes.csv"),sha(HISTORY/"adapter/conflicts.json"),sha(HISTORY/"adapter/waters.json.gz")])

def offsets(path,q,policy,limit):
    ranges=departure_offsets(policy,path[0],q,limit);drive=0.;prev=None
    for e in path:
        dt,_=costs(e,q)
        ranges=policy.extend(e,q["depart"]+drive,dt,ranges,prev)
        if not ranges:return []
        drive+=dt;prev=e
    return [(a,min(b,math.floor(q["deadline"]-drive))) for a,b in ranges if a<=q["deadline"]-drive]

class Worker:
    def __init__(self):
        self.db=network.connect()
        with network.DB.open("rb") as f:
            if hashlib.file_digest(f,"sha256").hexdigest()!=CONFLICTS["dbSha256"]:raise ValueError("数据库哈希错误")
        self.net=Network(self.db)
        self._diagnostics={}
        self.referee=Referee()
        assert self.referee.nodes==HELD_NODES

    def diagnostics(self,q):
        from connectivity import Diagnostics
        mask=self.net.usable(q["mode"],q["vehicle"],q["massT"])
        key=hashlib.sha256(mask).digest()
        if key not in self._diagnostics:
            # Keep a single large per-profile index resident.
            self._diagnostics.clear()
            self._diagnostics[key]=Diagnostics(self.net,mask)
        return self._diagnostics[key]

    def run(self,raw,*,budget=65000,diagnose=True):
        began=time.perf_counter();q=normalize(raw)
        result=dict(modelSha256=model_hash(),nativeSha256=self.net.binary_hash,version=VERSION,graphSha256=CONFLICTS["dbSha256"],ruleSha256=digest(q["rules"]),request=q,
                    mode=q["mode"],timezone="Asia/Shanghai",endpointStatus=[],snaps=[],scenarios={})
        cache_before=self.net.arc.cache_info()
        def done(status):
            cache=self.net.arc.cache_info()
            result["arcCache"]={"hits":cache.hits-cache_before.hits,"misses":cache.misses-cache_before.misses}
            result.update(status=status,workerMs=(time.perf_counter()-began)*1000,workerPeakWorkingSet=peak_bytes())
            result["requestSha256"]=digest([VERSION,model_hash(),result["graphSha256"],q,result["snaps"]])
            return result
        for side in ("origin","destination"):
            ep=q[side];res=options(self.db,ep["point"],q["mode"],q["vehicle"],q["massT"])
            c=next((c for c in res["options"] if (c["sid"],c["direction"])==(ep.get("sid"),ep.get("direction"))),None)
            result["snaps"].append(c)
            reason=c["roadAccessEvidence"] if c else res["diagnosis"]
            if c and q["mode"]=="strict" and ((c["fraction"]==0 and c["u"] in ledger()) or (c["fraction"]==1 and c["v"] in ledger())):
                reason="node_constraint"
                c.update(selectable=False,roadAccessEvidence=reason)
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
        meters=sum(e.meters for e in base);cap=meters*(1+q["maxDetour"]/100)
        baseline=policy_best=None
        for scenario in ("S0","S1","S2"):
            scenario_start=time.perf_counter()
            policy=Policy(q,scenario!="S0");limit=q["window"] if scenario=="S2" else 0
            objective="kg" if scenario=="S2" else q["objective"];field={"distance":"meters","kg":"kg","time":"drive"}[objective]
            obj=q["energy"] if objective=="kg" else objective
            relaxed=static(obj);lower=sum(e.meters if obj=="distance" else costs(e,q)[0 if obj=="time" else 1] for e in relaxed)
            checked={};seen=set();failures=[];provenance={};blocked=set();count=0
            def consider(path,source):
                if not path:return
                # A legal circuit can consume time before release. Never remove a revisit.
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
                route["hash"]=digest(route["edges"])
                try:
                    audit=self.referee.verify(q,result["snaps"],route,scenario,cap)
                except (AssertionError,ValueError) as exc:
                    failures.append("独立复核未通过 "+str(exc))
                    return False
                for edge,zones in zip(route["edges"],audit.pop("zones")):
                    edge["zones"]=zones
                    tags=self.referee.segment(edge["sid"])["tags"]
                    edge.update(layer=tags.get("layer",""),level=tags.get("level",""))
                route["policyConflicts"]=audit.pop("conflicts")
                route["audit"]=audit
                route["hash"]=route["witnessSha256"]=digest(route["edges"])
                checked[key]=(route,path);provenance[key]=[source]
                return True
            if baseline:consider(baseline,"S0_replay")
            consider(relaxed,"relaxed_"+objective)
            if policy.rules:
                consider(static(obj,True),"exterior_"+objective)
            if objective!="distance":consider(base,"distance_control")
            if scenario=="S2" and policy_best:consider(policy_best,"S1_replay")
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
                if outer_key in checked and checked[outer_key][0][field]<=upper()+1e-7:
                    proved=True;lower=checked[outer_key][0][field];termination="exterior_bound_attained"
                elif not checked and (not outer or obj=="distance" and sum(e.meters for e in outer)>cap+1e-7):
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
            if scenario=="S1" and not proved and upper() is not None:
                bound=result["scenarios"]["S0"]["quality"]["lower"]
                lower=max(lower,bound)
                if abs(bound-upper())<=1e-7:
                    proved=True
                    termination="S0_bound_reverified"
            if not proved and not forced:
                route_budget=max(budget, min(500000,65000+int(meters*3)+len(base)*30+60000*int(bool(policy.rules))))
                proof=solve(trip,q,policy,cap,objective,limit,upper,consider,full_closure,route_budget)
                if proof:
                    count=proof["labels"]
                    if proof["lower"] is not None:lower=max(lower,proof["lower"])
                    if proof["closed"] and upper() is not None and abs(lower-upper())<=1e-7:
                        lower=upper();proved=True;termination="pareto_bound_attained"
                    else:termination=proof["termination"]
            if upper() is not None and lower>upper()+1e-7:
                raise ValueError("Lower bound above verified route")
            if forced and termination not in ("full_window_exterior_infeasible","fastest_exceeds_deadline","fixed_destination_policy_conflict"):termination="fixed_origin_policy_conflict";blocked.add(trip.first.sid)
            ranked=sorted(checked,key=lambda k:(checked[k][0][field],checked[k][0]["hairpins"],checked[k][0]["wait"]))
            routes=[]
            for k in ranked:
                r,path=checked[k]
                if scenario=="S0" and baseline is None:baseline=path
                if scenario=="S1" and policy_best is None:policy_best=path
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
            quality=dict(eventProof=event_proof,resourceSearch=proof,elapsedMs=(time.perf_counter()-scenario_start)*1000,
                         gap=None if upper() is None else max(0,upper()-lower),termination=termination,complete=proved or forced,lower=lower,relaxedLower=relaxed_lower,upper=upper(),objective=objective,
                         provedInScope=proved,frontier=None,blocked=sorted(blocked),labels=count)
            outside=next((r for r in routes if "exterior_"+objective in r["sources"]),None)
            main=next((r for r in routes if any(v!="exterior_"+objective for v in r["sources"])),None)
            comparison=dict(exteriorObjective=outside[field] if outside else None,nonExteriorObjective=main[field] if main else None,
                            exteriorImprovement=(main[field]-outside[field]) if main and outside else None,
                            recommendedExcess=(routes[0][field]-outside[field]) if outside else None)
            result["scenarios"][scenario]=dict(routes=routes,quality=quality,comparison=comparison,
                status="verified_feasible" if routes else "verification_failed" if failures else "infeasible_in_scope" if forced else "budget_unknown",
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
