"""Reserve former source geometries which the snapshot match left unresolved."""
import csv
from pathlib import Path
import osmium
import shapely as sh
def reserved(root):
    rows=csv.DictReader((root/'docs/3d-city-sandbox/lod1-release/versions.csv').open(encoding='utf-8-sig'))
    wanted={r['osm_id']:int(r['archive_version']) for r in rows if r['decision']=='archive_only'}
    found={};factory=osmium.geom.WKBFactory()
    for file in sorted((root/'tools/geo-source').rglob('*.osm')):
        for a in osmium.FileProcessor(file).with_areas(osmium.filter.KeyFilter('building')).with_filter(osmium.filter.EntityFilter(osmium.osm.AREA)):
            key=('way/' if a.from_way() else 'relation/')+str(a.orig_id())
            if key in wanted and a.version==wanted[key] and key not in found:
                g=sh.from_wkb(factory.create_multipolygon(a))
                found[key]=sh.union_all([sh.Polygon(p.exterior) for p in sh.get_parts(g)])
        if found.keys()==wanted.keys():break
    if set(wanted)!=set(found):raise ValueError(sorted(set(wanted)-set(found)))
    return found
if __name__=='__main__':
    import json
    root=Path(__file__).resolve().parents[3]
    from shapely.geometry import shape
    found=reserved(root)
    sims=[json.loads(l) for l in (root/'tmp/city-procedural-assets/sim.ndjson').open(encoding='utf8')]
    hits=sh.STRtree(list(found.values())).query([shape(f['geometry']) for f in sims],predicate='intersects')[0]
    result=dict(reserved=len(found),intersections=[sims[i]['properties']['uid'] for i in hits])
    (root/'docs/3d-city-sandbox/city-procedural/archive-check.json').write_text(json.dumps(result),encoding='utf8')
    print(result)
