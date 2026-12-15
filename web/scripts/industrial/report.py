"""Aggregate frozen runs; retain every camera, raw pair and failing gate."""
import csv,json,math,statistics
from pathlib import Path
from PIL import Image,ImageDraw,ImageFont
root=Path(__file__).resolve().parents[3]
doc=root/'docs/3d-city-sandbox/industrial-lod2'
read=lambda p:json.loads(p.read_bytes())
def save(name,rows):
    with (doc/name).open('w',newline='',encoding='utf-8-sig') as f:
        w=csv.DictWriter(f,fieldnames=list(rows[0]));w.writeheader();w.writerows(rows)
def q(x,p):return sorted(x)[math.ceil(len(x)*p)-1]
def delta(x,y):return (x/y-1)*100
def mb(n):return n/1048576

def gallery():
    records=read(doc/'gallery.json');assert len(records)==8
    contact=Image.new('RGB',(1240,4*328),'#18232a')
    draw=ImageDraw.Draw(contact);font=ImageFont.truetype('C:/Windows/Fonts/msyh.ttc',18)
    for i in range(0,8,2):
        l,r=records[i:i+2]
        assert all(l[k]==r[k] for k in ['key','clock','stats','center','zoom','bearing','pitch','canvases'])
        assert l['clock']=='28800' and l['stats'][:3]==['2,000','375,865','18,154'] and l['canvases']==1
        assert len(l['owners'])==0 and len(r['owners'])==3 and all(a>0 for a in l['shell']) and r['shell']==[0,0]
        for j,o in enumerate([l,r]):
            im=Image.open(doc/'screenshots'/f"{o['key']}-{o['mode']}.png");assert im.size==(1440,900)
            crop=im.crop((375,210,1165,590)).resize((620,298),Image.Resampling.LANCZOS)
            top=(i//2)*328
            contact.paste(crop,(j*620,top+28))
            draw.text((j*620+8,top+2),['顶视','45°','反向 45°','厂房近景'][i//2]+'  /  '+o['mode'],font=font)
    contact.save(doc/'comparison.jpg',quality=95)

def benchmark():
    startups=[];scenes=[];pairs=[];releases=[]
    for n in range(1,21):
        versions=['M2','landform','D1'] if n<=5 else ['M2','D1']
        runs={v:read(doc/'pairs'/f'{v}-{n}.json') for v in versions}
        base=runs['M2'];d1=runs['D1'];diff=delta(d1['interactive'],base['interactive'])
        startups.append(dict(round=n,M2_ms=round(base['interactive'],2),D1_ms=round(d1['interactive'],2),delta_pct=round(diff,2),pass_10pct=diff<=10))
        for v,r in runs.items():
            assert not r['earlyRequests'] and not r['errors']
            for s in r['scenes']:
                assert s['clock']>28800 and s['before']['stats'][0]=='2,000'
                scenes.append(dict(round=n,version=v,site=s['site'],samples=len(s['intervals']),p50_ms=round(q(s['intervals'],.5),2),p95_ms=round(q(s['intervals'],.95),2),renderer_mib=round(mb(s['mem']['renderer']),2),gpu_mib=round(mb(s['mem']['gpu']),2),playback_end_sec=s['clock']))
            if 'leave' in r:releases.append(dict(round=n,version=v,renderer_mib=round(mb(r['leave']['mem']['renderer']),2),gpu_mib=round(mb(r['leave']['mem']['gpu']),2),**r['leave']['gl']))
        for b,t in zip(base['scenes'],d1['scenes']):
            assert b['site']==t['site']
            dr=mb(t['mem']['renderer']-b['mem']['renderer']);dg=mb(t['mem']['gpu']-b['mem']['gpu']);p95=q(t['intervals'],.95)
            pairs.append(dict(round=n,site=t['site'],startup_pct=round(diff,2),renderer_delta_mib=round(dr,2),gpu_delta_mib=round(dg,2),p95_ms=round(p95,2),pass_memory_frame=(dr<=128 and dg<=64 and p95<=33),pass_with_startup=(dr<=128 and dg<=64 and p95<=33 and diff<=10)))
    save('startup.csv',startups);save('playback.csv',scenes);save('paired.csv',pairs);save('leave.csv',releases)
    return startups,pairs

def times():
    result=[]
    for r in read(doc/'timings.json'):
        e=r['enter'];m=r['marks']
        row=dict(round=r['round'],version=r['version'],shell_visible_ms=round(r['firstShellPixel']-e,2),shell_queryable_ms=round(r['queryableShell']-e,2))
        for name,value in [('download_ms',('request','downloaded')),('parse_ms',('downloaded','parsed')),('upload_and_first_draw_cpu_ms',('uploadStart','drawSubmitted'))]:
            row[name]=round(m[value[1]]-m[value[0]],2) if value[1] in m else ''
        row['first_detail_pixel_from_request_ms']=round(r['firstDetailPixel']-m['request'],2) if 'request' in m else ''
        row['pick_confirmation_upper_bound_ms']=round(r['pickConfirmed']-m['request'],2) if 'request' in m else ''
        row['resource_lifetime_to_release_mark_ms']=round(m['released']-m['request'],2) if 'request' in m else ''
        result.append(row)
    save('timings.csv',result)
    by_round={}
    for row in result:
        by_round.setdefault(row['round'],{})[row['version']]=row
    pairs=[]
    for n,r in by_round.items():
        if set(r)!={'M2','D1'}:continue
        a,b=r['M2']['shell_visible_ms'],r['D1']['shell_visible_ms']
        pct=delta(b,a)
        pairs.append(dict(round=n,M2_ms=a,D1_ms=b,delta_pct=round(pct,2),pass_10pct=pct<=10))
    if pairs:save('timing-pairs.csv',pairs)
    page=['# 实际像素、可拾取与阶段时延','',
          '代表对象 way/615187815，机位 114.180228°E、30.478908°N，z17.5。新上下文中先看二维，再点击三维。两版均先观察原生壳，在地图绘制前后读取屋面投影位置 64×48 像素，逐层比较颜色变化，并同步查询同一 UID。D1 再经实际面板加载并接管，重复像素读回。下表单位为 ms，P50 用中位数，P95 用最近秩。同步像素读回仅在该诊断中开启。','',
          '|版本与区间|次数|P50|P95|最慢|','|---|---:|---:|---:|---:|']
    fields={'shell_visible_ms':'切入三维 → 原壳首个实际像素','shell_queryable_ms':'切入三维 → MVT UID 首次可查询','download_ms':'发起请求 → 可用解码字节','parse_ms':'可用字节 → GLTFLoader 解析完成','upload_and_first_draw_cpu_ms':'首绘开始 → CPU 提交返回','first_detail_pixel_from_request_ms':'请求 → 近模首个实际像素','pick_confirmation_upper_bound_ms':'请求 → 首次确认近模拾取结果'}
    for field,label in fields.items():
        for v in ['M2','D1']:
            x=[r[field] for r in result if r['version']==v and isinstance(r[field],(float,int))]
            if x:page.append(f'|{v} · {label}|{len(x)}|{statistics.median(x):.2f}|{q(x,.95):.2f}|{max(x):.2f}|')
    failed=[str(r['round']) for r in pairs if not r['pass_10pct']]
    page.extend(['',f"基础壳首见相对同轮 M2 ≤+10% 的组数为 {len(pairs)-len(failed)}/{len(pairs)}。超限轮次为 {', '.join(failed) or '无'}，最大增幅 {max(r['delta_pct'] for r in pairs):+.2f}%。",
                 '','近模拾取确认项包含测试发出地图点击、面板渲染并确认 UID 的时间，为可拾取上界。独立业务回归用真实鼠标逐栋重复了拾取。下载阶段包含读取、浏览器解压与调度。上传 CPU 段还包含同一 Three.js 场景的首绘，独立 WebGL 调用与 GPU 栅栏另列。资源生命周期时长由请求到退出标记统计，交互退出耗时采用独立点击侦听器，避免 React change 事件顺序造成的偏差。',
                 '','[逐阶段数据](timings.csv) · [逐轮首像素门槛](timing-pairs.csv) · [浏览器原始时间戳](timings.json) · [GPU 栅栏与退出](release-timing.json) · [真实点击](business.json)'])
    (doc/'timing-results.md').write_text('\n'.join(page)+'\n',encoding='utf-8')
if __name__=='__main__':
    gallery();startups,pairs=benchmark()
    if (doc/'timings.json').exists():times()
    print('startup passes',sum(r['pass_10pct'] for r in startups),'of',len(startups),'scene gates',sum(r['pass_memory_frame'] for r in pairs),'of',len(pairs))
