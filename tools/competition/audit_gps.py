"""Aggregate-only audit of an explicitly synthetic run; exact data stay under its private directory."""
import sys, json, tempfile, subprocess
from collections import Counter
from pathlib import Path
import gps
from research import extract_pairs
from audit_geometry import intervals

def audit(run, review, correction=False):
    assert run.resolve().is_relative_to(gps.PRIVATE.resolve()) and review.parent == run
    load=lambda p:json.loads(p.read_text(encoding='utf-8'))
    r=load(run/'summary.json')
    if r['source']!='synthetic_20261119':raise ValueError('synthetic fixture required')
    prototype=gps.DEFAULT
    sys.path[:0]=[str(prototype/'src'),str(prototype.parent/'dependencies')]
    from common import read_table
    from semantics import extract,states
    cfg=load(prototype/'config.json')
    points=read_table(run/'canonical-uncompressed.parquet')
    decoded=read_table(next(run.glob('restored-*/observations.parquet')))
    decoded['speed_value']=decoded.speed_kmh.fillna(0)
    def pairs(data,c):
        ev=extract(data,c)[0]; result=set()
        for (v,f),t in data.groupby(['vehicle','fragment']):
            t=t.sort_values('t_us')
            obs=t.obs_id.tolist()
            low=ev[(ev.vehicle==v)&(ev.fragment==f)&(ev.kind=='low')].sort_values('first_id')
            found,_=extract_pairs(0,list(low.itertuples()),{k:i for i,k in enumerate(obs)},states(t,c))
            result.update((int(v),int(f),obs[x['start']],obs[x['end']]) for x in found)
        return result
    reference=pairs(points,cfg); recovered=pairs(decoded,cfg)
    thresholds={}
    for key in ['low_min_seconds','stay_r95_projected_m','stop_speed_kmh']:
        thresholds[key]={}
        for factor in [.8,1.2]:
            changed=pairs(points,{**cfg,key:cfg[key]*factor})
            thresholds[key][str(factor)]={'count':len(changed),'lost':len(reference-changed),'added':len(changed-reference)}
    tracks=load(review/'tracks.json')
    region=next(f['geometry'] for f in load(gps.ROOT/'web/public/geo/regions.geojson')['features'] if f['properties']['code']=='LT-01')
    def crossings(which):
        event=set()
        for j,t in enumerate(tracks['tracks']):
            seq=t[which]
            for i,(a,b) in enumerate(zip(seq,seq[1:])):
                for lo,hi in intervals(a,b,region):
                    if 0<lo<1:event.add((j,i,'entry'))
                    if 0<hi<1:event.add((j,i,'exit'))
        return event
    crossA,crossB=crossings('observed'),crossings('restored')
    def match(which):
        folder=Path(tempfile.mkdtemp(prefix='audit-'+which+'-',dir=run))
        data={**tracks,'tracks':[{**t,'observed':t[which],'restored':t[which]} for t in tracks['tracks']]}
        gps.dump(folder/'tracks.json',data)
        subprocess.run(['node',str(gps.ROOT/'web/scripts/private-gps-match.mjs'),str(folder),'--sparse'],check=True)
        road=load(folder/'roads.json'); sparse=load(folder/'sparse-candidates.json')['windows']
        ids={(j,x['from'],tuple(x['edges'])) for j,l in enumerate(road['matched']) for x in l}
        buckets=Counter((t['times'][x['from']]//300000000,tuple(x['edges'])) for t,l in zip(data['tracks'],road['matched']) for x in l)
        return ids,buckets,dict(Counter((str(w['stride']*10)+'s/'+w['status']) for w in sparse)),road['stats'],road['outcomes']
    ma,ba,sa,ra,oa=match('observed');mb,bb,sb,rb,ob=match('restored')
    output={k:r[k] for k in ['source','audit','canonical','methods','windows']}
    output.update(od={'before':len(reference),'after':len(recovered),'same':len(reference&recovered),'lost':len(reference-recovered),'added':len(recovered-reference)},thresholds=thresholds,
        observedAssociations=len(ma),restoredAssociations=len(mb),sameAssociations=len(ma&mb),road5minL1=sum(abs(ba[k]-bb[k]) for k in ba.keys()|bb.keys()),
        linearBoundaryCrossings={'observed':len(crossA),'restored':len(crossB),'both':len(crossA&crossB)},sparseObserved=sa,sparseRestored=sb,
        maxTimeErrorUs=int((points.t_us-decoded.t_us).abs().max()),moduleHashes=load(run/'provenance.json')['modules'],contract=cfg)
    if correction:
        from gps_fidelity import fidelity
        def stops(data):
            events=extract(data,cfg)[0]
            return {(int(e.vehicle),int(e.fragment),int(e.first_id),int(e.last_id),bool(e.space_pass))
                    for e in events.itertuples() if e.kind=='low'}
        keys=['vehicle','fragment','obs_id','t_us']
        assert points[keys].reset_index(drop=True).equals(decoded[keys].reset_index(drop=True))
        output['comparison']=fidelity(tracks['tracks'],region,stops(points),stops(decoded),reference,recovered,
                                      ma,mb,ra,rb,ob)
        output['comparison']['canonicalOdAccess']=oa
    folder='algorithm-correction' if correction else 'algorithm-audit'
    gps.dump(gps.ROOT/'docs'/folder/'evidence/gps.json',output)
if __name__=='__main__':
    audit(Path(sys.argv[1]).resolve(),Path(sys.argv[2]).resolve(), "--correction" in sys.argv[3:])
