"""Inventory only this candidate, its inputs' backups and the prior protected archives."""
import csv,hashlib,json
from pathlib import Path
R=Path(__file__).resolve().parents[3];D=R/'docs/3d-city-sandbox/industrial-lod2'
def sha(p):
    with p.open('rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
def files(p):return [p] if p.is_file() else sorted(x for x in p.rglob('*') if x.is_file() and '__pycache__' not in x.parts)
def records(p):
    with p.open(encoding='utf-8-sig') as f:return list(csv.DictReader(f))
protected=[]
for row in records(D.parent/'landform-pilot/changes.csv'):
    if row['path'].startswith(('tmp/landform-assets/','tmp/landform-build/','docs/3d-city-sandbox/landform-pilot/')):
        p=R/row['path'];protected.append([row['path'],1,row['after_sha256'],sha(p)])
for row in records(D.parent/'nature-p11/frozen-after.csv'):
    p=R/row['path'];h=hashlib.sha256();items=files(p)
    for f in items:h.update((f.relative_to(R).as_posix()+'\t'+sha(f)+'\n').encode())
    protected.append([row['path'],len(items),row['sha256'],h.hexdigest()])
for row in records(D.parent/'nature-p11/sha256.csv'):
    if row['path'].startswith('tmp/nature-p11-context-build/'):
        protected.append([row['path'],1,row['sha256'],sha(R/row['path'])])
assert all(a==b for _,_,a,b in protected)
with (D/'protected.csv').open('w',newline='',encoding='utf-8-sig') as f:
    w=csv.writer(f);w.writerow(['path','files','before','after']);w.writerows(protected)
before={p.relative_to(R/'tmp/industrial-before').as_posix():sha(p) for p in files(R/'tmp/industrial-before')}
items={R/k:'候选接入，改前文件已备份' for k in before}
items[R/'web/src/map/sandbox/industrial.ts']='屏幕门槛、瓦片分组与模型移交'
for part,reason in [('web/scripts/industrial','制作与验收工具'),('tmp/industrial-d1-assets','独立派生资源'),('tmp/industrial-d1-build','独立生产构建'),('tmp/industrial-before','改前备份'),(D.relative_to(R),'验收证据')]:
    for p in files(R/part):items[p]=reason
result_file=D/'test-results.json'
if result_file.exists():
    private_run=json.loads(result_file.read_bytes()).get('gpsEvidence')
    if private_run:
        path=(R/private_run).resolve()
        assert path.parent==(R/'private/private-test-data/real-gps-sample').resolve() and path.name.startswith('browser-phase4-')
        for output in files(path):items[output]='既有 GPS 本机回归产物，仅列摘要，不纳入模型包'
with (D/'changes.csv').open('w',newline='',encoding='utf-8-sig') as f:
    w=csv.writer(f);w.writerow(['path','reason','before_sha256','sha256'])
    for p,reason in sorted(items.items()):
        if p!=D/'changes.csv':
            key=p.relative_to(R).as_posix();w.writerow([key,reason,before.get(key,''),sha(p)])
print(len(items)-int(D/'changes.csv' in items),'manifest entries')
