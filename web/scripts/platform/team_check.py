"""Read-only by default. Only explicit options hydrate immutable, ignored OSM inputs."""
from pathlib import Path
import argparse
import gzip
import hashlib
import importlib.util
import json
import os
import shutil
import subprocess
import sys
import tempfile
import urllib.request

ROOT = Path(__file__).resolve().parents[3]
BASE = ROOT / 'docs/optimization/universal-od-research'
ROAD = BASE / 'phase2-3/road-network-v2'
ADAPTER = BASE / 'phase2-3/od-comparison/adapter'
META = json.loads((ROAD/'input-manifest.json').read_bytes())
DB = ROAD / 'candidate' / (META['version']+'.sqlite')
WATERS = ADAPTER / 'waters.json.gz'
SOURCE = ROOT / META['pbf']
BOUNDARY = ROOT / META['districts']
DB_HASH = 'c27585a9dcaa72b08792a92c1a16d54e970dd3b4c454e441361b6cafe53bed76'
WATER_HASH = '6bee95f50f86f505f933e510cfdb684292e1bd8ecab70b1cace59e5b0988db63'

def sha(path):
    with path.open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()

def check(path, expected):
    if not path.is_file() or sha(path)!=expected:
        raise SystemExit('Missing or mismatched input: '+str(path.relative_to(ROOT)))

def publish(tmp, path, expected):
    check(tmp, expected)
    path.parent.mkdir(exist_ok=True,parents=True)
    os.link(tmp,path)  # Fails if another process has already published this file.
    tmp.unlink()

def download():
    if SOURCE.exists():
        return check(SOURCE, META['pbf_sha256'])
    url = 'https://download.geofabrik.de/asia/china/hubei/hubei-261211.osm.pbf'
    if META['source']!=url:
        raise SystemExit('Unexpected download URL')
    (ROOT/'tmp').mkdir(exist_ok=True)
    with urllib.request.urlopen(url,timeout=100) as r, tempfile.NamedTemporaryFile(dir=ROOT/'tmp',delete=False) as f:
        shutil.copyfileobj(r,f)
    publish(Path(f.name), SOURCE, META['pbf_sha256'])

def download_dem():
    dest=ROOT/'tmp/terrain-water-audit/dem'
    dest.mkdir(exist_ok=True,parents=True)
    for item in json.loads((ROOT/'docs/3d-city-sandbox/terrain-water-audit/dem-files.json').read_bytes()):
        url=item['url']
        if not url.startswith('https://copernicus-dem-90m.s3.amazonaws.com/') or not url.endswith('.tif'):
            raise SystemExit('Unexpected DEM host or format')
        target=dest/url.split('/')[-1]
        if target.exists():
            check(target,item['sha256'])
            continue
        with urllib.request.urlopen(url,timeout=100) as r, tempfile.NamedTemporaryFile(dir=dest,delete=False) as f:
            shutil.copyfileobj(r,f)
        publish(Path(f.name),target,item['sha256'])

def rebuild():
    check(SOURCE,META['pbf_sha256'])
    check(BOUNDARY,META['district_sha256'])
    if not DB.exists():
        DB.parent.mkdir(exist_ok=True,parents=True)
        candidate = DB.with_name('local-'+str(os.getpid())+'.partial')
        subprocess.run([sys.executable,'-B',str(ROAD/'build_candidate.py'),'--pbf',str(SOURCE),
            '--pbf-sha256',META['pbf_sha256'],'--districts',str(BOUNDARY),
            '--district-sha256',META['district_sha256'],'--output',str(candidate),
            '--version',META['version']],check=True)
        publish(candidate,DB,DB_HASH)
    check(DB,DB_HASH)
    if WATERS.exists():
        return check(WATERS,WATER_HASH)
    # Reproduce only the water output of the frozen 2.3 spatial preparation.
    import osmium
    import shapely
    from shapely.geometry import mapping, shape
    city = shapely.union_all([shape(g) for g in json.loads(BOUNDARY.read_bytes()).values()])
    factory = osmium.geom.WKBFactory()
    waters = []
    class Areas(osmium.SimpleHandler):
        def area(self, a):
            t = dict(a.tags)
            if not (t.get('natural')=='water' or t.get('waterway')=='riverbank' or t.get('landuse') in ('reservoir','basin')):
                return
            try:
                g=shapely.from_wkb(factory.create_multipolygon(a))
            except RuntimeError:
                return
            if not g.is_valid:
                g=shapely.make_valid(g)
            if g.intersects(city):
                clipped=g.intersection(city)
                if clipped.area:
                    waters.append(mapping(clipped))
    Areas().apply_file(str(SOURCE),locations=True,idx='flex_mem')
    raw=json.dumps(waters,ensure_ascii=False,separators=(',',':'),allow_nan=False).encode()
    with tempfile.NamedTemporaryFile(dir=ADAPTER,delete=False,suffix='.partial') as f:
        f.write(gzip.compress(raw,compresslevel=1,mtime=0))
    publish(Path(f.name),WATERS,WATER_HASH)

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('--download',action='store_true')
    parser.add_argument('--build',action='store_true')
    parser.add_argument('--download-dem',action='store_true')
    parser.add_argument('--require-full',action='store_true')
    args=parser.parse_args()
    if not __debug__ or sys.version_info<(3,11):
        raise SystemExit('Use Python 3.11+ without -O')
    check(ROOT/META['old_db'],META['old_db_sha256'])
    check(ROOT/META['od'],META['od_sha256'])
    check(BOUNDARY,META['district_sha256'])
    sys.path.insert(0,str(ROOT/'tmp/citywide-lod1-audit/pylib'))
    if args.download:download()
    if args.download_dem:download_dem()
    if args.build:rebuild()
    for file in (DB,WATERS):
        if file.exists():check(file,DB_HASH if file==DB else WATER_HASH)
    targets=[ROOT/'web/node_modules/vite/package.json',DB,WATERS,
        BASE/'phase2-1-routing-simulation/shortest.dll', BASE/'phase2-2-routing-quality/phase22-search.dll']
    targets += [ROOT/'tmp'/name for name in ('terrain-d3-assets-v2/keys.json','terrain-d3-assets-v2/joined','terrain-d3-assets-v2/roads',
        'terrain-d3-assets-v2/surface','lod1-batch2-assets','city-procedural-assets/active-tiles.json',
        'nature-p1-r1','landform-assets','industrial-d1-assets','industrial-d2-assets')]
    missing=[p.relative_to(ROOT).as_posix() for p in targets if not p.exists()]
    missing.extend('python:'+name for name in ['numpy','scipy','shapely','pyproj','osmium'] if not importlib.util.find_spec(name))
    print('Frozen V1 database, districts and OD digests OK. Missing local dependencies:',len(missing))
    for name in missing: print(' -',name)
    if args.require_full and missing:raise SystemExit(1)

if __name__=='__main__':main()

