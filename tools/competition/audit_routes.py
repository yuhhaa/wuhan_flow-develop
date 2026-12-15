"""Independent feasibility certificates for published synthetic tasks. Run from the repo root."""
import hashlib
import json
import math
from collections import Counter, defaultdict
from functools import lru_cache
import sys
from pathlib import Path

from audit_geometry import intervals

ROOT = Path(__file__).resolve().parents[2]
EVIDENCE = ROOT / ('docs/algorithm-correction/evidence' if '--correction' in sys.argv else 'docs/algorithm-audit/evidence')


def read(path):
    return json.loads(path.read_text(encoding='utf-8'))


def make_arc_reader(network):
    polygon = next(f['geometry'] for f in read(ROOT / 'web/public/geo/regions.geojson')['features']
                   if f['properties']['code'] == 'LT-01')
    ways = {w['id']: w for w in network['ways']}
    turns = defaultdict(list)
    excluded = set()
    for relation in network['restrictions']:
        members = relation['members']
        tags = relation['tags']
        mode = tags.get('restriction:hgv', tags.get('restriction', ''))
        via = [m for m in members if m['role'] == 'via']
        endpoints = {m['role']: 'osm-' + m['ref'] for m in members if m['type'] == 'way'}
        if not {'from','to'}.issubset(endpoints) or len(via) != 1 or via[0]['type'] != 'node' or any('conditional' in k for k in tags) or not mode.startswith(('only_', 'no_')):
            excluded.update('osm-' + m['ref'] for m in members if m['type'] == 'way')
            continue
        turns[endpoints['from'], via[0]['ref']].append((mode.startswith('only_'), endpoints['to']))

    @lru_cache(None)
    def arc(edge):
        key, index, direction = edge.split(':')
        w, i = ways[key], int(index)
        tags = w['tags']
        assert key not in excluded and not any('conditional' in k for k in tags)
        assert all(tags.get(k) not in {'no','private','destination','delivery'} for k in ('access','hgv','vehicle','motor_vehicle','motorcar'))
        default = 'yes' if tags.get('junction') == 'roundabout' or tags['highway'] == 'motorway' else 'no'
        one = tags.get('oneway', default)
        assert direction in ('r','f')
        assert one in ({'-1','no','false','0'} if direction == 'r' else {'yes','1','true','no','false','0'})
        j, k = (i+1, i) if direction == 'r' else (i, i+1)
        a, b = w['coordinates'][j], w['coordinates'][k]
        x,y,u,v = map(math.radians, [*a,*b])
        h = math.sin((v-y)/2)**2 + math.cos(y)*math.cos(v)*math.sin((u-x)/2)**2
        km = 12742.0176 * math.atan2(math.sqrt(h), math.sqrt(1-h))
        road = tags['highway'].split('_')[0]
        speed = {'motorway':45, 'trunk':45,'primary':35,'secondary':30,'tertiary':25,'service':12}.get(road,18)
        return key, w['nodes'][j], w['nodes'][k], km, speed, intervals(a,b,polygon)

    return arc, turns


def run():
    network = read(ROOT / 'web/public/geo/citywide-network.json')
    arc, turns = make_arc_reader(network)
    experiment = read(EVIDENCE / 'experiment.json')
    assert experiment['network'] == network['version']
    paths = read(EVIDENCE / 'routes.json')
    for fingerprint, edges in paths.items():
        assert hashlib.sha256(json.dumps(edges,separators=(',',':')).encode()).hexdigest() == fingerprint
    counts = Counter()
    max_errors = Counter()
    for row in experiment['records']:
        q, od = row['input'], row['od']
        assert q['applicability']=='all' and q['startHour']==7 and q['endHour']==19 and not q.get('customPolicy')
        for version in ('baseline','event'):
            for i, result in enumerate(row[version]):
                if result is None:
                    counts[f'{version}/S{i}/no_certificate'] += 1
                    continue
                time = result['depart']
                wait = time - q['departure']
                assert 0 <= wait <= (q['window']*60 if i==2 else 0)
                usage, distance, prior = wait*q['idleRate']/3600, 0, None
                for edge in paths[result['edgeHash']]:
                    way,start,end,km,speed,spans = arc(edge)
                    if prior is None:
                        assert start == od['origin']
                    else:
                        old, old_start, old_end = prior
                        assert old_end==start and old_start!=end
                        assert all((way==target)==only for only,target in turns[old,start])
                    dt = 3600*km/speed
                    if i and q['energy']=='fuel':
                        # Reference policy for this experiment is a single local-day occupancy window.
                        for lo,hi in spans:
                            assert min(time+hi*dt,68400) <= max(time+lo*dt,25200)+1e-7, (row['task'],edge)
                    time += dt
                    usage += km*q['baseRate']*(1+q['speedPenalty']*(speed-35)**2)/100
                    distance += km
                    prior = way,start,end
                assert prior and prior[2]==od['destination'] and time<=q['departure']+60*q['deadline']+1e-7
                assert distance<=row[version][0]['km']*(1+q['maxDetour']/100)+1e-7
                for key, value in [('arrive',time),('seconds',time-q['departure']),('usage',usage),('kg',usage*q['carbonFactor']),('km',distance)]:
                    error = abs(value-result[key])
                    assert error < 1e-6,(row['task'],key,error)
                    max_errors[key]=max(max_errors[key],error)
                counts[f'{version}/S{i}/verified'] += 1
    output = {'network':network['version'],'tasks':len(experiment['records']),'uniqueRoutes':len(paths),
              'uniqueArcsChecked':arc.cache_info().currsize,'counts':counts,'maxAbsoluteDifferences':max_errors,
              'scope':'Feasibility of returned paths in recorded network and assumed LT-01 polygon. No global infeasibility or optimality certificate.'}
    (EVIDENCE/'certificates.json').write_text(json.dumps(output,indent=2),encoding='utf8')
    print(json.dumps(output,ensure_ascii=False))


if __name__=='__main__':
    run()
