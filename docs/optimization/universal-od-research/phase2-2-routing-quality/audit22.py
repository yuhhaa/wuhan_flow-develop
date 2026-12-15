"""Validate the published CSV contract and compare sealed A/B conditions."""
import argparse
import csv
import hashlib
from collections import Counter
from pathlib import Path
from contracts import A,E,CASES,read,write,dump

def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()
def index(rows):
    key=lambda r:(r['id'],r['mode'],r['scenario'])
    out={key(r):r for r in rows}
    assert len(rows)==len(out)==7128,'duplicate or missing records'
    assert set(out)=={(f'OD{i:04d}',m,s) for i in range(1,1189) for m in ('strict','simulation') for s in ('S0','S1','S2')},'missing scenario'
    return out

def compare(old,after,snaps,out):
    if out.exists() and any(out.iterdir()):raise ValueError('output directory must be empty')
    a=index(read(old));out.mkdir(parents=True,exist_ok=True)
    if after is None:
        base=read(CASES/'disconnected.csv');assert len(base)==209 and len({r['pair'] for r in base})==166
        dump(out/'baseline.json',dict(rows=len(a),csv=sha(old),snaps=sha(snaps),directedDisconnected=len(base)))
        return 0
    b=index(read(after));changes=[];flags=[];short=[];input_cols=list(next(iter(a.values())));input_cols=input_cols[:input_cols.index('status')]
    for k,x in a.items():
        y=b[k];id,mode,s=k; tag=dict(id=id,mode=mode,scenario=s)
        def flag(reason):flags.append(dict(**tag,level='BLOCK',reason=reason))
        if any(x[c]!=y[c] for c in input_cols):flag('input changed')
        if s!='S0' and int(y['violationCount'] or 0):flag('policy violation')
        if y['proved']=='True' and (not y['upper'] or abs(float(y['lower'])-float(y['upper']))>1e-7):flag('open proof')
        if x['meters'] and not y['meters']:flag('lost verified route')
        improvement=float(x['upper'])-float(y['upper']) if x['meters'] and y['meters'] else None
        if improvement is not None and improvement< -1e-7:flag('worse '+y['objective'])
        if x['status']!=y['status'] or x['proved']!=y['proved'] or improvement is not None and abs(improvement)>1e-7:
            change=dict(**tag,A=x['status'],B=y['status'],oldUpper=x['upper'],newUpper=y['upper'],objective=y['objective'],improvement=improvement,oldProved=x['proved'],newProved=y['proved'])
            changes.append(change)
            if s=='S1' and mode=='simulation' and improvement and improvement>1e-7:short.append(change)
    identical=sha(snaps)==sha(after.parent/'sealed-snaps.csv')
    if not identical:flags.append(dict(id='',mode='',scenario='',level='BLOCK',reason='snap identity changed'))
    write(out/'changes.csv',changes);write(out/'shortened.csv',sorted(short,key=lambda r:-r['improvement']))
    with (out/'flags.csv').open('w',encoding='utf-8-sig',newline='') as f:
        writer=csv.DictWriter(f,fieldnames=['id','mode','scenario','level','reason']);writer.writeheader();writer.writerows(flags)
    ab=read(E/'ABC-disconnected.csv')
    rev={r['reverseId'] for r in ab if r['reverseA']=='verified_feasible'}
    def sim(id,s='S1'):return b[id,'simulation',s]
    retained={id for id,m,s in a if m=='simulation' and s=='S1' and a[id,m,s]['meters']}
    dump(out/'comparison.json',dict(rows=len(b),oldCsvSha256=sha(old),newCsvSha256=sha(after),
         identicalSealedSnaps=identical,snapsSha256=sha(snaps),flags=len(flags),S1shortened=len(short),S1totalMetersSaved=sum(r['improvement'] for r in short),
         Bfixed=[r['id'] for r in ab if r['B']=='verified_feasible'],Conly=sum(r['C']=='verified_feasible' for r in ab),
         classifications=Counter(r['classification'] for r in ab),Cstatus=Counter(r['C'] for r in ab),
         oldS1retained=sum(bool(sim(i)['meters']) for i in retained),oldS2retained=sum(bool(sim(i,'S2')['meters']) for i in retained),
         reverseAvailable=len(rev),reverseRetained=sum(bool(sim(i)['meters']) for i in rev),
         newS1=[id for (id,m,s),v in b.items() if m=='simulation' and s=='S1' and v['meters'] and id not in retained],
         S1unproved=[id for (id,m,s),v in b.items() if m=='simulation' and s=='S1' and v['meters'] and v['proved']!='True']))
    print(len(changes),'changes,',len(short),'S1 shortened,',len(flags),'blocking flags')
    return 2 if flags else 0
if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('old',type=Path);p.add_argument('--after',type=Path);p.add_argument('--snaps',type=Path);p.add_argument('--out',required=True,type=Path);v=p.parse_args()
    raise SystemExit(compare(v.old,v.after,v.snaps or v.old.parent/'sealed-snaps.csv',v.out))

