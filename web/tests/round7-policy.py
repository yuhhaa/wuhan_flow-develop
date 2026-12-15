"""Round 7. Read-only API exercises with independent SQL, calendar and geometry checks.

Usage from the personal worktree: python -B -X utf8 web/tests/round7-policy.py OUT [--offline]
OUT must be a fresh D: evidence directory. Offline mode reads the original request/response pairs.
No app server, new network or historical evidence is built by these tests.
"""
import csv, gzip, hashlib, http.client, json, math, sys
from collections import Counter, defaultdict
from datetime import date, timedelta
from pathlib import Path
from copy import deepcopy

ROOT = Path(__file__).resolve().parents[2]
BASE = ROOT / 'docs/optimization/universal-od-research'
sys.path.insert(0, str(BASE / 'phase2-4'))
from local import HERE24, DB, read, ro, sha
from referee import Referee, digest
from shapely.geometry import LineString, shape, Point
from pyproj import Transformer

if not __debug__:
    raise RuntimeError('Run without optimization: checks use assertions')
OUT = Path(sys.argv[1]).resolve()
assert OUT.drive.upper() == 'D:' and len(OUT.parts) >= 5
OFFLINE = '--offline' in sys.argv
if not OFFLINE:
    (OUT/'wire').mkdir(parents=True,exist_ok=False)
db = ro(DB)
db.execute('PRAGMA temp_store=MEMORY')
assert sha(DB) == 'c27585a9dcaa72b08792a92c1a16d54e970dd3b4c454e441361b6cafe53bed76'
expected = {(x['id'],x['mode'],x['scenario']):x for x in read(HERE24/'od-regression-results.csv')}
assert len(expected) == 7128
MODEL = json.loads((HERE24/'evidence/run.json').read_bytes())['model']
LL = Transformer.from_crs(32650,4326,always_xy=True)
requests, reports, districts, structures = [], {}, [], []
def csvout(name, rows):
    if not OFFLINE:
        assert rows
        with (OUT/name).open('x',encoding='utf-8-sig',newline='') as f:
            w=csv.DictWriter(f,fieldnames=list(rows[0]))
            w.writeheader()
            w.writerows(rows)

def call(label,op,data):
    fn=OUT/'wire'/f'{label}-{op}.json.gz'
    body=json.dumps(data,ensure_ascii=False,separators=(',',':')).encode()
    if OFFLINE:
        packet=json.loads(gzip.decompress(fn.read_bytes()))
        assert packet['request']==data
        raw=packet['response'].encode()
        status=packet['http']
    else:
        conn=http.client.HTTPConnection('127.0.0.1',5257,timeout=190)
        try:
            conn.request('POST','/api/routing/v24/'+op,body,
                         {'Content-Type':'application/json','Origin':'http://127.0.0.1:5257'})
            res=conn.getresponse()
            raw=res.read()
            status=res.status
        finally: conn.close()
        packet={'request':data,'response':raw.decode(),'http':status}
        fn.write_bytes(gzip.compress(json.dumps(packet,ensure_ascii=False).encode(),mtime=0))
    obj=json.loads(raw)
    requests.append(dict(case=label,method=op,http=status,request=hashlib.sha256(body).hexdigest(),
                         response=hashlib.sha256(raw).hexdigest(),status=obj.get('status',obj.get('diagnosis',''))))
    assert status==200,(label,status,obj.get('error'))
    return obj

def run(label, q):
    a=call(label,'plan',q)
    assert a['graphSha256']==sha_db and a['modelSha256']==MODEL and a['request']==q
    assert a['requestSha256']==digest([a['version'],MODEL,sha_db,q,a['snaps']])
    reports[label]=a
    return a

def mid(sid,f):
    x=db.execute('select ax,ay,bx,by from seg where id=?',(sid,)).fetchone()
    return list(LL.transform(x[0]+f*(x[2]-x[0]),x[1]+f*(x[3]-x[1])))

def pick(tag,pt):
    return call(tag,'pick',dict(mode='simulation',vehicle='medium',massT=None,point=pt))
def short(start,end,sign=1):
    def at(i,f):return dict(point=mid(i,f if sign==1 else 1-f),sid=i,direction=sign)
    return dict(template,origin=at(start,.20),destination=at(end,.80),depart=32400,rules=[])

sha_db=sha(DB)
frozen=['OD0015','OD0056','OD0099','OD0169','OD0401','OD0996','OD1118','OD0235','OD0464',
        'OD0783','OD0413','OD0701','OD1076','OD0602','OD1154','OD1167','OD0290']
frozen += [od for (od,mode,scenario),row in expected.items()
           if mode=='simulation' and scenario=='S0' and int(row['conflicts'] or 0)>0 and od not in frozen]
for id in frozen+['strict']:
    mode='strict' if id=='strict' else 'simulation'
    od='OD1167' if id=='strict' else id
    q=call(id,'case',dict(id=od,mode=mode))
    a=run(id,q)
    print(id,a['status'],a.get('connectivity',{}).get('stage',''),flush=True)
    for sc in ('S0','S1','S2'):
        ref=expected[od,mode,sc]
        if ref['status']=='endpoint_reconfirmation':
            assert not a['scenarios']
            continue
        assert ref['requestHash']==a['requestSha256'],(id,sc,'hash')
        entry=a['scenarios'].get(sc,{'status':a['status'],'routes':[]})
        assert entry['status']==ref['status']
        assert len(entry['routes'])==int(ref['returned'])
        if entry['routes']:assert entry['routes'][0]['hash']==ref['routeHash']
template=reports['OD1154']['request']

for i,name in db.execute('select id,name from district order by id'):
    cnt,meters,ways=db.execute('select count(*),sum(m),count(distinct way) from seg where owner=?',(i,)).fetchone()
    choices=db.execute("""select s.id,w.id from seg s join way w on s.way=w.id
       where owner=? and s.m>50 and w.mask=1 and w.access_state='unknown' and w.highway in ('primary','secondary','tertiary','trunk')
       order by s.id limit 12""",(i,)).fetchall()
    for sid,way in choices:
        label=f'district-{i:02d}-{sid}'
        c=pick(label,mid(sid,.50))
        same=[p for p in c['options'] if p['sid']==sid]
        if not any(x['selectable'] and x['direction']==1 for x in same):continue
        assert not any(x['direction']==-1 and x['selectable'] for x in same)
        a=run(label,short(sid,sid))
        if not a['scenarios'].get('S1',{}).get('routes'):continue
        districts.append(dict(district=name,owner=i,segments=cnt,ways=ways,km=round(meters/1000,6),sid=sid,way=way,
                              sign=1,snap_m=same[0]['meters'],permission=same[0]['roadAccessEvidence'],case=label))
        break
    print(name,len(districts),flush=True)
assert len(districts)==13
for label,x,y,sign in [('bridge',66,68,1),('tunnel',9849,9850,1),('ramp',828,828,1),('reverse',37679,37679,-1)]:
    p=pick(label,mid(y,.50))
    a=run(label,short(x,y,sign))
    print(label,a['status'],[(o['sid'],o['direction'],o['selectable']) for o in p['options'] if o['sid']==y],flush=True)
    for edge in a['scenarios'].get('S1',{}).get('routes',[{}])[0].get('edges',[]):
        structures.append(dict(case=label,**{k:edge[k] for k in ('sid','way','name','highway','from','to','direction','bridge','tunnel','layer','level')}))
bad=short(districts[0]['sid'],districts[0]['sid'])
bad['origin']['direction']=-1
run('wrong-direction',bad)
for i,pt in enumerate(([112.3,28.3],[114.39,30.55],[114.396,30.563],[114.414,30.558],[114.363,30.556],[114.375,30.571])):
    p=pick(f'lake-{i}',pt)
    print('point',pt,p['diagnosis'],len(p['options']),flush=True)
    if not p['options']:run(f'lake-{i}',dict(template,origin={'point':list(pt)}))

# Same signed segment, exact daily boundaries, blanket occupancy and in-zone waiting.
sid=districts[0]['sid']
window=short(sid,sid)
def change_rule(q,**kw):
    return dict(q,rules=[{**template['rules'][0],**kw}])
box=[[[112,28],[117,28],[117,33],[112,33],[112,28]]]
zone=dict(type='Polygon',coordinates=box)
for label,t,margin in [('open',68400,0),('close',25200,0),('pre-open',68399,0),('margin',68400,30),('released',68430,30)]:
    run(label,change_rule(dict(window,depart=t),geometry=zone,margin=margin))
run('electric',change_rule(dict(window,energy='electric'),geometry=zone))
run('other-class',change_rule(window,geometry=zone,vehicles=['heavy']))
tomorrow=(date.fromisoformat(template['date'])+timedelta(days=1)).isoformat()
run('midnight-edge',change_rule(dict(window,depart=86399),geometry=zone,start=0,end=3600,**{'from':tomorrow,'to':tomorrow},weekdays=[0]))
run('midnight-wait',change_rule(dict(template,depart=86399),start=0,end=899,**{'from':tomorrow,'to':tomorrow},weekdays=[0]))
run('midnight-inactive',change_rule(dict(template,depart=86399),start=0,end=899,**{'from':tomorrow,'to':tomorrow},weekdays=[6]))
run('overnight',change_rule(dict(window,depart=86399),geometry=zone,start=82800,end=3600))
run('od1154-no-wait',dict(template,window=0))
csvout('http.csv',requests)
csvout('districts.csv',districts)
csvout('structures.csv',structures)

# Offline checks replay the exact browser API responses, not regenerated snapshots.
from exact_geometry import ExactPolygon
referee=Referee()
precision=[]
rows,intervals,legs,cases,negative,loops=[],[],[],[],[],[]
def near(a,b,t=2e-6):
    assert abs(a-b)<=t,(a,b,t)

def check_claim(a,sc,r):
    q=a['request']
    bound=a['scenarios']['S0']['quality']['relaxedLower']*(1+q['maxDetour']/100)
    audit=referee.verify(q,a['snaps'],r,sc,bound)
    assert audit['conflicts']==r['policyConflicts']
    assert audit['zones']==[edge['zones'] for edge in r['edges']]
    for k in ('gates','pending','edges','layerTransitions'):
        assert audit[k]==r['audit'][k],k
    near(audit['unknownMeters'],r['pendingMeters'])
    for edge in r['edges']:
        tags=referee.segment(edge['sid'])['tags']
        for k in ('bridge','tunnel','level','layer'):
            assert tags.get(k,'')==edge[k]
    return audit

def periods(q,rule):
    # Build absolute half-open intervals anchored on their effective civil day.
    for shift in (-1,0,1):
        day=date.fromisoformat(q['date'])+timedelta(days=shift)
        if day.weekday() not in rule['weekdays'] or not rule['from']<=day.isoformat()<=rule['to']:continue
        t=shift*86400
        yield t+rule['start'],t+rule['end']+rule['margin']+86400*int(rule['end']<rule['start'])

def interior(line,poly):
    # Reclip with GEOS, independently of the LT-01 interval index and search masks.
    cut=line.intersection(poly)
    for v in getattr(cut,'geoms',[cut]):
        if v.geom_type!='LineString' or not v.length or not poly.contains(v.interpolate(.5,normalized=True)):continue
        yield sorted(line.project(Point(v.coords[i]),normalized=True) for i in [0,-1])

def check_space(label,sc,rank,r,q,policies):
    hits=0
    sig=None
    for idx,e in enumerate(r['edges'],1):
        if sig:
            assert sig['to']==e['from']
            near(math.dist(sig['coordinates'][1],e['coordinates'][0]),0,2e-9)
        sig=e
        line=LineString(e['coordinates'])
        dt=e['leave']-e['enter']
        nz=0
        for rule,g,active,windows,boundary,oracle in policies:
            assert rule['mode']=='occupancy' and not rule.get('includeSegments') and not rule.get('excludeSegments')
            if idx==1 and r['wait'] and active and g.contains(Point(line.coords[0])):
                assert not any(max(q['depart'],lo)<min(e['enter'],hi) for lo,hi in windows)
            spans=[(e['enter']+x*dt,e['enter']+y*dt) for x,y in interior(line,g)] if line.length else []
            zones=[z for z in e['zones'] if z['rule']==rule['id']]
            if line.distance(boundary) <= 1e-10 and line.length and g.geom_type=='Polygon':
                # GEOS may round a many-digit LT-01 intersection to a point. Keep even a positive
                # sub-nanosecond conflict from the exact interval. No epsilon permit.
                exact=oracle.spans(*map(tuple,e['coordinates']))
                exact_times=[(e['enter']+x*dt,e['enter']+y*dt) for x,y in exact]
                if len(spans)!=len(exact_times):precision.append(dict(case=label,scenario=sc,rank=rank,edge=idx,sid=e['sid'],geos=json.dumps(spans),exact=json.dumps(exact_times)))
                spans=exact_times
            assert len(spans)==len(zones),(label,sc,idx,len(spans),len(zones))
            for (t0,t1),z in zip(sorted(spans),zones):
                near(t0,z['enter'])
                near(t1,z['leave'])
                assert z['active']==active
                overlap=sum(max(0,min(t1,hi)-max(t0,lo)) for lo,hi in windows) if active else 0
                assert (z['decision']=='基准冲突')==(overlap>0)
                assert sc=='S0' or not overlap,(label,sc,idx,t0,t1,windows)
                hits+=int(overlap>0)
                nz+=1
                intervals.append(dict(case=label,scenario=sc,rank=rank,edge=idx,sid=e['sid'],rule=rule['id'],
                                      active=active,enter_s=t0,leave_s=t1,banned_s=overlap,windows=json.dumps(windows)))
        assert nz==len(e['zones'])
        legs.append(dict(case=label,scenario=sc,rank=rank,edge=idx,**{k:e[k] for k in
                        ('sid','way','seq','direction','from','to','bridge','tunnel','layer','level','highway',
                         'roadAccessEvidence','meters','enter','leave','kg')},zone_count=nz))
    assert hits==len(r['policyConflicts'])
    return hits

def shorten(key,sc,r,a):
    # A shorter visual line need not be an admissible route. Remove only exact
    # repeated-node walks on copies and replay the remaining directed edges.
    visited={}
    for j,edge in enumerate(r['edges'][:-1]):
        n=edge['to']
        if n in visited:
            i=visited[n]
            edges=deepcopy(r['edges'][:i+1]+r['edges'][j+1:])
            time=a['request']['depart']+r['wait']
            for e in edges:
                dt=e['leave']-e['enter']
                e['enter']=time
                time+=dt
                e['leave']=time
            trial=dict(r,edges=edges,hash=digest(edges),drive=time-a['request']['depart']-r['wait'],
                       meters=sum(e['meters'] for e in edges),kg=sum(e['kg'] for e in edges))
            try:
                referee.verify(a['request'],a['snaps'],trial,sc,r['meters'])
            except ValueError as err:
                assert 'policy' in str(err)
                reason='policy'
            except AssertionError:
                # Determine whether the newly adjacent arcs make a prohibited immediate reversal.
                u,v=edges[i],edges[i+1]
                assert u['from']==v['to'] and u['sid']==v['sid'] and u['direction']==-v['direction'] and n not in referee.circles
                reason='unsupported_u_turn'
            else:reason='feasible'
            loops.append(dict(case=key,scenario=sc,cutAt=n,firstRemoved=i+2,lastRemoved=j+1,reason=reason,
                             saved_m=r['meters']-trial['meters'],saved_s=r['drive']-trial['drive']))
        visited[n]=j

for key,a in reports.items():
    q=a['request']
    policies=[]
    for rule in q['rules']:
        g=shape(rule['geometry'])
        policies.append((rule,g,q['vehicle'] in rule['vehicles'] and q['energy'] not in rule['exempt'],
                         list(periods(q,rule)),g.boundary,ExactPolygon(g)))
    for sc in ('S0','S1','S2'):
        response=a['scenarios'].get(sc,{})
        routes=response.get('routes',[])
        qual=response.get('quality',{})
        cases.append(dict(case=key,scenario=sc,status=response.get('status',a['status']),
                     blocker=a.get('connectivity',{}).get('stage',''),termination=qual.get('termination',''),
                     routes=len(routes),objective=qual.get('objective',''),lower=qual.get('lower'),upper=qual.get('upper'),
                     proven=qual.get('provedInScope',False),requestSha256=a['requestSha256']))
        if not routes:
            assert response.get('status')!='verified_feasible'
            continue
        assert response['status']=='verified_feasible'
        assert response['policyCheck']==('counterfactual_replay' if sc=='S0' else 'independently_verified')
        base=a['scenarios']['S0']['routes'][0]
        for rank,r in enumerate(routes,1):
            assert r['hash']==r['witnessSha256']==digest(r['edges'])
            audit=check_claim(a,sc,r)
            conflicts=check_space(key,sc,rank,r,q,policies)
            if rank==1 and r['revisitedNodes']:shorten(key,sc,r,a)
            amount=r[{'kg':'kg','distance':'meters','time':'drive'}[qual['objective']]]
            if rank==1:
                near(amount,qual['upper'])
                if qual['provedInScope']:near(amount,qual['lower'])
            assert amount>=qual['upper']-1e-7
            near(r['deltaMeters'],r['meters']-base['meters'])
            rows.append(dict(case=key,scenario=sc,rank=rank,meters=r['meters'],drive_s=r['drive'],wait_s=r['wait'],
                      depart_s=q['depart'],finish_s=q['depart']+r['wait']+r['drive'],kgCO2=r['kg'],extra_m=r['deltaMeters'],
                      extra_drive_s=r['drive']-base['drive'],detour_pct=r['detourPct'],first_zone_s=next((z['enter'] for e in r['edges'] for z in e['zones']),None),
                      conflicts=conflicts,repeated=r['repeatedSegments'],revisits=r['revisitedNodes'],turns=r['turns'],hairpins=r['hairpins'],
                      layers=len(audit['layerTransitions']),gates=json.dumps(audit['gates']),pending_m=audit['unknownMeters'],
                      edge_count=audit['edges'],evidence_sha256=r['hash']))
    if a['status']!='evaluated':assert not a['scenarios']

def first(key,sc):
    return reports[key]['scenarios'][sc]['routes'][0]

for num,stage in [('0015','access'),('0056','turns'),('0099','physical'),('0169','direction')]:
    a=reports['OD'+num]
    assert a['status']=='directed_disconnected' and a['connectivity']['stage']==stage
    assert next(k for k in ['physical','direction','turns','access'] if not a['connectivity']['layers'][k])==stage
for key,status in [('lake-0','no_record_within_1km'),('lake-1','outside_75m'),('strict','truck_positive_missing'),
                   ('OD0401','confirmation_required'),('wrong-direction','confirmation_required')]:
    assert reports[key]['status']==status,(key,status)
for key in ['OD0996','OD1118']:
    assert all(v['quality']['termination']=='fastest_exceeds_deadline' and not v['routes'] for v in reports[key]['scenarios'].values())
for key in ('close','pre-open','margin','midnight-edge','overnight'):
    assert first(key,'S0')['policyConflicts']
    assert all(not reports[key]['scenarios'][sc]['routes'] for sc in ('S1','S2'))
for key in ('open','released','electric','other-class','midnight-inactive'):
    assert not first(key,'S0')['policyConflicts'] and first(key,'S1') and first(key,'S2')
assert first('midnight-edge','S0')['policyConflicts'][0]['enter']==86400
assert first('midnight-wait','S2')['wait']==first('OD1154','S2')['wait']==259
assert first('od1154-no-wait','S2')['wait']==0
assert not reports['od1154-no-wait']['scenarios']['S2']['quality']['provedInScope']
assert all(e['bridge']=='yes' and e['layer']=='1' for e in first('bridge','S1')['edges'])
assert first('tunnel','S1')['edges'][-1]['tunnel']=='yes' and first('tunnel','S1')['edges'][-1]['layer']=='-1'
assert first('ramp','S1')['edges'][0]['highway'].endswith('_link')
assert first('reverse','S1')['edges'][0]['direction']==-1
assert len(loops)>=10 and not any(r['reason']=='feasible' for r in loops)

# Rehash corrupt copies so a checksum alone cannot explain the rejection.
for fault in ('ban','direction','node','bridge','tunnel','layer','access','deadline','endpoint','emission','time','wait','missing-zone','false-allow'):
    key={'bridge':'bridge','tunnel':'tunnel','layer':'ramp','wait':'OD1154','missing-zone':'OD1154'}.get(fault,'OD1167')
    sc='S2' if fault in ('wait','missing-zone') else 'S1'
    a=deepcopy(reports[key])
    r=deepcopy(first(key,'S0' if fault=='ban' else sc))
    e=r['edges'][0]
    if fault=='direction':e['direction']*=-1
    if fault=='node':e['to']=-234567
    if fault=='bridge':e['bridge']=''
    if fault=='tunnel':r['edges'][-1]['tunnel']=''
    if fault=='layer':e['layer']='0'
    if fault=='access':a['request']['mode']='strict'
    if fault=='deadline':a['request']['deadline']=1
    if fault=='endpoint':a['request']['destination']['sid']=-1
    if fault=='emission':e['kg']+=.1
    if fault=='time':e['enter']+=1
    if fault=='wait':
        r['wait']-=1
        for edge in r['edges']:
            edge['enter']-=1
            edge['leave']-=1
    if fault=='missing-zone':next(z for z in r['edges'] if z['zones'])['zones']=[]
    if fault=='false-allow':e['roadAccessEvidence']='common_positive'
    r['hash']=r['witnessSha256']=digest(r['edges'])
    try: check_claim(a,sc,r)
    except (AssertionError,ValueError) as err:
        if fault in ('ban','wait'):assert 'policy' in str(err)
        negative.append(dict(case=key,scenario=sc,alteration=fault,result='rejected',reason=str(err) or 'assertion'))
    else:raise AssertionError(('accepted corrupt witness',fault))
totals=dict(
    model=MODEL,graph=sha_db,requests=len(requests),plans=len(reports),frozen_simulation=len(frozen),
    status=Counter(v['status'] for v in reports.values()),scenarios=len(cases),districts=len(districts),
    routes=Counter(r['scenario'] for r in rows),primary=Counter(r['scenario'] for r in rows if r['rank']==1),
    proved=Counter(r['scenario'] for r in cases if r['proven'] and r['routes']),edges=Counter(r['scenario'] for r in legs),
    intervals=Counter(r['scenario'] for r in intervals),violations=sum(r['conflicts'] for r in rows if r['scenario']!='S0'),
    baseline_conflicts=sum(r['conflicts'] for r in rows if r['scenario']=='S0'),
    with_baseline_conflicts=sum(r['conflicts']>0 for r in rows if r['scenario']=='S0'),
    unknown_permission=sum(r['pending_m']>0 for r in rows),negative=len(negative),shortcuts=Counter(r['reason'] for r in loops),
    precision_fallbacks=len(precision),integrity_guarded=True)
print(json.dumps(totals,ensure_ascii=False))

def network_check():
    result={key:db.execute('select count(*) from '+key).fetchone()[0] for key in
            ('way','node','seg','arc','turn_block','district')}
    result['invalid_directions']=db.execute("""
        select count(*) from arc a join seg s on a.seg=s.id join way w on s.way=w.id
        where a.sign not in (-1,1) or (a.sign=1 and ((w.mask & 1)=0 or a.u!=s.u or a.v!=s.v))
         or (a.sign=-1 and ((w.mask & 2)=0 or a.u!=s.v or a.v!=s.u))
        """).fetchone()[0]
    result['distinct_arcs']=db.execute("select count(*) from (select seg,sign from arc group by seg,sign)").fetchone()[0]
    result['expected_arcs']=db.execute("""
        select sum((w.mask & 1)+((w.mask & 2)/2)) from seg s join way w on s.way=w.id
        """).fetchone()[0]
    assert result['invalid_directions']==0
    assert result['expected_arcs']==result['arc']==result['distinct_arcs']
    assert result['district']==len(districts)
    assert result['seg']==sum(row['segments'] for row in districts)
    return result

network=network_check()
if OFFLINE:
    assert totals==json.loads((OUT/'summary.json').read_bytes())
    assert network==json.loads((OUT/'network.json').read_bytes())
    assert read(OUT/'http.csv')==[{k:str(v) for k,v in row.items()} for row in requests]
else:
    with (OUT/'network.json').open('x',encoding='utf8') as f:
        json.dump(network,f,ensure_ascii=False,indent=2)
    for name,values in [('cases',cases),('edges',legs),('routes',rows),('policy-spans',intervals),('negative',negative),('shortcuts',loops),('precision',precision)]:
        csvout(name+'.csv',values)
    with (OUT/'summary.json').open('x',encoding='utf8') as f:
        json.dump(totals,f,ensure_ascii=False,indent=2)
