from pathlib import Path
import csv, hashlib, html, json, statistics
ROOT=Path(__file__).resolve().parents[3];DOC=ROOT/'docs/3d-city-sandbox/city-procedural';A=ROOT/'tmp/city-procedural-assets'
read=lambda name: json.loads((DOC/name).read_bytes())
rows=read('paired-performance.json')
assert len(rows)==9
mib=2**20; med=statistics.median
def metric(r,k):return r['mem'][k]/mib
def paired(key,mode,other):
    result=[]
    for i in range(1,4):
        a,b=[next(r for r in rows if r['round']==i and r['mode']==m) for m in (mode,other)]
        result.append((a['interactive']/b['interactive']-1)*100 if key=='startup' else metric(a,key)-metric(b,key))
    return result
lines=['# 武汉全城候选同机实测','',
'Edge '+rows[0]['version']+'，1440 × 900，DPR 1。每轮使用新的本地浏览器进程，载入同一份 2,000 辆合成车辆，08:00 起播。M2、同版关闭示意街坊、同版开启三组轮换顺序。首交互从工作台普通二维导航到画布存在且可点播放；首壳从点击三维到首次渲染事件中可查到有效挤出。后者是渲染查询口径，未逐像素测量。直达三维链接另有实拍验证。','',
'帧间隔采自真实地图 render 事件，固定汉口街区播放 3.5 秒，再边播放边移动约 3.2 秒。内存取相应 Edge 渲染进程合计及 GPU 进程 PrivateMemorySize64。它们是进程私有内存；本表没有专用显存测量。切页后 700 ms 再采样。','',
'|轮次|版本|首交互 ms|首壳 ms|定机播放 P95 ms|移动播放 P95 ms|Renderer MiB|GPU MiB|切页后 Renderer / GPU MiB|',
'|---:|---|---:|---:|---:|---:|---:|---:|---:|']
for r in rows:
    lines.append('|{}|{}|{:.0f}|{:.0f}|{:.1f}|{:.1f}|{:.1f}|{:.1f}|{:.1f} / {:.1f}|'.format(r['round'],r['mode'],r['interactive'],r['shellMs'],r['stationaryP95'],r['movingP95'],metric(r,'renderer'),metric(r,'gpu'),r['leave']['renderer']/mib,r['leave']['gpu']/mib))
lines.extend(['','## 配对结果',''])
lines.extend(['测试机为 AMD Ryzen 7 8845H（集成 Radeon 780M），Windows 10.0.26300，系统可见内存 27.81 GiB。加载、渲染和进程采样来自同机实测。',''])
for other in ['M2','off']:
    lines.append('开启示意层相对 '+other+' 的逐轮差值：首交互 '+', '.join(f'{x:+.1f}%' for x in paired('startup','on',other))+'；Renderer '+', '.join(f'{x:+.1f}' for x in paired('renderer','on',other))+' MiB；GPU 进程 '+', '.join(f'{x:+.1f}' for x in paired('gpu','on',other))+' MiB。')
r=[v for v in rows if v['mode']=='on']
off_peak=max(paired('renderer','off','M2'))
lines+=['',f'示意层关闭时，Renderer 相对 M2 的最大同轮差达到 {off_peak:+.1f} MiB。关闭示意几何仍保留新增真实轮廓、路面、用地与已有自然环境；修复前的关闭组曾有一轮比同轮 M2 高约 204 MiB，修复后保留三轮全样本。两次实验不足以把前一次的峰值归因于立面修复。']
checks={'首交互增量 ≤10%':max(paired('startup','on','M2'))<=10,'定机与移动帧 P95 ≤33 ms':max(max(x['movingP95'],x['stationaryP95']) for x in r)<=33,'Renderer 增量 ≤128 MiB':max(paired('renderer','on','M2'))<=128,'GPU 进程增量 ≤64 MiB':max(paired('gpu','on','M2'))<=64}
lines+=['','|本次汉口镜头门槛|三轮逐轮结果|','|---|---|']+[f'|{k}|{"通过" if v else "超出"}|' for k,v in checks.items()]
toggles=next(x['toggles'] for x in r if x['toggles'])
lines+=['',f"十轮切换均等到二维的城市建筑源卸载、三维的视野瓦片恢复。各轮时钟值共有 {len(set(x['clock'] for x in toggles))} 种。恢复三维后 WebGL Buffer 活对象范围 {min(x['Buffer'] for x in toggles)}–{max(x['Buffer'] for x in toggles)}，Texture 范围 {min(x['Texture'] for x in toggles)}–{max(x['Texture'] for x in toggles)}。单次切页的进程内存包含浏览器、旧工作台和回放缓存，不能仅凭这个数认定泄漏或已归零。",'','以上移动性能样本取自汉口中景。13 区取景用于视觉与空间核对，下表另列全域鸟瞰及街道近景。长时播放与跨设备峰值仍需单独验收。本版仅供本机候选预览。','',
'[原始间隔、进程内存与切换记录](paired-performance.json) · [业务验收](business.json) · [瓦片清单](tiles.json)']
scale=read('scale-pairs.json')
lines+=['','## 全域鸟瞰与近景复测','','各做两轮 M2 和开启示意街坊的配对。按相同顺序从全域进入街道，在每个机位回到 08:00 并播放 3.5 秒。下表为同轮候选减 M2。','','|机位|轮次|候选帧 P95 ms|Renderer 差 MiB|GPU 差 MiB|','|---|---:|---:|---:|---:|']
for i in (1,2):
    a,b=[next(r['samples'] for r in scale if r['round']==i and r['mode']==m) for m in ('on','M2')]
    for new,old in zip(a,b):
        assert new['camera']==old['camera']
        lines.append(f"|{new['site']}|{i}|{new['p95']:.1f}|{metric(new,'renderer')-metric(old,'renderer'):+.1f}|{metric(new,'gpu')-metric(old,'gpu'):+.1f}|")
lines+=['','[全域与近景逐帧原始值](scale-pairs.json) · [修复近景瓦片放大前的测量](before-overscale/paired-performance.json)']
(DOC/'performance.md').write_text('\n'.join(lines)+'\n',encoding='utf8')
rows=read('gallery.json')['rows']
pieces=['<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>武汉街坊 · 现场对照</title><style>body{margin:0;color:#deddd3;background:#182126;font:16px/1.6 system-ui,sans-serif}main{max-width:1450px;margin:auto;padding:24px}h1{font-weight:600;margin:0}a{color:#99c6ba}h2{margin:2em 0 .5em}img{display:block;width:100%;height:auto}.pair{display:grid;grid-template-columns:1fr 1fr;gap:12px}figure{margin:0}figcaption{padding:6px 0}nav{position:sticky;top:0;background:#182126;padding:.45em 0}select{padding:.4em;font:inherit} @media(max-width:780px){.pair{grid-template-columns:1fr}}</style><main><h1>武汉街坊 · 实际运行画面</h1><p>Edge，1440 × 900，08:00。点击图像查看原始尺寸。 <a href="http://127.0.0.1:5314/workspace#city">打开可漫游沙盘</a></p><nav><label>取景区域 <select onchange="location.hash=this.value">']
groups={}
for r in rows:groups.setdefault(r['file'].rsplit('-',1)[0],[]).append(r)
for name in groups:pieces.append(f'<option>{html.escape(name)}</option>')
pieces.append('</select></label> · <a href="武汉街区漫游.mp4">播放实机漫游</a> · <a href="screenshots/十三城区全景.png">十三城区全景</a> · <a href="screenshots/两江四岸.png">两江四岸</a> · <a href="screenshots/近景立面.png">近景立面</a></nav>')
for name,rs in groups.items():
    pieces.append(f'<section id="{name}"><h2>{name}</h2><div class="{"pair" if len(rs)>1 else "single"}">')
    for r in rs:
        label='示意层开启' if r['file'].endswith('-on') else '示意层关闭';file='screenshots/'+r['file']+'.png'
        pieces.append(f'<figure><a href="{file}"><img loading="lazy" width="1440" height="900" alt="{name} {label}" src="{file}"></a><figcaption>{label} · 视口查询到 {r["groups"]["sim-volume"]} 个示意主体 ID</figcaption></figure>')
    pieces.append('</div></section>')
pieces.append('</main></html>');(DOC/'gallery.html').write_text('\n'.join(pieces),encoding='utf8')
def digest(p):return hashlib.sha256(p.read_bytes()).hexdigest()
with (DOC/'tile-sha256.csv').open('w',encoding='utf8',newline='') as f:
    w=csv.writer(f);w.writerow(['file','bytes','sha256'])
    for p in sorted((A/'tiles').rglob('*.gz')):w.writerow([p.relative_to(A).as_posix(),p.stat().st_size,digest(p)])
with (DOC/'changes.csv').open('w',encoding='utf-8-sig',newline='') as f:
    w=csv.writer(f);w.writerow(['path','use','sha256','before_sha256'])
    before=ROOT/'tmp/city-procedural-before'
    backed=[p.relative_to(before) for p in before.rglob('*') if p.is_file()]
    inputs=list((ROOT/'web/scripts/city-procedural').glob('*'))+[ROOT/p for p in backed]+[ROOT/'web/src/map/nature/CityBlocks.tsx',ROOT/'web/src/map/nature/blockMaterials.ts']+list(DOC.rglob('*'))+list((ROOT/'tmp/city-procedural-build').rglob('*'))+list(A.glob('*.ndjson'))+[A/'active-tiles.json']
    for p in sorted(set(inputs)):
        if not p.is_file() or p.name=='changes.csv':continue
        rel=p.relative_to(ROOT);old=before/rel
        use='公共候选接入' if old.is_file() else '验收与交付' if DOC in p.parents else '独立资产或生成程序'
        w.writerow([rel.as_posix(),use,digest(p),digest(old) if old.is_file() else ''])
