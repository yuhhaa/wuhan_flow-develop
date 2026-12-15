"""Independent WGS84 intersections on exported full footprints; split pieces are checked before MVT clipping."""
import json,gzip,csv,pickle,sys
from collections import Counter
from pathlib import Path
ROOT=Path(__file__).resolve().parents[3];sys.path.insert(0,str(ROOT/'tmp/citywide-lod1-audit/pylib'))
import shapely as sh
from shapely.geometry import shape
from pyproj import Transformer
A=ROOT/'tmp/city-procedural-assets';DOC=ROOT/'docs/3d-city-sandbox/city-procedural'
def read(name):return [json.loads(l) for l in (A/(name+'.ndjson')).open(encoding='utf8')]
sim=read('sim');shapes=[shape(f['geometry']) for f in sim];uids=[f['properties']['uid'] for f in sim]
raw=pickle.loads((A/'extract.pkl').read_bytes())
def hits(geoms):
    return len(set(sh.STRtree(geoms).query(shapes,predicate='intersects')[0]))
a,b=sh.STRtree(shapes).query(shapes,predicate='intersects')
wet=json.load(gzip.open(ROOT/'tmp/terrain-water-audit/osm.geojson.gz'))['features']
land=read('land');ltree=sh.STRtree([shape(f['geometry']) for f in land])
covered=set(ltree.query(shapes,predicate='within')[0])
barriers=raw['barrier'];lines=[item[2] for item in raw['lines']]
canon={r['canonical_uid'] for r in csv.DictReader((ROOT/'docs/3d-city-sandbox/lod1-2a/id-check.csv').open(encoding='utf-8-sig')) if r['canonical_assignment'] in ('2B','2C')}
added={f['properties']['uid'] for f in read('real')}
report=dict(generated=len(sim),duplicate_ids=len(sim)-len(set(uids)),duplicate_or_touching_pairs=int(((a<b)).sum()),outside_urban_land=len(sim)-len(covered),
    existing_features_or_exclusion_intersections=hits(barriers),road_rail_channel_centerline_hits=hits(lines),
    audited_water_green_hits=hits([shape(f['geometry']) for f in wet]),new_real=len(added),missing_canonical=sorted(canon-added),unexpected_real=sorted(added-canon),
    template_counts=dict(Counter(f['properties']['k'] for f in sim)))
(DOC/'geometry-check.json').write_text(json.dumps(report,indent=2),encoding='utf8');print(report)
