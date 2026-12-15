"""Infer bounded city blocks only where two independent signs of urbanisation coincide."""
import hashlib
import shapely as sh

def enclosed_blocks(raw,project,land):
    streets=[g for k,_,g in raw['lines'] if k in {'trunk','primary','secondary','tertiary','unclassified','residential','living_street','service'}]
    network=sh.node(sh.MultiLineString(project(streets).tolist()))
    faces=sh.get_parts(sh.polygonize(sh.get_parts(network)))
    # Existing urban neighbourhood, real buildings nearby and a closed road circuit.
    parcels=sh.STRtree([r[2] for r in land])
    exclusions=sh.STRtree(project([g for g in raw['barrier'] if g.area<.000012]))
    # Count positively identified building footprints in the surrounding neighbourhood.
    import json
    from pathlib import Path
    from shapely.geometry import shape
    base=Path(__file__).resolve().parents[3]/'tmp'
    footprints=[g for _,_,_,g in raw['real']]
    for path in [base/'lod1-first/features.json',base/'lod1-2a-input/features.json']:
        footprints.extend(shape(f['geometry']) for f in json.loads(path.read_bytes()))
    buildings=sh.STRtree(project(footprints))
    additions=[]
    for face in faces:
        if not 2800<face.area<200000 or face.area/face.envelope.area<.22:continue
        mid=face.representative_point()
        close=parcels.query(mid,predicate='dwithin',distance=320)
        if not len(close) or len(buildings.query(face,predicate='dwithin',distance=90))<4:continue
        if len(parcels.query(mid,predicate='intersects')):continue
        if len(exclusions.query(mid,predicate='intersects')):continue
        nearest=parcels.nearest(mid);kind=land[nearest][1]
        key=hashlib.sha256(sh.normalize(face).wkb).hexdigest()[:18]
        additions.append(('enclosed/'+key,kind,face))
    return additions
