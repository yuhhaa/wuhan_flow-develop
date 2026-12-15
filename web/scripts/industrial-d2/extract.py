"""Read the verified PBF once and retain the local source features with intact polygon rings."""
import json
from pathlib import Path
import osmium
from shapely.geometry import box, mapping, LineString
from shapely import from_wkb

ROOT = Path(__file__).resolve().parents[3]
OUT = ROOT / 'tmp/industrial-d2-assets'
OUT.mkdir(exist_ok=True)
study = box(114.1745,30.4718,114.1895,30.4845)
keys = {'landuse','natural','water','waterway','leisure','surface','highway','amenity','man_made','landcover','barrier','railway','area:highway'}
source = ROOT / 'tmp/citywide-lod1-audit/ranges/hubei-261201.osm.pbf'
factory = osmium.geom.WKBFactory()
features = []
for feature in osmium.FileProcessor(str(source)).with_locations().with_areas():
    if not (feature.is_area() or feature.is_way()):
        continue
    tags = dict(feature.tags)
    if not keys.intersection(tags) or 'building' in tags or 'building:part' in tags:
        continue
    if feature.is_area():
        rings = list(feature.outer_rings())
        if not any(r[0].location.valid() and study.buffer(.09).contains(__import__('shapely').Point(r[0].lon,r[0].lat)) for r in rings if len(r)):
            continue
        geom = from_wkb(factory.create_multipolygon(feature))
        uid = ('way/' if feature.from_way() else 'relation/') + str(feature.orig_id())
    else:
        if not any(k in tags for k in ['highway','waterway','barrier','railway']):continue
        coords=[(p.lon,p.lat) for p in feature.nodes if p.location.valid()]
        if len(coords)<2 or not any(study.bounds[0]-.01<x<study.bounds[2]+.01 and study.bounds[1]-.01<y<study.bounds[3]+.01 for x,y in coords):continue
        geom=LineString(coords);uid='way/'+str(feature.id)
    if not geom.intersects(study):continue
    features.append(dict(type='Feature',properties=dict(uid=uid,version=feature.version,tags=tags),geometry=mapping(geom)))
(OUT/'source.geojson').write_text(json.dumps(dict(type='FeatureCollection',features=features),ensure_ascii=False),encoding='utf-8')
for f in features:
    print(f['properties']['uid'],f['geometry']['type'],f['properties']['tags'])
