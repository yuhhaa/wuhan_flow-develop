"""Read-only checks against previous release ledgers and a manifest for this isolated pilot."""
import csv,hashlib,json
from pathlib import Path
R=Path(__file__).resolve().parents[3];D=R/'docs/3d-city-sandbox/landform-pilot'
def sha(file):
 h=hashlib.sha256()
 with file.open('rb') as f:
  while data:=f.read(1048576):h.update(data)
 return h.hexdigest()
def files(path):return [path] if path.is_file() else sorted(f for f in path.rglob('*') if f.is_file() and '__pycache__' not in f.parts)
def rows(path):return list(csv.DictReader(path.open(encoding='utf-8-sig')))
frozen=[]
for r in rows(D.parent/'nature-p11/frozen-after.csv'):
 p=R/r['path'];group=files(p);h=hashlib.sha256()
 for f in group:h.update((f.relative_to(R).as_posix()+'\t'+sha(f)+'\n').encode())
 frozen.append([r['path'],len(group),r['sha256'],h.hexdigest()])
for r in rows(D.parent/'visual-realism-pilot/changes.csv'):
 if r['path'].startswith('tmp/visual-realism-pilot-build/'):frozen.append([r['path'],1,r['after_sha256'],sha(R/r['path'])])
for r in rows(D.parent/'nature-p11/sha256.csv'):
 if r['path'].startswith(('tmp/nature-p11-context-build/','tmp/nature-p11-build/')):frozen.append([r['path'],1,r['sha256'],sha(R/r['path'])])
with (D/'protected.csv').open('w',newline='',encoding='utf-8-sig') as f:
 w=csv.writer(f);w.writerow(['path','files','historical_sha256','current_sha256']);w.writerows(frozen)
assert all(a==b for _,_,a,b in frozen)
before={f.relative_to(R/'tmp/landform-before').as_posix():sha(f) for f in files(R/'tmp/landform-before')}
changed={}
for p in before:changed[R/p]='候选构建接入；原文件已备份'
for p in ['web/src/map/nature/landform.ts','web/src/map/nature/landformSites.json']:changed[R/p]='试点视觉配置与机位'
changed[R/'web/tests/landform-terrain.test.ts']='直接跨山地取景及退出释放回归'
for path,reason in [(R/'web/scripts/landform','制作、验收与复现脚本'),(R/'tmp/landform-assets','独立候选资源'),(R/'tmp/landform-build','独立候选构建'),(R/'tmp/landform-before','改前备份'),(D,'审查和验收证据')]:
 for f in files(path):changed[f]=reason
with (D/'changes.csv').open('w',newline='',encoding='utf-8-sig') as f:
 w=csv.writer(f);w.writerow(['path','reason','before_sha256','after_sha256'])
 for p in sorted(changed):
  if p==D/'changes.csv':continue
  k=p.relative_to(R).as_posix();w.writerow([k,changed[p],before.get(k,''),sha(p)])
