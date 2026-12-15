"""Full integrated API regression, reading the sealed 2.4 evidence without updating it."""
import csv,json,sys,hashlib,time,http.client,os
from pathlib import Path
root=Path(__file__).resolve().parents[3]
prior=root/'docs/optimization/universal-od-research/phase2-4'
out=root/'docs/development/platform-integration/evidence'
out.mkdir(parents=True,exist_ok=True)
port=int(os.getenv('WF_PLATFORM_PORT','5257'))
def call(op,data):
    c=http.client.HTTPConnection('127.0.0.1',port,timeout=200)
    try:
        c.request('POST','/api/routing/v24/'+op,json.dumps(data,ensure_ascii=False).encode(),{'Content-Type':'application/json'})
        res=c.getresponse()
        answer=json.loads(res.read())
        if res.status!=200:raise RuntimeError((op,res.status,answer.get('error')))
        return answer
    finally:c.close()
def digest(v):
    return hashlib.sha256(json.dumps(v,sort_keys=True,ensure_ascii=False,separators=(',',':')).encode()).hexdigest()
def replay():
    ref=list(csv.DictReader((prior/'od-regression-results.csv').open(encoding='utf-8-sig')))
    expected={(r['id'],r['mode'],r['scenario']):r for r in ref}
    checks={(r['id'],r['mode'],r['scenario'],int(r['rank'])):r for r in csv.DictReader((prior/'evidence/route-audits.csv').open(encoding='utf-8-sig'))}
    assert len(expected)==7128 and len(checks)==3204
    # A fresh run goes to a new file, never overwriting the delivered evidence.
    report=out/('route-replay-'+str(time.time_ns())+'.csv' if '--fresh' in sys.argv else 'route-replay.csv')
    model=json.loads((prior/'evidence/run.json').read_bytes())['model']
    print(report.name,flush=True)
    seen=set()
    if report.exists():
        rows=list(csv.DictReader(report.open(encoding='utf8')))
        for r in rows:
            assert r['requestHash']==expected[r['id'],r['mode'],'S1']['requestHash']
            seen.add((r['id'],r['mode']))
    t=time.time()
    with report.open('a',encoding='utf8',newline='') as file:
        log=csv.writer(file)
        if not seen:log.writerow(['id','mode','requestHash','S0','S1','S2','verified','edges','policyViolations','model'])
        for case,mode in dict.fromkeys((r['id'],r['mode']) for r in ref):
            if (case,mode) in seen:continue
            q=call('case',dict(id=case,mode=mode))
            result=call('plan',q)
            assert result['request']==q and result['mode']==mode
            total=edges=0;states=[]
            for s in ['S0','S1','S2']:
                row=expected[case,mode,s]
                assert result['requestSha256']==row['requestHash'],(case,mode,'request')
                rep=result['scenarios'].get(s,{})
                status=rep.get('status',result['status'])
                if not all('sid' in q[e] for e in ('origin','destination')):status='endpoint_reconfirmation'
                assert status==row['status'],(case,mode,s,status,row['status'])
                states.append(status)
                opts=rep.get('routes',[])
                assert len(opts)==int(row['returned'])
                for i,r in enumerate(opts,1):
                    match=checks[case,mode,s,i]
                    assert r['hash']==match['hash']==digest(r['edges'])
                    assert r['audit']['edges']==len(r['edges'])==int(match['edges'])
                    assert s=='S0' or not r['policyConflicts']
                    if i==1:
                        assert r['hash']==row['routeHash']
                        assert rep['quality']['provedInScope']==bool(int(row['proved']))
                        for k,f in [('meters','meters'),('kg','kgCO2'),('drive','driveS'),('wait','waitS')]:assert abs(float(row[f])-r[k])<1e-7
                    edges+=len(r['edges']);total+=1
            log.writerow([case,mode,result['requestSha256'],*states,total,edges,0,result['modelSha256']]);file.flush()
            seen.add((case,mode))
            if len(seen)%200==0:print(len(seen),round(time.time()-t,1),flush=True)
    rows=list(csv.DictReader(report.open(encoding='utf8')))
    assert len(rows)==len(seen)==2376
    for r in rows:
        assert r['model']==model and int(r['policyViolations'])==0
        matches=[expected[r['id'],r['mode'],s] for s in ('S0','S1','S2')]
        assert all(r[m['scenario']]==m['status'] and r['requestHash']==m['requestHash'] for m in matches)
        assert int(r['verified'])==sum(int(m['returned']) for m in matches)
        assert int(r['edges'])==sum(int(checks[r['id'],r['mode'],m['scenario'],i]['edges'])
                                    for m in matches for i in range(1,int(m['returned'])+1))
    assert sum(int(x['verified']) for x in rows)==3204 and sum(int(x['edges']) for x in rows)==814791
    print('7128 scenarios matched')
if __name__=='__main__':replay()
