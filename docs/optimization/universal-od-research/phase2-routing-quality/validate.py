"""Replay source OD access gates and independently evaluate policy, route and refusal fixtures."""
import csv
import json
import math
from collections import Counter, defaultdict
from copy import deepcopy
from dataclasses import replace
from datetime import date
from unittest.mock import patch
from study import HERE, PHASE1, Arc, network, pick, QueryGraph, confirmed,normalize
from shapely.geometry import shape
from preview import config,sample_request
from service import Worker
from search import interiors, Policy, solve
from judge import clip, conflict, verify, Rejected

def write_csv(name, rows):
    with (HERE/name).open('w', newline='',encoding='utf-8-sig') as f:
        out=csv.DictWriter(f,fieldnames=list(rows[0]))
        out.writeheader()
        out.writerows(rows)

def od_check(worker):
    points={}
    districts=defaultdict(Counter)
    rows=[]
    template=sample_request()
    polygon=config()['zones']['LT-01 工程参考面']
    for r in csv.DictReader((PHASE1.parent/'od-inputs.csv').open(encoding='utf-8-sig')):
        row={k:r[k] for k in ('id','stratum','originDistrict','destinationDistrict','date','departureS','vehicleClass','energy','policy')}
        ends=[]
        for side in ('origin','destination'):
            point=tuple(float(r[side+k]) for k in ('Lon','Lat'))
            if point not in points:
                cs=pick(worker.db,point)['options']
                eligible=sum(c['status']=='allowed' and c['sid'] not in worker.held for c in cs)
                reason=confirmed(worker.db,{'point':point})[1]
                if not eligible and reason=='confirmation_required':reason='unsupported_data'
                points[point]=(len(cs),eligible,reason)
            raw,strict,reason=points[point]
            row[side+'Directions']=raw
            row[side+'Strict']=strict
            row[side+'Gate']=reason
            ends.append(strict)
        # Empty strict set at either end is an independent necessary-condition certificate.
        rule=dict(template['rules'][0],id=r['policy'],geometry=polygon,vehicles=['heavy'] if r['policy']=='daily-heavy' else ['light','medium','heavy'],
                  **{'from':r['date'],'to':r['date']})
        query=dict(template,date=r['date'],depart=int(r['departureS']),vehicle=r['vehicleClass'],energy=r['energy'],rules=[rule],
                   window=int(r['windowMin'])*60,deadline=int(r['deadlineMin'])*60,maxDetour=int(r['maxDetourPct']))
        for side in ('origin','destination'):
            query[side]={'point':[float(r[side+k]) for k in ('Lon','Lat')]}
        reply=worker.run(query)
        assert reply['endpointStatus']==[row['originGate'],row['destinationGate']] and not reply['scenarios']
        row['gate']=reply['status']
        row['requestSha256']=reply['requestSha256']
        for s in ('S0','S1','S2'):row[s]=row['gate']
        row['searchStarted']=0
        row['verifiedRoutes']=0
        rows.append(row)
        bucket=districts[r['originDistrict']]
        bucket['requests']+=1
        bucket['originStrict']+=int(ends[0]>0)
        bucket['bothRaw']+=int(row['originDirections']>0 and row['destinationDirections']>0)
        bucket['bothStrict']+=int(all(ends))
        bucket['crossDistrict']+=int(r['originDistrict']!=r['destinationDistrict'])
        bucket[row['gate']]+=1
    assert len(rows)==1188 and len(districts)==13
    assert all(not (r['originStrict'] and r['destinationStrict']) for r in rows), 'New strict OD requires manual road and direction confirmation'
    write_csv('od-validation-results.csv',rows)
    write_csv('district-results.csv',[dict(district=k,**{col:c[col] for col in ('requests','crossDistrict','bothRaw','originStrict','bothStrict','permission_unknown','unsupported_data','verifiedRoutes')}) for k,c in sorted(districts.items())])
    return dict(requests=len(rows),distinctClicks=len(points),bothRaw=sum(bool(r['originDirections'] and r['destinationDirections']) for r in rows),strictEnds=sum(int(r[k+'Strict']>0) for r in rows for k in ('origin','destination')),gates=dict(Counter(r['gate'] for r in rows)))

def rectangle(x0,x1,y0=-1,y1=1):return [[x0,y0],[x1,y0],[x1,y1],[x0,y1],[x0,y0]]
def boundary_tests(q):
    rows=[]
    box={'type':'Polygon','coordinates':[rectangle(2,8)]}
    hole={'type':'Polygon','coordinates':[rectangle(2,8),rectangle(4,6,-.5,.5)]}
    multi={'type':'MultiPolygon','coordinates':[[rectangle(1,2)],[rectangle(6,9)]]}
    for name,a,b,geom,truth in [
        ('outside',(0,4),(10,4),box,[]),('inside',(3,0),(7,0),box,[(0,1)]),
        ('middle-crossing',(0,0),(10,0),box,[(.2,.8)]),('boundary-along',(0,1),(10,1),box,[]),
        ('point-tangent',(0,-1),(2,1),box,[]),('hole',(0,0),(10,0),hole,[(.2,.4),(.6,.8)]),
        ('reentry',(0,0),(10,0),multi,[(.1,.2),(.6,.9)]),('reverse',(10,0),(0,0),multi,[(.1,.4),(.8,.9)])]:
        a1=interiors(a,b,shape(geom));a2=clip(a,b,geom)
        for actual in (a1,a2):assert len(actual)==len(truth) and all(abs(x-y)<1e-12 for pair,t in zip(actual,truth) for x,y in zip(pair,t)),name
        rows.append(dict(case=name,expected=str(truth),search=str(a1),independent=str(a2),passed=1))
    edge=Arc(1,1,2,0,0,1,(3,0),(7,0),0.,1.,100.,'primary')
    for name,t,duration,mode,start,end,margin,allow,energy,days in [
        ('18:59:59',68399,10,'occupancy',25200,68400,0,False,'fuel',range(7)),
        ('19:00:00',68400,10,'occupancy',25200,68400,0,True,'fuel',range(7)),
        ('pre-opening-overlap',25199,2,'occupancy',25200,68400,0,False,'fuel',range(7)),
        ('entry-before-closure',25199,2,'entry',25200,68400,0,True,'fuel',range(7)),
        ('spans-window',25199,43202,'occupancy',25200,68400,0,False,'fuel',range(7)),
        ('release-margin',68400,1,'entry',25200,68400,30,False,'fuel',range(7)),
        ('energy-exempt',68399,10,'occupancy',25200,68400,0,True,'electric',range(7)),
        ('sunday-excluded',68399,10,'entry',25200,68400,0,True,'fuel',[0]),
        ('overnight-sunday-opening',86420,10,'occupancy',86340,120,0,False,'fuel',[6]),
        ('overnight-exact-release',86520,10,'occupancy',86340,120,0,True,'fuel',[6]),
        ('saturday-opening-next-morning',20,10,'entry',86340,120,0,False,'fuel',[5])]:
        r=dict(q['rules'][0],id=name,geometry=box,mode=mode,start=start,end=end,margin=margin,weekdays=list(days))
        config=dict(q,rules=[r],energy=energy)
        actual=bool(Policy(config,True).extend(edge,t,duration,[(0,0)],None))
        other=energy in r['exempt'] or not conflict(r,date.fromisoformat(q['date']),t,t+duration,False)
        assert actual==other==allow,name
        rows.append(dict(case=name,expected=allow,search=actual,independent=other,passed=1))
    write_csv('policy-boundary-tests.csv',rows)
    return len(rows)

class Fixture:
    def __init__(self,arcs):
        self.out=defaultdict(list)
        for e in arcs:self.out[e.u].append(e)
    def next(self,e):return self.out['O' if e is None else e.v]

def exact_paths(graph,node='O'):
    if node=='D':
        yield []
        return
    for edge in graph.out[node]:
        for tail in exact_paths(graph,edge.v):yield [edge]+tail

def oracle_tests(q):
    def arc(s,u,v,m):return Arc(s,1,s,0,u,v,(s,0),(s+.1,0),0.,1.,m,'service')
    cases=[]
    for diamonds in (3,12):
        edges=[]
        prefix=0 if diamonds==3 else 200
        for j in range(prefix):
            edges.append(arc(1000+j,'O' if j==0 else -j,-j-1,1))
        for i in range(diamonds):
            start=('O' if not prefix else -prefix) if i==0 else i
            end='D' if i+1==diamonds else i+1
            edges.extend([arc(2*i+1,start,end,2+i),arc(2*i+2,start,end,4+i)])
        graph=Fixture(edges)
        classified=[(sum(e.meters for e in p),any(e.sid==1 for e in p)) for p in exact_paths(graph)]
        enumerated=sorted(m for m,_ in classified)
        base=enumerated[0]
        for scenario in ('S0','S1','S2'):
            # First branch is inside a full-day synthetic policy; independent oracle can filter by ID.
            box={'type':'Polygon','coordinates':[rectangle(.99,1.12)]}
            config=dict(q,rules=[dict(q['rules'][0],geometry=box,start=0,end=86400)])
            paths,quality=solve(graph,config,scenario,base)
            factor=24*2.65*(1+.00065*(12-35)**2)/100000 if scenario=='S2' else 1.
            assert len(paths)==3
            feasible=sorted(m for m,banned in classified if scenario=='S0' or not banned)
            assert all(math.isclose(score,expected*factor) for (_,_,score),expected in zip(paths,feasible))
            assert math.isclose(quality['lower'],feasible[0]*factor)
            cases.append(dict(case='parallel-'+str(diamonds),directedEdges=len(edges),scenario=scenario,pathsEnumerated=len(enumerated),exact=feasible[0]*factor,actual=paths[0][2]))
        paths,quality=solve(graph,q,'S1',base,transitions=0)
        assert not paths and not quality['complete'] and quality['termination']=='transition_budget'
    empty,quality=solve(Fixture([]),q,'S1',1)
    assert not empty and quality['complete']
    return cases

def witness_checks(w,q):
    result=w.run(q)
    assert result['status']=='evaluated'
    routes=[r for s in result['scenarios'].values() for r in s['routes']]
    assert len(routes)==5 and all(s['status']=='verified_feasible' for s in result['scenarios'].values())
    for s,target,wait in [('S0',190.13,0),('S1',285.34,0),('S2',190.13,72)]:
        first=result['scenarios'][s]['routes'][0]
        assert round(first['meters'],2)==target and first['wait']==wait
    # The shorter witnessed route is a separate control: exact earliest integer release by testing 0..72 individually.
    p=[confirmed(w.db,q[k])[0] for k in ('origin','destination')]
    graph=QueryGraph(w.graph,*p)
    witnesses,_=solve(graph,q,'S0',190.14)
    direct=witnesses[0][0];cap=305
    for wait in range(73):
        try:verify(w.db,q,'S2',p,direct,wait,cap);accepted=True
        except Rejected:accepted=False
        assert accepted==(wait==72)
    for name,legs in [('wrong-direction',[replace(direct[0],sign=-direct[0].sign),*direct[1:]]),('wrong-distance',[replace(direct[0],meters=10),*direct[1:]]),('wrong-geometry',[replace(direct[0],a=(114,30)),*direct[1:]]),('broken-chain',direct[:1]+direct[2:])]:
        try:verify(w.db,q,'S0',p,legs,0,cap)
        except Rejected:continue
        raise AssertionError(name)
    with patch('service.verify',side_effect=Rejected('fault injection')):
        bad=w.run(q);assert all(s['status']=='verification_failed' and not s['routes'] for s in bad['scenarios'].values())
    electric=w.run(dict(q,energy='electric'))
    light=w.run(dict(q,vehicle='light'))
    for rr in (electric,light):assert round(rr['scenarios']['S1']['routes'][0]['meters'],2)==190.13
    both=deepcopy(q);both['rules'].append(dict(both['rules'][0],id='later-release',end=68430))
    assert w.run(both)['scenarios']['S2']['routes'][0]['wait']==102
    (HERE/'real-road-witnesses.json').write_text(json.dumps(result,ensure_ascii=False,indent=1),'utf8')
    return len(routes)

def main():
    w=Worker();q=sample_request()
    for malformed in [dict(q,turnViaWay=[1,2]),dict(q,date='20261025'),
                      dict(q,rules=[dict(q['rules'][0],conditional='school holiday')]),
                      dict(q,rules=[dict(q['rules'][0],**{'from':'20260101'})])]:
        try:normalize(malformed)
        except ValueError:continue
        raise AssertionError('unsupported constraint accepted')
    summary=dict(od=od_check(w),policyCases=boundary_tests(q),exact=oracle_tests(q),realWitnesses=witness_checks(w,q),strictDirected=len(w.graph.arcs),quarantined=len(w.held))
    (HERE/'validation.json').write_text(json.dumps(summary,indent=2,ensure_ascii=False),'utf8')
    print(json.dumps(summary,ensure_ascii=False))
if __name__=='__main__':main()
