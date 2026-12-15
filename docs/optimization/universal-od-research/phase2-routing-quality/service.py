"""Research planning worker. Initialises the strict road graph once per worker process."""
from collections import defaultdict
import ctypes
import hashlib
import json
import math
import os
import time
from study import HERE,VERSION,network,Dataset,QueryGraph,normalize,confirmed
from search import base_distance,solve,costs
from judge import verify,Rejected

def peak_bytes():
    if os.name!="nt":
        import resource
        return resource.getrusage(resource.RUSAGE_SELF).ru_maxrss*1024
    class Counters(ctypes.Structure):
        _fields_=[("size",ctypes.c_ulong),("faults",ctypes.c_ulong)]+[(s,ctypes.c_size_t) for s in
           ("peakWorkingSet","workingSet","peakPaged","paged","peakNonPaged","nonPaged","pagefile","peakPagefile")]
    c=Counters();c.size=ctypes.sizeof(c)
    ok=ctypes.windll.psapi.GetProcessMemoryInfo(ctypes.c_void_p(-1),ctypes.byref(c),c.size)
    return c.peakWorkingSet if ok else None

class Worker:
    def __init__(self):
        self.db=network.connect()
        obj=json.loads((HERE/"conflicts.json").read_text("utf8"))
        self.graph_hash=obj["dbSha256"]
        with network.DB.open("rb") as source:
            if hashlib.file_digest(source,"sha256").hexdigest()!=obj["dbSha256"]:raise ValueError("研究数据库与空间核验版本不一致")
        self.held=set(map(int,obj["segments"]));self.graph=Dataset(self.db)
        self.graph.arcs={k:e for k,e in self.graph.arcs.items() if e.sid not in self.held}
        self.graph.out={n:[e for e in es if e.sid not in self.held] for n,es in self.graph.out.items()}
    def run(self,raw):
        t=time.perf_counter();q=normalize(raw);p=[];status=[]
        for k in ("origin","destination"):
            c,why=confirmed(self.db,q[k])
            if c and c["sid"] in self.held:why="unsupported_data"
            p.append(c);status.append(why)
        def digest(value):
            return hashlib.sha256(json.dumps(value,sort_keys=True,ensure_ascii=False,separators=(",",":")).encode()).hexdigest()
        result=dict(version=VERSION,graphSha256=self.graph_hash,ruleSha256=digest(q["rules"]),requestSha256=digest(q),
                    request=q,timezone="Asia/Shanghai",endpointStatus=status,scenarios={})
        def done():
            result.update(workerMs=(time.perf_counter()-t)*1000,workerPeakWorkingSet=peak_bytes())
            return result
        if any(status):
            # A known access obstacle remains decisive even when the other end still needs a choice.
            result["status"]=next((s for s in status if s and s!="confirmation_required"),"confirmation_required")
            return done()
        graph=QueryGraph(self.graph,*p)
        base=base_distance(graph,q)
        if base is None:
            result["status"]="strict_disconnected";return done()
        result["status"]="evaluated"
        cap=base*(1+q["maxDetour"]/100)
        for scenario in ("S0","S1","S2"):
            found,quality=solve(graph,q,scenario,base)
            routes=[];failure=None
            for edges,wait,score in found:
                try:
                    if any(e.sid in self.held for e in edges):raise Rejected("建筑或水域空间冲突待核")
                    candidate=verify(self.db,q,scenario,p,edges,wait,cap)
                    cursor=q["depart"]+wait
                    for edge,row in zip(edges,candidate["edges"],strict=True):
                        duration,carbon=costs(edge,q)
                        if not (math.isclose(row["enter"],cursor,rel_tol=0,abs_tol=1e-8) and
                                math.isclose(row["leave"],cursor+duration,rel_tol=0,abs_tol=1e-8) and
                                math.isclose(row["kg"],carbon,rel_tol=1e-12,abs_tol=1e-10)):
                            raise Rejected("有向段时间或能耗与独立复核不一致")
                        cursor+=duration
                    value=candidate[{"kg":"kg","distance":"meters","time":"drive"}[quality["objective"]]]
                    if not math.isclose(value,score,abs_tol=1e-8,rel_tol=1e-12):raise Rejected("资源与搜索目标不一致")
                except Rejected as exc:
                    failure=str(exc);routes=[];break
                candidate["witnessSha256"]=digest(candidate["edges"])
                routes.append(candidate)
            s0=result["scenarios"].get("S0",{}).get("routes")
            for c in routes:
                ref=s0[0] if s0 else routes[0] if scenario=="S0" else None
                c["deltaMeters"]=c["meters"]-ref["meters"] if ref else None
                c["deltaSeconds"]=c["drive"]+c["wait"]-ref["drive"]-ref["wait"] if ref else None
                c["detourPct"]=100*c["deltaMeters"]/ref["meters"] if ref and ref["meters"] else None
                c["shorterVerifiedAlternative"]=any(other["meters"]<c["meters"]-1e-8 for other in routes)
            status=("verification_failed" if failure else "verified_feasible" if routes else
                    "infeasible_in_scope" if quality["complete"] else "budget_unknown")
            if failure:quality["upper"]=None
            quality["provedInScope"]=bool(routes and quality["lower"]==quality["upper"])
            result["scenarios"][scenario]=dict(status=status,reason=failure,quality=quality,routes=routes)
        return done()

_worker=None
def execute(raw):
    global _worker
    if _worker is None:_worker=Worker()
    return _worker.run(raw)
