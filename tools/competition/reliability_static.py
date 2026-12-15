"""Independent shortest-distance check of the published synthetic examples."""
import collections
import heapq
import json
import math
from pathlib import Path

root = Path(__file__).resolve().parents[2]
geo = root / 'web/public/geo'
net = json.loads((geo / 'citywide-network.json').read_text(encoding='utf8'))
display = {r['properties']['edge_id']:r['geometry']['coordinates'] for r in
           json.loads((geo/'citywide-roads.geojson').read_text(encoding='utf8'))['features']}
turns = collections.defaultdict(list)
blocked = set()
for r in net['restrictions']:
    mode = r['tags'].get('restriction:hgv', r['tags'].get('restriction',''))
    ways = {m['role']:'osm-'+m['ref'] for m in r['members'] if m['type']=='way'}
    vias = [m for m in r['members'] if m['role']=='via']
    if {'from','to'} <= ways.keys() and len(vias)==1 and vias[0]['type']=='node' and mode.startswith(('no_','only_')) and not any('conditional' in k for k in r['tags']):
        turns[ways['from'],vias[0]['ref']].append((mode.startswith('only_'),ways['to']))
    else:
        blocked.update('osm-'+m['ref'] for m in r['members'] if m['type']=='way')

adj = collections.defaultdict(list)
for w in net['ways']:
    t=w['tags']
    if w['id'] in blocked or any('conditional' in k for k in t) or any(t.get(k) in ('no','private','destination','delivery') for k in ('access','vehicle','motor_vehicle','motorcar','hgv')):
        continue
    if display.get(w['id'])!=w['coordinates'] or len(w['nodes'])!=len(w['coordinates']):
        continue
    direction=t.get('oneway','yes' if t.get('junction')=='roundabout' or t['highway']=='motorway' else 'no')
    for i,(a,b) in enumerate(zip(w['nodes'],w['nodes'][1:])):
        x,y,u,v=map(math.radians,[*w['coordinates'][i],*w['coordinates'][i+1]])
        h=math.sin((v-y)/2)**2+math.cos(y)*math.cos(v)*math.sin((u-x)/2)**2
        km=12742.0176*math.atan2(math.sqrt(h),math.sqrt(1-h))
        if km<0.00001:
            continue
        if direction in ('yes','true','1','no','false','0'):
            adj[a].append((b,w['id'],km))
        if direction in ('-1','no','false','0'):
            adj[b].append((a,w['id'],km))

def shortest(start,finish):
    queue=[(0,start,'','')]
    closed=set()
    while queue:
        cost,node,prev,way=heapq.heappop(queue)
        if node==finish:
            return cost
        state=(node,prev,way)
        if state in closed:
            continue
        closed.add(state)
        for nxt,road,km in adj[node]:
            if nxt!=prev and all((road==target)==only for only,target in turns.get((way,node),())):
                heapq.heappush(queue,(cost+km,nxt,node,road))
    return None

result={n:shortest('4739304773',d) for n,d in [('defaultKm','1230843748'),('reportedKm','4513931652')]}
result['directedArcs']=sum(map(len,adj.values()))
result['defaultOutgoing']=len(adj['4739304773'])
result['destinationOutgoing']=len(adj['4513931652'])
result['reportedOriginIncoming']=sum(n=='4739304773' for arcs in adj.values() for n,_,_ in arcs)
result['reportedDestinationIncoming']=sum(n=='4513931652' for arcs in adj.values() for n,_,_ in arcs)
ref=json.loads((root/'docs/algorithm-correction/evidence/experiment.json').read_text(encoding='utf8'))
expected=next(r['baseline'][0]['km'] for r in ref['records'] if r['input']['pair']==0 and r['input']['objective']=='distance')
assert math.isclose(result['defaultKm'],expected,abs_tol=1e-6)
assert result['reportedKm'] is None
print(json.dumps(result,indent=2))
