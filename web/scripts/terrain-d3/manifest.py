"""Hash independent D3 outputs and check the frozen D2 tile and asset ledgers."""
from pathlib import Path
import csv,json,hashlib
root=Path(__file__).resolve().parents[3]
out=root/'docs/3d-city-sandbox/terrain-d3'
d2=out.parent/'city-procedural'
def sha(p):
    h=hashlib.sha256()
    with p.open('rb') as f:
        for block in iter(lambda:f.read(1048576),b''):h.update(block)
    return h.hexdigest()
def table(name,head,rows):
    with (out/name).open('w',encoding='utf-8-sig',newline='') as f:
        w=csv.writer(f);w.writerow(head);w.writerows(rows)
bad=[];frozen=0
for row in csv.DictReader((d2/'tile-sha256.csv').open(encoding='utf-8-sig')):
    p=root/'tmp/city-procedural-assets'/row['file']
    frozen+=1
    if not p.exists() or sha(p)!=row['sha256']:bad.append(row['file'])
assets=0
for row in csv.DictReader((d2/'changes.csv').open(encoding='utf-8-sig')):
    if not row['path'].startswith(('tmp/city-procedural-assets/','tmp/city-procedural-build/')):continue
    assets+=1;p=root/row['path']
    if not p.exists() or sha(p)!=row['sha256']:bad.append(row['path'])
(out/'frozen-check.json').write_text(json.dumps({'frozen_city_tiles':frozen,'frozen_build_and_assets':assets,'mismatches':bad},indent=2),encoding='utf8')
before=root/'tmp/terrain-d3-before'
rows=[]
for p in sorted(before.rglob('*')):
    if not p.is_file():continue
    f=root/p.relative_to(before)
    if sha(p)!=sha(f):rows.append([f.relative_to(root).as_posix(),'既有文件的 D3 接入或候选服务适配',sha(f),sha(p)])
for f in [root/'web/src/map/nature/terrainD3.ts',root/'web/src/map/nature/roadSurfaceD3.ts',*sorted((root/'web/scripts/terrain-d3').glob('*'))]:
    if f.is_file():rows.append([f.relative_to(root).as_posix(),'新增地形实施、生成或验收',sha(f),''])
runtime=root/'tmp/terrain-d3-assets-v2';packages=[]
for group in ('joined','surface','roads','keys.json','flat.png','empty.png'):
    src=runtime/group
    fs=[src] if src.is_file() else sorted(f for f in src.rglob('*') if f.is_file())
    for f in fs:packages.append([f.relative_to(root).as_posix(),f.stat().st_size,sha(f)])
build=root/'tmp/terrain-d3-build'
for f in [build/name for name in [*json.loads((build/'runtime-files.json').read_bytes()),'runtime-files.json']]:
    packages.append([f.relative_to(root).as_posix(),f.stat().st_size,sha(f)])
table('runtime-sha256.csv',['path','bytes','sha256'],packages)
for f in sorted(out.rglob('*')):
    if f.is_file() and f.name!='changes.csv':rows.append([f.relative_to(root).as_posix(),'本轮测量、制品或说明',sha(f),''])
table('changes.csv',['path','reason','sha256','backup_sha256'],rows)
print('D2 tiles',frozen,'D2 baseline assets',assets,'mismatches',len(bad),'D3 runtime entries',len(packages))
