"""Fingerprint this pilot's source, evidence, backups and self-contained JS build."""
from pathlib import Path
import hashlib
import json
import csv

repo = Path(__file__).resolve().parents[3]
out = repo/'docs/3d-city-sandbox/visual-realism-pilot'
before = json.loads((out/'site.json').read_text(encoding='utf-8-sig'))['before']
reasons = {
    'web/src/map/nature/NatureControls.tsx':'在候选自然面板挂载本地试点控件',
    'web/src/map/sandbox/cityLayer.ts':'现有场景和异步加载的四块 GLB 接收外观配置',
    'web/src/map/nature/PilotControls.tsx':'三种外观的选择、区域门控与恢复交互',
    'web/src/map/nature/visualPilot.ts':'可逆的 MapLibre 逐层配色和地理光照',
    'web/src/map/nature/pilotIds.json':'四块 35 个建筑面的对象与部件联合键',
    'web/src/map/sandbox/pilotMaterials.ts':'就地调整既有材质和灯光，卸载时解除绑定',
    'web/tests/visual-pilot.test.ts':'覆盖同一 relation 的入选与未入选部件',
}
def digest(p):
    return hashlib.sha256(p.read_bytes()).hexdigest()
for folder, why in [
    ('web/scripts/visual-pilot','独立构建、预览、复测及证据核对'),
    ('tmp/visual-realism-pilot-build','独立生产构建'),
    ('tmp/visual-realism-before/web','公共接入文件改前备份'),
    ('docs/3d-city-sandbox/visual-realism-pilot','试点交付、同机原始记录及截图'),
]:
    for f in (repo/folder).rglob('*'):
        if f.is_file() and f!=out/'changes.csv' and '__pycache__' not in f.parts:
            reasons[f.relative_to(repo).as_posix()] = why
for p, expected in before.items():
    assert digest(repo/'tmp/visual-realism-before'/p) == expected
with (out/'changes.csv').open('w',encoding='utf-8-sig',newline='') as f:
    w=csv.writer(f)
    w.writerow(['path','reason','before_sha256','after_sha256'])
    for p, why in sorted(reasons.items()):
        w.writerow([p,why,before.get(p,''),digest(repo/p)])
