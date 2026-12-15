"""Locate source-tag differences on the actual fixed-input routes that changed."""
from contracts import A,HERE,E,load,read,write
from access import network,source_nodes,node_holds
from turn_rules import inventory
import json

def main():
    old_holds=set(load(HERE/'node-holds.json'));current=node_holds();src=source_nodes()
    summary=load(HERE/'review22/comparison.json')
    amounts={r['id']:r['improvement'] for r in read(HERE/'review22/shortened.csv')}
    decoded=inventory(network.connect())[1];rows=[]
    for case in sorted(set(summary['newS1'])|set(amounts)):
        p=load(E/'witnesses'/(case+'-simulation.json.gz'))['scenarios']['S1']['routes'][0]
        gates={};cut=[];turns=[];ways=set()
        for i,e in enumerate(p['edges']):
            if e['way'] in decoded:ways.add(e['way'])
            if i and p['edges'][i-1]['sid']==e['sid'] and p['edges'][i-1]['direction']!=e['direction']:
                turns.append(dict(node=e['from'],tag=src.get(e['from'],{})))
            for node in (e['from'],e['to']):
                if node not in old_holds:continue
                if node not in current:gates[node]=src[node]['tags']
                else:cut.append(dict(sid=e['sid'],fraction=e['fraction'],excludedNode=node))
        link='evidence/witnesses/'+case+'-simulation.json.gz'
        rows.append(dict(id=case,savedM=amounts.get(case,''),Bmeters=p['meters'],witness=link,sha256=p['witnessSha256'],
                         documentedGates=json.dumps(gates,ensure_ascii=False),partialEdges=json.dumps(cut),decodedWays=json.dumps(sorted(ways)),turningPoints=json.dumps(turns),sources='|'.join(p['sources'])))
    write(E/'changed-road-evidence.csv',rows)
if __name__=='__main__':main()

