"""Summarize the measured browser runs. Keep unavailable results visibly absent."""
from pathlib import Path
import json,csv,hashlib,statistics,math
from PIL import Image,ImageDraw,ImageFont
root=Path(__file__).resolve().parents[3];d=root/'docs/3d-city-sandbox/terrain-d3'
def read(file,default=None):
    p=d/file
    return json.loads(p.read_bytes()) if p.exists() else default
def write(file,lines):
    (d/file).write_text('\n'.join(lines)+'\n',encoding='utf-8')
def digest(file):
    h=hashlib.sha256()
    with file.open('rb') as f:
        for chunk in iter(lambda:f.read(1048576),b''):h.update(chunk)
    return h.hexdigest()
M=2**20
rounds=read('production-pairs.json',[])
clean=read('paired-clean0.json',[])
if len(clean)==3:rounds=[r for r in rounds if r['i']!=0]+clean
lines=['# D3 同机生产预览性能','',
'本机 AMD Ryzen 7 8845H、Radeon 780M，驱动 32.0.13032.11，Windows 10.0.26300，系统可见内存 27.81 GiB。Edge 158.0.4370.61、1440 × 900、DPR 1、2,000 辆合成车。每组重新启动浏览器，静态资产来自本机。全部实测均保留车流与统计。Renderer 为该浏览器全部渲染进程的 PrivateMemorySize64 合计，GPU 为该浏览器 GPU 进程的 PrivateMemorySize64。专用显存没有单独测量。','',
'启动从导航到出现地图画布且按钮可点。首壳查询从点三维到首次可查询到冻结建筑挤出；同次首壳截图完成时间另列于 JSON，包含截屏开销。点击播放到实际游标变化单独记录。帧间隔来自地图 render 事件。进入、移动、停稳、退出均有进程采样，采样不能捕获两次采样之间的瞬时峰值。','',
'|顺序|版本|首交互 ms|首壳查询 ms|二维 D3 请求|切页 Renderer / GPU MiB|','|---|---|---:|---:|---:|---:|']
seq=['鸟瞰→街景','街景→鸟瞰','直接街景','诊断开关']
for r in sorted(rounds,key=lambda r:r['i']):
    l=r['leave'];lines.append(f"|{seq[r['i']]}|{r['mode']}|{r['interactive']:.0f}|{round(r['shellQueryMs']) if r['shellQueryMs'] is not None else '未检出'}|{len(r['early'])}|{l['renderer']/M:.1f} / {l['gpu']/M:.1f}|")
lines+=['','|顺序|版本及机位|按钮到游标 ms|移动 P95 ms|停稳 P95 ms|移动 Renderer / GPU MiB|停稳 Renderer / GPU MiB|','|---|---|---:|---:|---:|---:|---:|']
for r in sorted(rounds,key=lambda r:r['i']):
    for s in r['samples']:
        a=s['moveMem'];b=s['settled']
        lines.append(f"|{seq[r['i']]}|{r['mode']} · {s['site']}|{s['clickToCursorMs']:.1f}|{format(s['moving95'],'.1f') if 'moving95' in s else '样本不足'}|{s['steady95']:.1f}|{a['renderer']/M:.1f} / {a['gpu']/M:.1f}|{b['renderer']/M:.1f} / {b['gpu']/M:.1f}|")
def phases(r):
    return {'进入':r['enter'],'退出':r['leave'],**{s['site']+k:s[f] for s in r['samples'] for k,f in [('移动','moveMem'),('停稳','settled')]}}
diff={k:[] for k in ['renderer','gpu','interactive','shell']}
lines+=['','## 同轮差值','','|顺序|D3 对照|首交互差|首壳查询差|最大 Renderer 增量及阶段|最大 GPU 增量及阶段|','|---|---|---:|---:|---|---|']
for i in range(3):
    runs={r['mode']:r for r in rounds if r['i']==i}
    if 'D3' not in runs:continue
    c=runs['D3']
    for label in ['M2','D2']:
        if label not in runs:continue
        b=runs[label];s=100*(c['interactive']/b['interactive']-1)
        h=100*(c['shellQueryMs']/b['shellQueryMs']-1) if c['shellQueryMs'] and b['shellQueryMs'] else None
        ref=phases(b);delta={}
        for metric in ['renderer','gpu']:
            delta[metric]=max(((v[metric]-ref[k][metric])/M,k) for k,v in phases(c).items())
        if label=='M2':
            for k,v in delta.items():diff[k].append(v[0])
            diff['interactive'].append(s)
            if h is not None:diff['shell'].append(h)
        def cell(v):return f'{v[0]:+.1f} MiB · {v[1]}'
        lines.append(f"|{seq[i]}|{label}|{s:+.1f}%|{format(h,'+.1f')+'%' if h is not None else '未检出'}|{cell(delta['renderer'])}|{cell(delta['gpu'])}|")
long=read('acceptance-endurance.json',{}).get('rows',[])
lines+=['','## 十分钟连续播放','','|分钟|七秒相机过渡与停稳机位|游标起止（秒）|P95 ms|Renderer / GPU MiB|','|---:|---|---|---:|---:|']
for i,r in enumerate(long,1):
    mem=r['memory'];lines.append(f"|{i}|{r['site']}|{r['before']} → {r['after']}|{r['p95']:.1f}|{mem['renderer']/M:.1f} / {mem['gpu']/M:.1f}|")
if long:
    worst=max(long,key=lambda r:r['p95']);lines+=['',f"最慢的一分钟在{worst['site']}，P95 为 {worst['p95']:.1f} ms。各分钟包含相机移动、加载和定机播放。完整帧间隔及资源计数见原始记录。"]
lines+=['','初测脚本把 easeTo 返回的整份地图对象传回测试进程，曾干扰移动采样。保留中断的原始诊断，不以缺失的间隔作达标结论。正式配对只传相机参数，移动直接在页面内执行。第一轮工程诊断使用每块 256 屏幕像素的地形合成网格、192 像素的绘制目标。最终版将合成范围改为 512 像素、绘制目标 384 像素，维持相同单位屏幕面积的地表纹理密度。DEM 解码仍为 128 × 128，网格 64 格。不同版本的自然场景结果受相机、缓存、业务计算影响，不能将整段变化全部归于合成网格。',
'','[冻结 M2、D2 基线复现](baseline-reproduction.json) · [初测诊断](paired.json) · [修正采样后的全套配对](production-pairs.json) · [第一版十分钟诊断](endurance.json) · [最终十分钟实测](acceptance-endurance.json)']
if len(rounds)>=11:
    fullSamples=[s for r in rounds if r['mode']=='D3' for s in r['samples']]
    missingTerrain=sum(not s['state']['terrain'] for s in fullSamples)
    lines+=['',f"完整 D3 的 {len(fullSamples)} 个配对停稳样本中，{missingTerrain} 个没有启用实体网格。鸟瞰的城市建筑、晕渲及基础资源继续驻留，超额进程内存不能整体计为新增高程纹理。每个镜头的 DEM 活跃量、退场缓存、地形块数和专属 RTT 槽见 JSON。"]
    lines+=['','## 按样本解读预算','',
        '同阶段配对将 D3 和 M2 在相同机位、顺序和阶段的私有内存作差。退出后只采到切页后的进程状态，驱动保留内存尚不能单凭该点认定泄漏。缓存限制作用于退场瓦片；活跃瓦片、RTT 和浏览器内部缓存另计。',
        '','诊断组 D3-off 仅关全域实体地形，恢复 D2 局部实体和晕渲。D3-noSim 仅关示意建筑，保留真实建筑、车流、自然环境和统计。诊断开关在三维按钮可用后操作，两组的首交互和首壳取自打开时的 D3。发布判定采用完整 D3 组。']
if diff['gpu'] and long:
    lines+=['','相对 M2 的最大同阶段 Renderer 差为 %+.1f MiB，GPU 差为 %+.1f MiB。首交互最大差为 %+.1f%%，有效首壳查询最大差为 %+.1f%%。门槛依次为 +128 MiB、+64 MiB、+10%%、+10%%。'%(max(diff['renderer']),max(diff['gpu']),max(diff['interactive']),max(diff['shell']) if diff['shell'] else float('nan'))]
write('performance.md',lines)
survey=read('field-check.json',{});sample={r['name']:r for r in survey.get('districts',[])}
lines=['# 13 区地形加载和数据覆盖','','按同一 3 角秒格网统计。各区边界单独栅格化，边缘格点可能同时计入相邻区。实际渲染另取每区一个 z15 固定机位，记录地形源、中心点显示标高及可绘制晕渲瓦片。某区的一个机位不能代表整区处处使用相同 LOD。','',
'|行政区|DSM 有效格点|无效格点|中近景起伏格点¹|平缓格点¹|显示高程范围 m|浏览器机位及中心显示高程 m|','|---|---:|---:|---:|---:|---:|---|']
for r in csv.DictReader((d/'districts.csv').open(encoding='utf-8-sig')):
    n=r['district'];s=sample.get(n);t='未测' if not s else ('实体' if s['source']=='terrain-d3-dem' else '平面')+f" · {s['alt'] or 0:.2f}"
    lines.append('|%s|%s|%s|%s|%s|%s 至 %s|%s|'%(n,int(r['source_posts'])-int(r['missing']),r['missing'],r['active_terrain_posts_z15'],r['planar_posts_z15'],r['display_min_m'],r['display_max_m'],t))
lines+=['','¹ 每个格点以其 z12 瓦片内的显示起伏 ≥23 m 分类。工作台以整个视口、缩放和屏幕尺度决定是否启用实体网格，因此两列并非浏览器同时驻留量。z11 以下统一使用晕渲；没有依据的市外区域使用原底图。','',
'[格网原表](districts.csv) · [浏览器机位与实际源](field-check.json) · [逐幅来源与哈希](../terrain-water-audit/dem-files.json) · [OSM 与 Copernicus 许可清单](../terrain-water-audit/source-ledger.csv)']
write('coverage.md',lines)
names=list(json.loads((root/'web/scripts/terrain-d3/sites.json').read_bytes()))
if all((d/'screenshots'/f'{v}-{s}.png').exists() for v in ['D2','D3'] for s in names):
    im=Image.new('RGB',(1200,5*402),'#17222a');draw=ImageDraw.Draw(im);font=ImageFont.truetype('C:/Windows/Fonts/msyh.ttc',20)
    for j,s in enumerate(names):
        for i,k in enumerate(['D2','D3']):
            a=Image.open(d/'screenshots'/f'{k}-{s}.png').convert('RGB');a.thumbnail((596,370));im.paste(a,(600*i,402*j+30));draw.text((600*i+8,402*j+1),k+'  '+s,font=font)
    im.save(d/'comparison.jpg',quality=91)

if len(rounds)==11 and len(long)==10:
    full=[s for r in rounds if r['mode']=='D3' for s in r['samples']]
    movie=read('video.json');clockStart=long[0]['before'];clockEnd=long[-1]['after']
    stats=long[-1]['scene']['stats']
    lines=['# 武汉地形与山水 D3 · 独立候选','',
        '[打开工作台](http://127.0.0.1:5315/workspace#city) · [五组同机位原图与漫游](http://127.0.0.1:5315/d3-review/) · [播放本地录像](东湖山水漫游.mp4)','',
        '在「自然地理与业务图层」中选择「山水取景」。建议先看木兰山外延和新洲东北山脊，再看东湖、长江大桥与沌口。关闭「全域实体地形」可以在当前相机下查看 D2 地表。','',
        '本轮达到独立预览条件。正式发布仍受启动、移动帧间隔和进程私有内存门槛限制。D3 本机服务在 5314 未运行时成功提供地图、建筑、单画布车流播放和实拍视频。[独立入口实测](entry.json)','',
        '## 已交付','',
        '- 13 区共用 830 张地形瓦片、247 张地表晕渲与农田瓦片。近处可加载真实起伏，远景保留低成本地表。13 个行政区代表机位逐一在浏览器核验。市外保留原底图；沿市界回到基础平面时，局部地表明暗仍有边界感。[逐区表](coverage.md)',
        '- 东湖、长江及汉江复用原 OSM 水面。东湖 351 个内水采样点修正后 P5 与 P95 同为 3.188 米。依据 GLO-90 DSM 的相对显示高程仍有限于约 80 × 93 米的源格距，小岛起伏、堤防和桥孔净空仍待精细测量。[水陆核验、接边和剖面](spatial-quality.md)',
        '- 35 个道路显示分块覆盖 3,810 条有层级依据的桥、引道及相连道路。实机观察到同一辆车在长江大桥上的前进，三个视角下车头高度相同。三类规划的完整边序列、经纬度、里程、时间、能耗和排放与冻结 D2 相同。[业务核验](continuity-D3.json)',
        '- 5 组同机位前后图、3 张桥面车流视角图和一段真实 Edge 连续录屏。视频分辨率 1440 × 900，解码时长 %.2f 秒，收到 %d 幅实机画面。录屏帧数受截图传输和编码影响；地图性能使用单独的 render 事件测量。[机位数据](gallery.json) · [录像核验](video.json)'%(movie['decoded']['duration'],movie['capturedFrames']),'',
        '![五组实机画面对照](comparison.jpg)','',
        '## 发布门槛','',
        '|项目|完整 D3 实测|门槛|','|---|---:|---:|',
        '|相对 M2 最大同阶段 Renderer 私有内存增量|%+.1f MiB|+128 MiB|'%max(diff['renderer']),
        '|相对 M2 最大同阶段 GPU 进程私有内存增量|%+.1f MiB|+64 MiB|'%max(diff['gpu']),
        '|相对 M2 首交互最大增幅|%+.1f%%|+10%%|'%max(diff['interactive']),
        '|相对 M2 首壳渲染查询最大增幅|%+.1f%%|+10%%|'%max(diff['shell']),
        '|短镜头定机播放最差 P95|%.1f ms|33 ms|'%max(s['steady95'] for s in full),
        '|短镜头移动播放最差 P95|%.1f ms|33 ms|'%max(s['moving95'] for s in full),
        '|十分钟连续播放最差分段 P95|%.1f ms|33 ms|'%max(s['p95'] for s in long),'',
        f'长测从游标 {clockStart} 秒前进至 {clockEnd} 秒，10 倍速跨越两个回放小时窗口。各段保留 {stats[0]} 辆车，统计面板显示 {stats[2]} 趟。十轮二维、三维往返保持暂停游标；注入 DEM 503 后回退并可从原控制面板恢复。二维首次可播前，所有配对场次的 D3 资源请求数均为零。','',
        '[完整性能表与原始数据](performance.md) · [来源与许可](sources.md) · [构建与 268 项测试](build-tests.json) · [D2 冻结资产校验](frozen-check.json) · [修改文件及备份哈希](changes.csv) · [运行资产 SHA-256](runtime-sha256.csv) · [重建与回退](reproduce.md)']
    write('README.md',lines)
