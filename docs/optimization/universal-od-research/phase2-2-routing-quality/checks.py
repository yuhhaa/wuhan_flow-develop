"""Regression witnesses, exact small graphs, policy edges, tampering and withheld source roads."""
import csv
import importlib.util
import itertools
import json
import math
import sqlite3
from copy import deepcopy
from dataclasses import replace
from pathlib import Path
from unittest.mock import patch
from study import HERE, LL, network, normalize
from access import PREVIOUS, options, way_evidence
from preview import sample_request
from citygraph import Network,Trip
from service import Worker
from judge import verify,Rejected,source_segment
from replay import EVIDENCE

def imported(name):
    spec=importlib.util.spec_from_file_location(name,PREVIOUS/(name+".py"))
    mod=importlib.util.module_from_spec(spec);spec.loader.exec_module(mod);return mod
def select_ends(db,q):
    return [next(c for c in options(db,q[k]["point"],q.get("mode","strict"),q["vehicle"])["options"]
                 if (c["sid"],c["direction"])==(q[k]["sid"],q[k]["direction"])) for k in ("origin","destination")]
def subset(db,q,path):
    picks=select_ends(db,q)
    return verify(db,q,"S0",picks,path,0,math.inf)
def archived(w,q):
    evidence=json.loads((PREVIOUS/"real-road-witnesses.json").read_text("utf8"));picks=select_ends(w.db,q)
    hits=0
    for s,report in evidence["scenarios"].items():
        for route in report["routes"]:
            path=[]
            for i,row in enumerate(route["edges"]):
                e=w.net.arc(2*row["sid"]+(row["direction"]<0))
                x,y=[(f-e.lo)/(e.hi-e.lo) for f in row["fraction"]]
                path.append(e.cut(x,y,"O" if i==0 else e.u,"D" if i==len(route["edges"])-1 else e.v))
            other=verify(w.db,q,s,picks,path,route["wait"],305)
            assert math.isclose(other["meters"],route["meters"],abs_tol=1e-7)
            hits+=1
    controls=list(csv.DictReader((PREVIOUS/"road-controls.csv").open(encoding="utf-8-sig")))
    negatives=0
    for row in controls:
        if not row["sid"]:continue
        sid=int(row["sid"]);sign=int(row["direction"]);e=w.net.arc(2*sid+(sign<0))
        point=lambda t:[a+(b-a)*t for a,b in zip(e.a,e.b)]
        query=dict(q,origin=dict(sid=sid,direction=sign,point=point(.25)),destination=dict(sid=sid,direction=sign,point=point(.75)))
        reply=w.run(query)
        if row["expected"]=="evaluated":
            for report in reply["scenarios"].values():
                r=report["routes"][0];assert len(r["edges"])==1 and math.isclose(r["meters"],e.meters/2,abs_tol=.01);hits+=1
        else:assert not reply["scenarios"];negatives+=1
    assert hits==44
    trip=Trip(w.net,*picks,w.net.usable("strict","medium",None))
    path=trip.static("distance",trip.mask,lambda e:True)
    margins=[]
    for margin,expected in [(0,72),(30,102),(60,132)]:
        query=deepcopy(q);query["rules"][0]["margin"]=margin
        for wait in [expected-1,expected]:
            try:r=verify(w.db,query,"S2",picks,path,wait,305);ok=True
            except Rejected:ok=False
            assert ok==(wait==expected)
            base=verify(w.db,query,"S0",picks,path,0,305)
            entry=next(z["enter"] for e in base["edges"] for z in e["zones"])+wait
            margins.append(dict(margin=margin,wait=wait,entry=entry,accepted=ok))
    for bad in [[replace(path[0],sign=-path[0].sign),*path[1:]],[replace(path[0],meters=1),*path[1:]],
                [replace(path[0],a=(114.,30.)),*path[1:]],path[:1]+path[2:]]:
        try:verify(w.db,q,"S0",picks,bad,0,305)
        except Rejected:continue
        raise AssertionError("tampered witness")
    with patch("service.verify",side_effect=Rejected("fault injection")):
        reply=w.run(q)
        assert not any(rep["routes"] for rep in reply["scenarios"].values())
    crossings=[]
    base=verify(w.db,q,"S0",picks,path,0,305)
    zones=[z for e in base["edges"] for z in e["zones"]]
    ahead=zones[0]["enter"]-q["depart"];behind=zones[-1]["leave"]-q["depart"]
    for depart in (math.floor(25200-behind),math.ceil(25200-behind),math.floor(25200-ahead),
                   math.ceil(25200-ahead),math.floor(68400-ahead),math.ceil(68400-ahead)):
        query=dict(q,depart=depart)
        lo=depart+ahead;hi=depart+behind;truth=max(25200,lo)>=min(68400,hi)
        try:verify(w.db,query,"S1",picks,path,0,305);accepted=True
        except Rejected:accepted=False
        assert truth==accepted
        crossings.append(dict(depart=depart,enter=lo,leave=hi,accepted=accepted))
    return {"fixedRoadBoundaryShifts":crossings,"archivedWitnesses":hits,"negativeControls":negatives,"tamperedRejected":4,"marginChecks":margins}

def exact(diamonds):
    db=sqlite3.connect(":memory:");db.row_factory=sqlite3.Row
    with network.connect() as source:
        for table in ["way","seg","restriction","box"]:
            db.execute(source.execute("select sql from sqlite_master where name=?",(table,)).fetchone()[0])
    root=network.XY.transform(114.27,30.55);points={};length={};choices=[];sid=0
    def node(x,y):
        points[len(points)+10]=(root[0]+x,root[1]+y)
        return max(points)
    def edge(u,v):
        nonlocal sid
        sid+=1;x,y=points[u];X,Y=points[v];length[sid]=math.hypot(X-x,Y-y)
        tags=json.dumps({"highway":"primary","oneway":"yes","motor_vehicle":"yes"})
        db.execute("insert into way values (?,?,?,?,?,?,?,?,?,?,?)",(sid,"fixture","primary","","","",1,"allowed","explicit_general_motor_access",tags,1))
        db.execute("insert into seg values (?,?,?,?,?,?,?,?,?,?,?,?,?,?)",(sid,sid,0,u,v,0,1,x,y,X,Y,"fixture",1,"allowed"))
        db.execute("insert into box values (?,?,?,?,?)",(sid,min(x,X),max(x,X),min(y,Y),max(y,Y)))
        return sid
    u=node(0,0);v=node(20,0);first=edge(u,v)
    for i in range(diamonds):
        a=node(30+i*20,0);b=node(30+i*20,10);end=node(40+i*20,0)
        choices.append([(edge(v,a),edge(a,end)),(edge(v,b),edge(b,end))]);v=end
    last=edge(v,node(40+diamonds*20,0))
    w=Worker.__new__(Worker);w.db=db;w.net=Network(db)
    q=sample_request()
    for side,k in [("origin",first),("destination",last)]:
        e=w.net.arc(k*2);q[side]=dict(point=[(a+b)/2 for a,b in zip(e.a,e.b)],sid=k,direction=1)
    # Real terminal positions plus directed segment inclusions, independent path enumeration.
    q["rules"][0].update(includeSegments=[choices[0][0][0]],start=0,end=86400)
    reply=w.run(q);rows=[]
    for s,rep in reply["scenarios"].items():
        sizes=[length[first]/2+length[last]/2+sum(length[k] for pair in route for k in pair)
               for route in itertools.product(*choices) if s=="S0" or route[0]!=choices[0][0]]
        expect=min(sizes);actual=rep["routes"][0]["meters"]
        assert abs(expect-actual)<.005 and rep["quality"]["provedInScope"],(s,expect,actual)
        assert not any(r["policyConflicts"] for r in rep["routes"]) if s!="S0" else True
        rows.append(dict(diamonds=diamonds,enumerated=2**diamonds,scenario=s,meters=actual,exact=expect))
    if diamonds==3:
        # Force the time-label producer to offer a longer but valid path. The
        # real native exterior comparator and independent judge still run.
        q["depart"]=68390;q["rules"][0]["end"]=68400;q["rules"][0]["start"]=25200
        picks=select_ends(db,q);trip=Trip(w.net,*picks,w.net.usable("strict","medium",None))
        slow=[trip.first,*[w.net.arc(k*2) for options in choices for k in options[1]],trip.last]
        def longer(trip,q,policy,cap,objective,limit,consider):
            assert consider(slow,"time_labels")
            return "verified_label",1,set()
        with patch("service.optimize",return_value=None), patch("service.temporal",side_effect=longer):
            rep=w.run(q)["scenarios"]["S1"]
        assert "exterior_distance" in rep["routes"][0]["sources"] and rep["comparison"]["exteriorImprovement"]>10
        rows.append(dict(case="shorter_verified_exterior",shorter=rep["routes"][0]["meters"],longer=rep["comparison"]["nonExteriorObjective"]))
    return rows

def main():
    w=Worker();q=sample_request()
    legacy=imported("validate");legacy.HERE=EVIDENCE
    out=archived(w,q);out["oldBoundaryCases"]=legacy.boundary_tests(q)
    out["nativeExact"]=exact(3)+exact(12)
    from access import admitted
    assert not admitted(way_evidence({"highway":"service","maxweight":"5"},"","medium",7),"simulation")
    assert not admitted(way_evidence({"highway":"service","access":"private"},"","heavy",None),"simulation")
    assert way_evidence({"highway":"primary","hgv":"yes","goods":"no"},"","medium",8)=="vehicle_positive"
    q=sample_request();q["rules"][0].update(includeSegments=[228913]);q["depart"]=43200
    rep=w.run(q);assert all(not rep["scenarios"][s]["routes"] for s in ["S1","S2"])
    second=deepcopy(q["rules"][0]);second["id"]="exemption";second["includeSegments"]=[];second["excludeSegments"]=[228913]
    q["rules"].append(second);assert not w.run(q)["scenarios"]["S2"]["routes"]
    # Held out by deterministic source ID; these inputs never take part in OD matching or parameter choices.
    held=[]
    for district in ["黄陂区","东西湖区","汉南区","青山区"]:
        row=w.db.execute("select * from seg where district=? and status='unknown' and mask=3 order by id desc limit 1",(district,)).fetchone()
        e=w.net.arc(row["id"]*2);q=dict(sample_request(),mode="simulation")
        for k,f in [("origin",.19),("destination",.83)]:
            q[k]=dict(point=[x+(y-x)*f for x,y in zip(e.a,e.b)],sid=e.sid,direction=1)
        rep=w.run(q);held.append(dict(district=district,sid=e.sid,status=rep["status"],outcomes={s:r["status"] for s,r in rep["scenarios"].items()}))
        (EVIDENCE/("holdout-"+str(e.sid)+".json")).write_text(json.dumps(rep,ensure_ascii=False),"utf8")
    from search import Policy
    q=sample_request();q["avoid"]=True;q["energy"]="electric"
    rep=w.run(q);assert not any(z for e in rep["scenarios"]["S1"]["routes"][0]["edges"] for z in e["zones"])
    first=w.net.arc(2*228913);other=replace(first,sid=228932)
    q["rules"][0]["includeSegments"]=[first.sid];q["rules"][0]["excludeSegments"]=[other.sid]
    pol=Policy(q,True);rule,geom,_=pol.rules[0]
    assert pol.spans(rule,geom,first)==[(0.,1.)] and pol.spans(rule,geom,other)==[]
    out["holdout"]=held
    (EVIDENCE/"checks.json").write_text(json.dumps(out,ensure_ascii=False,indent=2),"utf8")
    print(json.dumps(out,ensure_ascii=False))
if __name__=="__main__":main()

