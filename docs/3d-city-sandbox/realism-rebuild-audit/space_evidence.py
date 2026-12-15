"""Read transport ways and source-mapped facilities separately; counts are per window."""
import json
from collections import Counter
from pathlib import Path

import numpy as np
import osmium
import shapely as sh
from pyproj import Transformer
from shapely.geometry import LineString, Polygon, box, shape

out=Path(__file__).resolve().parent
root=out.parents[2]
def read(path): return json.loads((root/path).read_bytes())
sites={s['key']:box(*s['bounds']) for s in read('web/src/map/nature/landformSites.json')}
forward=Transformer.from_crs(4326,32650,always_xy=True).transform
def metric(geometry): return sh.transform(geometry,forward,interleaved=False)
fs=read('tmp/lod1-first/features.json')+read('tmp/lod1-2a-input/features.json')
roads=read('web/public/geo/citywide-network.json')['ways']
results={}
for site,window in sites.items():
    lines=[]; counts=Counter(); nodes=Counter()
    for road in roads:
        line=LineString(road['coordinates'])
        if not window.intersects(line): continue
        t=road['tags'];counts['ways']+=1
        for field in ['width','lanes','sidewalk','surface','layer','bridge']:
            if field in t: counts[field]+=1
        if t.get('bridge','no')!='no' or t.get('tunnel','no')!='no' or t.get('layer','0')!='0':continue
        lines.append(metric(line))
        nodes.update(set(n for n,xy in zip(road['nodes'],road['coordinates']) if sh.contains_xy(window,*xy)))
    idx=sh.STRtree(lines)
    shells=[metric(shape(f['geometry'])) for f in fs if window.intersects(shape(f['geometry']))]
    dist=[p.distance(lines[idx.nearest(p)]) for p in shells]
    results[site]=dict(published_ways=counts,shared_ground_nodes=sum(n>=2 for n in nodes.values()),nearest_ground_centerline_median_m=round(float(np.median(dist)),2),building_count=len(shells),footprint_share_pct=round(100*sh.union_all(shells).intersection(metric(window)).area/metric(window).area,2),snapshot_way_evidence=Counter())
source=root/'tmp/citywide-lod1-audit/ranges/hubei-261201.osm.pbf'
for w in osmium.FileProcessor(source).with_locations().with_filter(osmium.filter.EntityFilter(osmium.osm.WAY)).with_filter(osmium.filter.KeyFilter('highway','amenity','barrier','man_made','industrial','area:highway','parking')):
    t=w.tags; categories=[]
    if t.get('highway') in ('path','steps','footway'):categories.append('pedestrian_way')
    if t.get('footway')=='sidewalk':categories.append('sidewalk_way')
    if t.get('barrier')=='kerb':categories.append('kerb_way')
    if t.get('area:highway'):categories.append('area_highway_way')
    if t.get('amenity')=='parking':categories.append('parking_way')
    if t.get('amenity')=='loading_dock' or t.get('man_made')=='loading_dock' or t.get('industrial')=='loading_dock':categories.append('loading_dock_way')
    if t.get('highway')=='service':categories.append('service_way')
    if not categories:continue
    pts=[(p.lon,p.lat) for p in w.nodes if p.location.valid()]
    if len(pts)<2:continue
    g=Polygon(pts) if w.is_closed() and len(pts)>=4 and ('parking_way' in categories or 'area_highway_way' in categories) else LineString(pts)
    for k,window in sites.items():
        if window.intersects(g): results[k]['snapshot_way_evidence'].update(categories)
(out/'space-evidence.json').write_text(json.dumps(results,ensure_ascii=False,indent=2),encoding='utf8')
print(json.dumps(results,ensure_ascii=False))
