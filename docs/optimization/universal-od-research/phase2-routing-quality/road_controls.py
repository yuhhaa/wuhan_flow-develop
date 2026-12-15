"""Independent controls selected by archived OSM attributes and district, outside the 1,188 input denominator."""
from dataclasses import replace
from collections import defaultdict
from study import LL,network,Dataset,Arc
from preview import sample_request
from service import Worker
from validate import write_csv

def segment_request(row,q,direction=1):
    a=LL.transform(row['ax'],row['ay'])
    b=LL.transform(row['bx'],row['by'])
    def point(f):
        return dict(point=[x+(y-x)*f for x,y in zip(a,b)],sid=row['id'],direction=direction)
    return dict(q,origin=point(.25 if direction==1 else .75),destination=point(.75 if direction==1 else .25))

def main():
    w=Worker();q=sample_request();rows=[]
    def check(name,where,expected,params=(),direction=None):
        query="select s.*,w.reason,w.bridge,w.tunnel,w.layer,w.highway from seg s join way w on w.id=s.way where "+where+" order by s.id"
        record=next(r for r in w.db.execute(query,params) if r['id'] not in w.held and r['mask'])
        sign=direction or (1 if record['mask']&1 else -1)
        result=w.run(segment_request(record,q,sign))
        assert result['status']==expected,(name,result)
        verified=0
        if expected=='evaluated':
            length=((record['bx']-record['ax'])**2+(record['by']-record['ay'])**2)**.5/2
            for scenario,report in result['scenarios'].items():
                first=report['routes'][0]
                assert report['status']=='verified_feasible' and report['quality']['provedInScope']
                assert len(first['edges'])==1 and abs(first['meters']-length)<1e-6
                verified+=len(report['routes'])
        else:assert not result['scenarios']
        rows.append(dict(control=name,district=record['district'],way=record['way'],sid=record['id'],direction=sign,highway=record['highway'],layer=record['layer'],bridge=record['bridge'],tunnel=record['tunnel'],expected=expected,actual=result['status'],verifiedWitnesses=verified))
    districts=[r[0] for r in w.db.execute("select distinct district from seg where status='allowed' order by district")]
    for district in districts:check('district-same-segment',"status='allowed' and district=?",'evaluated',(district,))
    for feature,predicate in [('bridge',"bridge='yes'"),('viaduct',"bridge='viaduct'"),('tunnel',"tunnel='yes'"),('ramp',"highway like '%_link'"),('forward-oneway','s.mask=1')]:
        check(feature,"status='allowed' and "+predicate,'evaluated')
    check('reverse-of-oneway',"status='allowed' and s.mask=1",'direction_not_admitted',direction=-1)
    for label,predicate,status in [('unknown',"status='unknown'",'permission_unknown'),('denied',"status='denied'",'explicitly_prohibited'),('turn-hold',"reason='unsupported_turn_relation'",'unsupported_data'),('conditional',"reason='vehicle_direction_time_or_dimension_clause'",'unsupported_data'),('nonmotor',"status='excluded'",'outside_motor_profile')]:
        check(label,predicate,status)
    # No road records; one side alone cannot issue a certificate.
    rr=w.run(dict(q,origin={'point':[113.01,29.01]}));assert rr['status']=='no_record_within_1km'
    # Independent transition truth table: coincident coordinates do not connect node IDs.
    a=Arc(1,1,101,0,10,11,(0,0),(1,1),0,1,100,'primary')
    b=Arc(2,1,102,0,11,12,(1,1),(2,2),0,1,100,'secondary')
    c=replace(b,sid=3,way=103,v=13)
    elevated=replace(b,sid=4,u=1000)
    backwards=replace(a,sign=-1,u=11,v=10)
    g=Dataset.__new__(Dataset)
    g.arcs={e.sid*e.sign:e for e in [a,b,c,elevated,backwards]}
    g.turns=defaultdict(list)
    assert g.can_turn(a,b) and not g.can_turn(a,elevated) and not g.can_turn(a,backwards)
    for rule,expected in [('no_left_turn',(False,True)),('only_right_turn',(True,False))]:
        g.turns[a.way,a.v]=[(rule,b.way)]
        assert (g.can_turn(a,b),g.can_turn(a,c))==expected
    write_csv('road-controls.csv',rows)
    print(len(rows),'road controls;',sum(r['verifiedWitnesses'] for r in rows),'verified routes')
if __name__=='__main__':main()
