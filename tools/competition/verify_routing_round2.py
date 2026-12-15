"""Independent edge replay and comparison for the December synthetic cohort."""
from collections import Counter
from hashlib import sha256
from math import ceil, isclose
from statistics import median
import json
from audit_routes import ROOT, read, make_arc_reader

D = ROOT / 'docs/optimization/round2'


def main():
    raw = read(D/'runs.json')
    records, meta = raw['records'], raw['metadata']
    archive = ROOT/'docs/algorithm-correction/evidence/experiment.json'
    assert sha256(archive.read_bytes()).hexdigest() == meta['archiveSha256']
    frozen = read(archive)['records']
    assert len(records) == len(frozen) == len({r['task'] for r in records}) == 192
    for name, digest in meta['assets'].items():
        assert sha256((ROOT/'web/public/geo'/name).read_bytes()).hexdigest() == digest
    net = read(ROOT/'web/public/geo/citywide-network.json')
    assert net['sourceSha256'] == meta['sourceSha256'] and net['version'] == meta['network']
    arc, turns = make_arc_reader(net)
    routes = read(D/'routes.json')
    public_geometry = {f['properties']['edge_id']: f['geometry']['coordinates']
                       for f in read(ROOT/'web/public/geo/citywide-roads.geojson')['features']}
    coords = {w['id']:w['coordinates'] for w in net['ways']}
    for digest, path in routes.items():
        assert sha256(json.dumps(path,separators=(',',':')).encode()).hexdigest() == digest
        for edge in path:
            way = arc(edge)[0]
            assert coords[way] == public_geometry[way]
    certificates = Counter()

    def verify(run, q, od, group):
        assert q['date'] == '2026-10-18' and q['startHour'] == 7 and q['endHour'] == 19
        assert q['applicability'] == 'all' and not q.get('customPolicy')
        for i, outcome in enumerate(run['outcomes']):
            p = outcome['plan']
            assert bool(p) == (outcome['status'] == 'feasible')
            if not p:
                continue
            wait = p['depart'] - q['departure']
            assert 0 <= wait <= (q['window'] * 60 if i == 2 else 0) and wait == p['wait']
            t, km, usage = p['depart'], 0, wait * q['idleRate'] / 3600
            previous = None
            for edge in routes[p['route']]:
                way, a, b, length, speed, spans = arc(edge)
                if previous:
                    last, start, end = previous
                    assert end == a and start != b
                    assert all((way == target) == only for only,target in turns[last,a])
                else:
                    assert a == od['origin']
                dt = length * 3600 / speed
                if i and q['energy'] == 'fuel':
                    for lo,hi in spans:
                        assert min(t+hi*dt,68400+q.get('releaseMarginS',0)) <= max(t+lo*dt,25200)+1e-7, edge
                km += length
                usage += length*q['baseRate']/100*(1+q['speedPenalty']*(speed-35)**2)
                t += dt
                previous = way,a,b
            assert previous and previous[2] == od['destination']
            assert t <= q['departure']+q['deadline']*60+1e-7
            assert km <= run['outcomes'][0]['plan']['km']*(1+q['maxDetour']/100)+1e-7
            for key,val in [('km',km),('arrive',t),('drive',t-p['depart']),('kg',usage*q['carbonFactor']),('usage',usage)]:
                assert isclose(p[key],val,abs_tol=1e-6,rel_tol=0), (key,p[key],val)
            certificates[group] += 1

    changes, qualities, task_quality, stats = [], [Counter() for _ in range(3)], Counter(), {}
    for row, original in zip(records, frozen):
        assert all(row[k] == original[k] for k in ['task','input','od'])
        q = row['input']
        for v in ['v2','v3']:
            verify(row[v],q,row['od'],v)
        diffs, judgements = [], []
        for i, (u,v) in enumerate(zip(row['v2']['outcomes'],row['v3']['outcomes'])):
            a,b = u['plan'],v['plan']
            old = original['event'][i]
            assert bool(a) == bool(old)
            if a:
                assert a['route'] == old['edgeHash'] and a['depart'] == old['depart']
                for key in ['arrive','km','usage','kg']:
                    assert isclose(a[key], old[key], rel_tol=0, abs_tol=1e-6)
            diff = None
            if a and b:
                diff = {k:b[k]-a[k] for k in ['km','depart','arrive','drive','wait','usage','kg']}
                primary = diff['kg' if i == 2 else 'km']
                delta = primary if abs(primary)>1e-8 else diff['arrive']
                quality = 'better' if delta < -1e-8 else 'worse' if delta > 1e-8 else 'same'
            else:
                quality = 'gained' if b else 'lost' if a else 'bothUnsolved'
            diffs.append(dict(scenario=i,quality=quality,difference=diff))
            qualities[i][quality] += 1
            judgements.append(quality)
        gain, loss = bool(set(judgements)&{'gained','better'}), bool(set(judgements)&{'lost','worse'})
        task_quality['mixed' if gain and loss else 'better' if gain else 'worse' if loss else 'unchanged'] += 1
        changes.append(dict(task=row['task'],v3MinusV2=diffs))
    for v in ['v2','v3']:
        ms = sorted(row[v]['ms'] for row in records)
        stats[v] = dict(msP50=median(ms),msP95=ms[ceil(.95*len(ms))-1],totalMs=sum(ms),
                        statuses=[],terminations=[])
        for i in range(3):
            outcomes=[row[v]['outcomes'][i] for row in records]
            stats[v]['statuses'].append(Counter(o['status'] for o in outcomes))
            stats[v]['terminations'].append(Counter(o.get('search',{}).get('stopped','notRun') for o in outcomes))
    for r in read(D/'margins.json'):
        verify(r['result'],r['input'],r['od'],'margins')
    budget_reference, budget_changes = {}, []
    for r in read(D/'budgets.json'):
        for sample in [*r['samples'],r['profiled']]:
            verify(sample,r['input'],r['od'],'budgetTrials')
            solution = [(o['status'],o['plan']) for o in sample['outcomes']]
            if budget_reference.setdefault(r['task'],solution) != solution:
                budget_changes.append([r['task'],r['limits']['transitions']])
    summary=dict(verified=certificates,distinctRoutes=len(routes),distinctEdges=arc.cache_info().currsize,
                 perScenarioQuality=qualities,taskQuality=task_quality,performance=stats,
                 differingBudgetSolutions=budget_changes)
    reproduction = dict(metadata=meta, versions=['event-label-v2','event-label-v3'],
                        releaseMarginSeconds=0, tasks=[{k:r[k] for k in ['task','od','input']} for r in records])
    for filename,value in [('differences',changes),('summary',summary),('inputs',reproduction)]:
        (D/(filename+'.json')).write_text(json.dumps(value,indent=2),encoding='utf8')
    print(json.dumps(summary,indent=2))


if __name__ == '__main__':
    main()
