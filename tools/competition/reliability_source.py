"""Check published way membership against local OSM extracts, without network I/O."""
import collections
import json
import re
import xml.etree.ElementTree as ET
from pathlib import Path

root = Path(__file__).resolve().parents[2]
files = sorted((root/'tools/geo-source/policy').glob('*.osm'))
network = json.loads((root/'web/public/geo/citywide-network.json').read_text(encoding='utf8'))
published = {w['id'][4:] for w in network['ways']}
pattern = re.compile(r'(motorway|trunk|primary|secondary|tertiary|unclassified|residential|living_street|service)(_link)?$')
nodes, missing, counts = set(), {}, collections.Counter()
for source in files:
    for _, e in ET.iterparse(source,events=('end',)):
        if e.tag=='node':
            nodes.add(e.attrib['id'])
        elif e.tag=='way':
            highway=next((t.get('v','') for t in e.findall('tag') if t.get('k')=='highway'),'')
            if pattern.fullmatch(highway) and e.attrib['id'] not in published:
                missing[e.attrib['id']]=[n.attrib['ref'] for n in e.findall('nd')]
        if e.tag in ('node','way','relation'):
            e.clear()
complete=[k for k,refs in missing.items() if len(refs)>1 and all(n in nodes for n in refs)]
print(json.dumps({'localExtracts':len(files),'publishedWays':len(published),'unpublishedMatchingWayIds':len(missing),'recoverableFromLocalNodes':len(complete),'recoverableIds':complete[:30]},indent=2))
