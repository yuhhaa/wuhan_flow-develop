// Summarize only completed trials; retain intervals and raw byte counts in evidence.
import assert from "node:assert/strict";
import fs from "node:fs";
const dir="../docs/3d-city-sandbox/lod1-release";
const read=n=>JSON.parse(fs.readFileSync(dir+"/evidence/"+n+".json","utf8"));
const a=read("workspace-A"),b=read("workspace-B"),long=read("playback-B"),startup=read("startup-final");
assert.ok(a.complete && b.complete && long.complete);
assert.equal(startup.rows.length,80);
const qs=(a,q)=>a.toSorted((a,b)=>a-b)[Math.ceil(a.length*q)-1];
const f=n=>n.toFixed(1),mib=n=>f(n/1048576);
const result={release:b.release,startup:[],views:[],nearIncrement:{}};
const doc=["# 首批建筑生产性能实测","",
  "Edge "+b.browser+"，Windows 同机，1440 × 900、DPR 1、2026-10-18、2,000 辆合成车。A 使用原 P1 生产包，B 使用首批候选包。浏览器禁用外网，两版都保留本地道路、水体和车流。结果反映同源静态部署环境。","",
  "## 二维启动","",
  "每种启动条件、每个版本 20 次，A/B 与 B/A 交错。冷进程重新启动 Edge，新上下文在同一进程新建页面上下文。表内为 P50 / P95 毫秒，采用最近秩分位数。导航到首动作为可播放时间。点击到首动另计。","",
  "|条件|版本|可用控件|点击到首动|导航到首动|可见车流像素|完整统计|","|---|---|---:|---:|---:|---:|---:|"];
for(const mode of ["new-process","new-context"]){
  for(const variant of ["A","B"]){
    const rows=startup.rows.filter(r=>r.variant===variant&&r.mode===mode);
    assert.equal(rows.length,20);
    const metrics={};
    for(const k of ["button","clickToMove","firstMove","visible","statistics"]){
      const ns=rows.map(r=>r[k]);metrics[k]=[qs(ns,.5),qs(ns,.95)];
    }
    result.startup.push({mode,variant,metrics});
    doc.push("|"+[mode,variant,...Object.values(metrics).map(v=>v.map(f).join(" / "))].join("|")+"|");
  }
}
doc.push("");
for(const mode of ["new-process","new-context"]){
  const rows=result.startup.filter(r=>r.mode===mode);
  const delta=k=>100*(rows[1].metrics[k][1]/rows[0].metrics[k][1]-1);
  doc.push("- "+mode+" 的导航到首动 P95 变化 "+f(delta("firstMove"))+"%，统计就绪 P95 变化 "+f(delta("statistics"))+"%。二维首动的验收上限为相对增加 10%。");
}
doc.push("","## 建筑镜头","",
  "两版各进行同一组 2 秒移动镜头。P50/P95 来自每个镜头的 MapLibre render 事件间隔，动画时钟同时推进。ID 是整张地图画布内可查询的唯一建筑对象，包含面板遮挡部分。Three 地标不计入。已解码要素片段可以因矢量瓦片切割而重复。最后两列为从开始到该镜头的服务器累计 PBF 请求数、实际返回的原始包体积。","",
  "|镜头|P1 可见 ID|候选可见 ID|其中 MVT|解码片段|P1 P50 / P95 ms|候选 P50 / P95 ms|候选 >50 ms 帧|累计请求|累计 MiB|",
  "|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|");
for(const v of b.views){
  const prev=a.views.find(x=>x.id===v.id);assert.ok(prev);
  doc.push("|"+[v.id,prev.visibleUnique,v.visibleUnique,v.visibleMvt,v.decodedTileFragments,
    [prev.p50,prev.p95].map(f).join(" / "),[v.p50,v.p95].map(f).join(" / "),v.over50,v.wireRequests,mib(v.wireBytes)].join("|")+"|");
  result.views.push({id:v.id,p95:v.p95,baselineP95:prev.p95,unique:v.visibleUnique});
}
doc.push("","从点击三维到中央 160 × 110 像素区域首次检测到本地建筑层绘制引起的颜色变化为 **"+(b.firstVisiblePixelsMs==null?"未测得":f(b.firstVisiblePixelsMs)+" ms")+"**。到首个可查询建筑帧为 "+f(b.firstQueryableFrameMs)+" ms。Playwright 发起点击操作至首个目标视口瓦片就绪为 "+f(b.firstViewportReadyFromClickActionMs)+" ms，含自动化点击等待时间。此段单独采样，移动镜头和内存阶段均在后续进行。",
  "","## 内存、缓存与业务连续性","",
  "单位为 MiB。页面及 Worker 采用 CDP Runtime.getHeapUsage，Worker 堆为各 Worker 的 usedSize 之和。Worker 的 backingStorageSize 单列。私有内存为浏览器进程树按角色求和。WDDM 专用与共享用量来自 GPU 进程的性能计数器。不同口径不可相加。","",
  "|阶段|版本|页面堆|Worker 堆|Worker 后备存储|渲染私有|GPU 进程私有|WDDM 专用 / 共享|Three 几何 / 纹理|GL Buffer / Texture|",
  "|---|---|---:|---:|---:|---:|---:|---:|---:|---:|");
for(const name of ["initial2d","core","hanyang","return2d","reentry"]){
  for(const run of [a,b]){
    const s=run.stages[name];if(!s)continue;
    const sum=k=>s.workers.reduce((n,w)=>n+w[k],0);
    doc.push("|"+[name,run.variant,mib(s.main.usedSize),mib(sum("usedSize")),mib(sum("backingStorageSize")),mib(s.os.renderer),mib(s.os.gpu),
      s.os.adapters?[mib(s.os.dedicated),mib(s.os.shared)].join(" / "):"未取得",
      [s.resources.three?.geometries??0,s.resources.three?.textures??0].join(" / "),[s.resources.gl.Buffer,s.resources.gl.Texture].join(" / ")].join("|")+"|");
  }
}
for(const k of ["renderer","gpu"])result.nearIncrement[k]=(b.stages.hanyang.os[k]-a.stages.hanyang.os[k])/1048576;
const peak=key=>Math.max(...Object.values(long.stages).map(s=>s.os[key]));
doc.push("","汉阳镜头 B 相对 A 的渲染进程私有内存差为 "+f(result.nearIncrement.renderer)+" MiB，GPU 进程私有内存差为 "+f(result.nearIncrement.gpu)+" MiB。验收参考上限分别是 +128、+64 MiB。此处是镜头阶段采样，短于采样间隔的瞬时峰值仍可能更高。",
  "","十次切回二维均验证新源和 Three 自定义层已卸载。相同视口反复开启三维新增 "+b.extraTileHttpRequestsOnRepeats+" 个 PBF HTTP 请求。四次切页时检查源释放，返回后恢复。GL Buffer/Texture 仍包含同一张二维地图的常驻资源。切换前后的暂停游标和四项统计一致。点击建筑实测返回“"+b.identification+"”。",
  "","候选连续播放 "+f(long.playback.durationMs/60000)+" 分钟，"+long.playback.frames+" 个帧间隔，P50/P95 为 "+f(long.playback.p50)+" / "+f(long.playback.p95)+" ms。按分钟及切换阶段采样，渲染进程私有和 GPU 进程私有的最高样本分别为 "+mib(peak("renderer"))+"、"+mib(peak("gpu"))+" MiB。最终启动对照与长播分时执行。阶段采样仍可能漏过更高的瞬时峰值。",
  "","[启动 80 次原始数据](evidence/startup-final.json) · [P1 八镜头](evidence/workspace-A.json) · [候选八镜头与释放](evidence/workspace-B.json) · [连续播放与逐分钟资源](evidence/playback-B.json)");
fs.writeFileSync(dir+"/performance.md",doc.join("\n")+"\n");
result.playback=long.playback;
fs.writeFileSync(dir+"/evidence/performance-summary.json",JSON.stringify(result,null,2));
