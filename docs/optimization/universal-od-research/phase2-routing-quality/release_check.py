"""Verify the edition or seal new measurement files. Manifest excludes itself and its detached digest."""
import argparse
import csv
import hashlib
import json
import re
from pathlib import Path
from study import HERE,ROOT

def digest(path):
    with path.open('rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()

def records():
    docs=[p for p in HERE.rglob('*') if p.is_file() and '__pycache__' not in p.parts and p.name not in ('changes.csv','changes.sha256')]
    paths=docs+[ROOT/'web/src/app/App.tsx',ROOT/'web/vite.routing-quality.config.ts']
    for p in sorted(paths):
        if p.name=='App.tsx':purpose='候选模式接入工作台和规划页'
        elif p.suffix=='.ts':purpose='独立前端端口、构建目录及同源代理'
        elif p.parent.name=='route-comparison-gallery':purpose='真实 Edge 交互与同机位证据'
        elif p.suffix in ('.py','.js','.css','.html','.cjs'):purpose='研究实现、复算或验收工具'
        elif p.suffix=='.md':purpose='阶段二交付与方法说明'
        else:purpose='只读源数据派生的研究证据或实测记录'
        yield dict(path=p.relative_to(ROOT).as_posix(),purpose=purpose,bytes=str(p.stat().st_size),sha256=digest(p))

def main():
    parser=argparse.ArgumentParser();parser.add_argument('--seal',action='store_true');args=parser.parse_args()
    result=list(records());manifest=HERE/'changes.csv';sidecar=HERE/'changes.sha256'
    if args.seal:
        with manifest.open('w',encoding='utf-8-sig',newline='') as f:
            w=csv.DictWriter(f,fieldnames=list(result[0]));w.writeheader();w.writerows(result)
        sidecar.write_text(digest(manifest)+'  changes.csv\n',encoding='ascii')
    with manifest.open(encoding='utf-8-sig') as f:assert list(csv.DictReader(f))==result
    assert digest(manifest)==sidecar.read_text().split()[0]
    for md in HERE.glob('*.md'):
        for link in re.findall(r'\]\(([^)]+)\)',md.read_text('utf8')):
            if not link.startswith(('http:','https:','#')):assert (md.parent/link).exists(),(md,link)
    for name,count in [('od-validation-results.csv',1188),('district-results.csv',13),('policy-boundary-tests.csv',19),('road-controls.csv',19),('worker-benchmark.csv',60)]:
        with (HERE/name).open(encoding='utf-8-sig') as f:assert len(list(csv.DictReader(f)))==count
    frozen=json.loads((HERE/'frozen-check.json').read_text())
    assert frozen['solverBundleMatchesFrozen'] and not frozen['differences']
    for name in ['S0','S1','S2','xinzhou','coverage']:
        assert (HERE/'route-comparison-gallery'/(name+'.png')).read_bytes()[:8]==b'\x89PNG\r\n\x1a\n'
    print(len(result),'file hashes verified;',digest(manifest))
if __name__=='__main__':main()
