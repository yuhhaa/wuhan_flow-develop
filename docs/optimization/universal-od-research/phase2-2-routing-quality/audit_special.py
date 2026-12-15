"""Independently reconstruct every time variant, explicit alternative and holdout from disk."""
from contracts import E, read, load, write
from study import Arc,network
from judge import verify,Rejected
from service import digest

def legs(route):
    return [Arc(e['sid'],e['direction'],e['way'],e['seq'],e['from'],e['to'],*e['coordinates'],*e['fraction'],e['meters'],e['highway']) for e in route['edges']]

def main():
    db=network.connect();rows=[];unproved=[]
    times=read(E/'time-results.csv')+read(E/'time-targeted.csv')
    files=[('time',E/'time-witnesses'/t['file']) for t in times]
    ids={r['id'] for r in read(E/'ABC-disconnected.csv') if r['C']=='verified_feasible'}
    files+= [('C',E/'C-witnesses'/(case+'.json.gz')) for case in sorted(ids)]
    files+= [('holdout',p) for p in sorted(E.glob('holdout-*.json'))]
    assert len(times)==336 and len(ids)==145
    for kind,path in files:
        data=load(path);q=data['request'];sc=data['scenarios'];picks=data['snaps']
        cap=sc['S0']['quality']['relaxedLower']*(1+q['maxDetour']/100)
        for s,rep in sc.items():
            quality=rep['quality']
            if rep['routes'] and not quality['provedInScope']:
                unproved.append(dict(group=kind,file=path.name,scenario=s,objective=quality['objective'],lower=quality['lower'],
                                     upper=quality['upper'],gap=quality['gap'],termination=quality['termination'],elapsedMs=quality['elapsedMs'],
                                     transitions=(quality.get('resourceSearch') or {}).get('transitions')))
            for i,r in enumerate(rep['routes']):
                v=verify(db,q,s,picks,legs(r),r['wait'],cap)
                assert digest(v['edges'])==digest(r['edges'])==r['witnessSha256']
                assert v['policyConflicts']==r['policyConflicts'] and (s=='S0' or not v['policyConflicts'])
                rows.append(dict(group=kind,file=path.name,scenario=s,candidate=i+1,edges=len(v['edges']),conflicts=len(v['policyConflicts']),sha256=r['witnessSha256']))
    d=load(E/'witnesses/OD0759-simulation.json.gz')
    r=d['scenarios']['S0']['routes'][0]
    try:verify(db,d['request'],'S2',d['snaps'],legs(r),1,float('inf'))
    except Rejected as e:assert str(e)=='等待点禁占用'
    else:raise AssertionError('occupied fixed origin incorrectly allowed waiting')
    write(E/'special-open-bounds.csv',unproved)
    write(E/'special-rechecks.csv',rows);print(len(files),'requests,',len(rows),'candidates')
if __name__=='__main__':main()

