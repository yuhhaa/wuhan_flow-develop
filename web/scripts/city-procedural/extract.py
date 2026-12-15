"""Index the local OSM snapshot in WGS84. Run from the repository root."""
from pathlib import Path
import csv, json, pickle, sys
from collections import defaultdict
ROOT=Path(__file__).resolve().parents[3]
sys.path.insert(0,str(ROOT/'tmp/citywide-lod1-audit/pylib'))
import osmium
import shapely as sh
from shapely.geometry import shape
OUT=ROOT/'tmp/city-procedural-assets'
OUT.mkdir(exist_ok=True)
PBF=ROOT/'tmp/citywide-lod1-audit/ranges/hubei-261201.osm.pbf'
districts={k:shape(v) for k,v in json.loads((ROOT/'tmp/terrain-water-audit/districts.json').read_bytes()).items()}
city=sh.union_all(list(districts.values()))
sh.prepare(city)
ledger={r['source_uid']:r for r in csv.DictReader((ROOT/'docs/3d-city-sandbox/lod1-2a/id-check.csv').open(encoding='utf-8-sig'))}
factory=osmium.geom.WKBFactory()
out=defaultdict(list)
urban={'residential','commercial','retail','industrial'}
stop={'farmland','farmyard','forest','meadow','grass','village_green','allotments','cemetery','orchard','railway','reservoir','basin','military','construction','quarry','plant_nursery','recreation_ground','brownfield','greenfield','garages','port'}
width={'motorway':25,'trunk':19,'primary':15,'secondary':12,'tertiary':10,'residential':7,'service':5,'footway':3,'path':3,'steps':3,'cycleway':4,'track':4}
for a in osmium.FileProcessor(PBF).with_areas(osmium.filter.KeyFilter('building','building:part','landuse','leisure','natural','amenity','aeroway','man_made','water','landcover')).with_filter(osmium.filter.EntityFilter(osmium.osm.AREA)):
    t=dict(a.tags)
    uid=('way/' if a.from_way() else 'relation/')+str(a.orig_id())
    if not (set(t)&{'building','building:part','landuse','leisure','natural','amenity','aeroway','water','landcover'}):continue
    try:g=sh.from_wkb(factory.create_multipolygon(a))
    except RuntimeError:continue
    if g.is_empty or not city.intersects(g):continue
    if not g.is_valid:g=sh.make_valid(g)
    if g.geom_type not in ('MultiPolygon','Polygon'): 
        out['barrier'].append(g.envelope);continue
    if 'building' in t or 'building:part' in t:
        out['barrier'].append(sh.union_all([sh.Polygon(p.exterior) for p in sh.get_parts(g)]))
        r=ledger.get(uid)
        if r and r['canonical_uid']==uid and r['canonical_assignment'] in ('2B','2C'):
            out['real'].append((uid,r['district'],t,g))
    elif t.get('landuse') in urban:
        out['land'].append((uid,t['landuse'],g))
    elif t.get('landuse') in stop or any(k in t for k in ('natural','leisure','amenity','aeroway','water','landcover')):
        out['barrier'].append(g)
print('areas', {k:len(v) for k,v in out.items()},flush=True)
for w in osmium.FileProcessor(PBF).with_locations().with_filter(osmium.filter.EntityFilter(osmium.osm.WAY)).with_filter(osmium.filter.KeyFilter('highway','railway','waterway')):
    t=w.tags
    try:g=sh.from_wkb(factory.create_linestring(w))
    except RuntimeError:continue
    if not city.intersects(g):continue
    k=t.get('highway') or ('rail' if 'railway' in t else 'channel')
    radius=width.get(k,8)
    if t.get('width'):
        try:radius=max(radius,min(float(t['width'])/2+2,90))
        except ValueError:pass
    out['lines'].append((k,radius,g))
with (OUT/'extract.pkl').open('wb') as f:pickle.dump(dict(out),f,protocol=5)
print({k:len(v) for k,v in out.items()})
