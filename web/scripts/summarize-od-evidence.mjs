import fs from 'node:fs';
import path from 'node:path';
const root=path.resolve(import.meta.dirname,'../..');
const read=p=>JSON.parse(fs.readFileSync(path.join(root,p),'utf8').replace(/^\uFEFF/,''));
const audit=read('docs/od-import-audit-summary.json'),routing=read('docs/od-private-routing-summary.json');
const browser=read('docs/screenshots/od-route/browser-report.json'),checks=read('docs/screenshots/od-route/checks/results.json');
const tests=fs.readFileSync(path.join(root,'docs/screenshots/od-route/checks/test.log'),'utf8').match(/Tests\s+(\d+) passed/);
const maximum=Math.max(...browser.displacement.map(x=>x.pixels)),minimum=Math.min(...browser.displacement.map(x=>x.pixels));
const report=`# 候选OD道路路径推演接入与验收

核验日期2026-10-21（Asia/Shanghai）；这是现有WUHAN FLOW的独立数据模式增补，不是历史GPS还原。原全天合成回放、四导航及环境/交通两个Tab保留。没有连接生产库、执行研究SQL、调用外部地图匹配或注册/提交软著。

## 实际输入与边界

已实际访问D:/school/前端2/return_small.zip，${audit.archiveBytes}字节，SHA-256 ${audit.archiveSha256}；用户最初列出的D:/school/车流/论文/return_small.zip不存在。ZIP共21成员，只读取4个各200条的预览gzip CSV，共${audit.actualCandidateRows}条。vehicle_coverage是汇总，manifest百万计数不是本包的逐条明细。源周和预览日目录见od-import-data-audit.md，不能写成四个完整自然月或随机代表样本。

800条全部raw_travel_trajectory_checked=False，basic_connection_pass全部True；517条直线距离<100m。候选是相邻停车候选配对，活动目的未知。source_inventory与预览日期独立读取，真实候选没有平移到2026。源坐标按经纬度暂作WGS84解释，来源CRS及停车场出入口仍待核验；没有擅自坐标转换。

## 实际处理结果

|阶段|数量|含义|
|---|---:|---|
|预览输入|800|不是完整OD导出|
|暂定质检通过|${audit.totals.qualityPassed}|300m、60s等工程门槛，非科学阈值|
|质检拒绝|${routing.statuses.quality_rejected}|基础连接True不能绕过门槛|
|无保守地面接入|${routing.statuses.outside_network}|75m内无合适节点；不代表现实不可达|
|接入歧义|${routing.statuses.ambiguous_access}|相近不同节点/层级未经核验|
|道路路径推演成功|${routing.successfulRouteCount}|只在当前图中找到方向连通路径，非真实合法历史行程|
|推演道路经过事件|${routing.aggregate.routedRoadPassages}|一趟可经过多条节点边，不能当作车辆或OD数|
|k=5被抑制的方向道路桶|${routing.aggregate.suppressedGroupCount}|按不同内部车辆分组核验，重复OD不能凑k|
|真实来源可公开聚合|${routing.aggregate.groupCount}|真实结果全部仍为私有审核产物|

路由失败没有O-D直线替代、跨河虚构连接或随机返程。14条成功也未取得真实中间定位点、停车出口、水体屏障、HGV资格和2025历史政策证明，不宣称完成真实道路匹配或通行许可。

## 契约与路由

内部OdCandidate保存作用域HMAC候选ID、批次、O/D、候选时刻、原/重算距离、质量原因及源标志。VIN仅在离线内存用于不同贡献者分组；具体POI、原pair/event/SQL行ID不复制进规范候选。HMAC及精确OD仍敏感，只留private。不能把HMAC当匿名化。

RoutedOdTrip分开baselineRoute和policyRoute；geometrySource固定routed_from_candidate_od、actualGpsPathVerified=false。基准复用DemoOdSchedule.buildGraph/searchGraph，按原OSM节点ID、单行、可用转向关系及保守access排除求路，不用底图瓦片推断拓扑。路网版本${routing.networkVersion}，加载${routing.restrictionCoverage}。历史政策和车辆属性未核验，policyRoute明确blocked；不会借unknown属性赋燃油、新能源或政策豁免。

离线质检默认最小300m、60s、最长86400s及最低可能速度上限110km/h，含路网bbox粗筛；路由独立复核默认最长36小时、最低可能速度上限100km/h、地面节点75m、歧义5m、距离预算80km。两阶段配置在报告中分开保留，本样本没有因110/100差异新增筛除。100/300/500m与0/60/300s敏感性表已实际计算；不按通过数反推科学结论。

估计速度按道路类型取45/35/30/25/12/18km/h，属工程假设。候选停车间隔与道路预计时长分别保留，冲突时警告，不追赶候选到达时间制造超速。路由缓存只复用版本一致的基准图路径，时间估计重新计算；有限LRU不随选区变化。未知限高限重及不支持的限制不能据画面证明合法。

## 客户显示与旧功能衔接

OdRoutePreviewProvider独立于DemoDataProvider。真实800条及14条推演均未送前端；客户端只启用固定24个合成测试OD，来自公共OSM节点，用于验证同一寻路和聚合链，非新增随机车队、非真实预览扩写。其测试日期2025-01-15/16不表示源周观测目录。实际源日期只在离线审计目录出现。

Worker仅接受测试日期，读取公共路网，回传白名单方向道路×5分钟桶及总数，不回传完整候选、路线链、贡献者ID或端点锚点。公共DTO含道路弧ID、方向、桶、道路几何、count及速度假设；只有合成测试可走此入口，实际候选聚合必须在独立授权/披露流程审核。本工厂不是任意上传API，标准导入白名单未取消。

粒子是带权道路流动符号，按弧长插值，与统一相对秒时钟、TripsLayer currentTime和尾迹单位一致。组身份及路径稳定，只更新动态位置。短道路设置最短8模拟秒的符号遍历周期以便辨认，因此符号移动速度不是单车预计车速；循环示意不累计新增OD或通过事件。细览只拆分安全组权重，不能还原真实车辆链；缩放/色彩/大小不改变统计。当前固定样例受控；未来大量批准组超过800时仍需进一步严格绘制预算和窗口化，未声称百万级浏览器负载已测。

地图使用worldSnapshot，区域仅定位、边界与区域查询，完整网络不按选区裁剪。桥隧成员要求匹配归一化的来源way ID（去除方向后缀），无身份对应不借二维碰撞宣称桥隧交通；这类来源范围仍为待核验参考。OD统计分开数据集候选/质检/路由总数与当前查询道路事件/聚合组，车辆去重和观测车速保持不可用。属性均unknown，未混入合成能源。对比、环境和碳卡阻断无依据结果，不复用旧日政策减排。

日期切换最新请求生效，可取消，两个测试日可反复切回，保留选区/时段/视角；无记录日留上一有效快照并说明。新日游标回到时段起点暂停。选回全天演示恢复自己的2026日期和24小时覆盖，不将真实候选日期平移成全天。

直接冷启数据配置页曾复现默认数据尚未激活即点击OD，使任务被初始激活替代。已给新OD入口加与原全天入口一致的active就绪条件，并提示基础数据初始化；未关闭任何已就绪功能。修复后从/datasets直接启动的重复验证已通过，前一失败记录保存在date-stress-before-readiness-fix.json。

## 性能与恢复

离线审计${audit.durationSeconds}秒（报告记录实际范围）；完整路由JSONL处理/输出${routing.batchMilliseconds.toFixed(1)}ms，不含TS打包和图读取。75条中止后恢复到800已实测，与完整路线日志字节一致。审计按批次检查点、路由按输入/参数/路网指纹恢复；不把当前包当百万完整任务。

首屏不加载OD；点击入口后有限Worker求固定样例，结束/取消即终止，日期缓存最多两份。本次Edge ${browser.browser}、1440×900，点击到首个正确安全样例${browser.firstReadyMs.toFixed(1)}ms，单次测量，不是通用保证或冷/热中位数。UI文字按原节流更新，绘制共用原时钟，不创建每点计时器，不每帧重建路网GeoJSON。

## 实际验收

${checks.checks.map(c=>`- ${c.command}：出口${c.exitCode}，${(c.milliseconds/1000).toFixed(2)}秒。`).join('\n')}
- Vitest实际${tests?.[1]||'见日志'}项通过；离线Python合成测试结果见od-import-tool-validation.json。
- 浏览器11项流程通过，pageerror ${browser.errors.length}；1440×900、1366×768、1920×1080均有真实截图。
- 同桶连续三个播放时刻，${browser.displacement.length}个稳定统计符号有位移，像素范围${minimum.toFixed(3)}—${maximum.toFixed(3)}；这不表示每个组都远距离移动，近景与小道路位移尺度不同。
- 暂停2.2秒冻结，拖回同一时刻可复现；缩放/区域/属性/六次有效换日与无记录失败恢复已操作。
- 补测实际Worker消息延迟2600ms及1200ms晚到：最新15日不被旧16日覆盖，取消后可重选16日；分别见date-race-report.json和date-stress-report.json。消息内容未被替换，不修改DOM或业务状态。root补测包含直接/datasets冷启入口。
- 原ZIP与private候选的/@fs请求均403，没有读取响应正文；实际隐私值扫描另见od-release-privacy-scan.json，不作匿名化证明。
- 切回全天演示实际播放，保持四导航与环境/交通Tab。未录视频，使用连续截图与坐标记录，不声称已录制。
- 运行中有OpenFreeMap planet请求中断，部分截图底图仍显示请求中；本轮没有据此宣称完整在线底图验收通过，也没有为截图更改底图结果。切换数据时本地窗口请求可被取消，详见networkFailures。

截图目录screenshots/od-route，完整状态/坐标见browser-report.json。01为数据模式和真实审计汇总；02-moving-0/1/2为连续播放；03为细览；04为选区；05为换日；06为环境阻断；07为两种窗口；08为恢复全天。首轮测试脚本错误地预期旧“无法计算”提示，改为核对实际新阻断文案后全程重跑；没有为通过测试修改页面结果。

## 主要修改文件

tools/od_candidates/*：受控压缩读取、质检、敏感值剥离、恢复与隐私扫描；tools/od-route-offline.ts及web/scripts/od-route-offline.mjs：私有批处理；web/src/od/*：契约、路由、聚合与固定测试；providers/OdRoutePreviewProvider.ts及odPreview.worker.ts：安全独立Provider；traffic/odRouteTraffic.ts及map/TrafficMap.tsx：同钟带权动画；stores/app.ts、contracts/index.ts、Filters、Datasets/OdRouteModePanel、Analysis、Timeline、Workspace：激活与口径；Compare、Scenarios、CarbonBenefitOverlay：缺项阻断；.gitignore与vite.config.ts：私有输入保护。未更换依赖、重建项目或删旧功能。

## 阻塞与材料边界

仍缺完整授权OD明细、代表性说明、核验CRS/停车接入/桥隧层级、可信能源车型资格、中间GPS、历史政策版本及正式披露审核。当前真实可公开组为0，不能为热闹降低门槛或复制OD。老师数据库未连接；没有真实轨迹回放、已核实政策绕行/排放结果或生产发布。

原软著审核稿对应2026-10-20旧快照，本次不静默改写旧证据。当前源码和OD实测功能增补置于copyright_materials/od_update_20261021；正式名称/版本和权属仍待确认，不能把增补称正式可提交材料包。
`;
fs.writeFileSync(path.join(root,'docs/od-route-integration.md'),report);
console.log('Wrote non-sensitive integration report');
