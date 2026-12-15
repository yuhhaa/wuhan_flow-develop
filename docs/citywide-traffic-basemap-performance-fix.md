# 全路网车流、底图与加载性能修复

验收日期：2026-10-19，Asia/Shanghai。开发服务 `http://127.0.0.1:5196/workspace`，本次生产预览 `http://127.0.0.1:4210/workspace?dataset=demo_wuhan_daily_v1`。仅本机运行。

## 检查与实际根因

已阅读 README、依赖清单/锁文件、已有模拟/地图/日期/筛选/测试和相关交付记录。工作区及父级未发现适用 AGENTS.md；`git status` 返回不是 Git 仓库，因此没有可报告的 Git diff/未提交清单。本轮在现有工程增量修改，依赖及锁文件保持原状。

1. **底图永久降级**：原错误处理遇到任意 `sourceId=basemap` 错误，或12秒内所有瓦片未就绪，就删除在线 source 及全部关联图层，之后 `baseFailed` 永久锁定。沙箱浏览器实际记录 `ERR_NETWORK_ACCESS_DENIED`；沙箱外同机六轮已确认原 OpenFreeMap 服务可达。不能据沙箱错误断言服务失效。当前样式没有远程 sprite/glyph/symbol 请求；在线内容为 TileJSON 和视野内 OpenMapTiles 矢量瓦片。
2. **选区被当作活动容器**：地图与右侧共用区域查询快照；实时粒子又通过 `selectedMatcher([position])` 剔除区外位置；道路高亮使用 `clipRoad`/选区 way ID 裁剪。三处叠加导致完整行程只显示区内碎片。未发现以选区 key 重建地图实例的必要设计。
3. **车流稀少与局部循环**：旧全天生成先按区域 OD 组织车辆，随后重复短途配送；默认384辆。点击选区并不是重新生成的根因，但区域化 OD 与绘制裁剪共同限制了活动范围。截图15辆是所选区域及能源条件的去重结果，不能视为全天全局规模。
4. **启动与卡顿**：App 等待 Worker 生成全天基准/政策后才挂载地图；主线程重复读取城市道路，并在 React 挂载时执行全量道路匹配/并行车行道去重。后者本轮离线实测24.26秒，已移出运行时。初版预生成包还存在 Vite 透明 gzip 与压缩字节 SHA 不一致，已修正并增加回归测试。
5. **切页保留增长**：旧路由离开工作台即卸载整张地图。受控 GC 对照把增长定位到地图重复创建路径，已改为首次访问后常驻、隐藏时停止时钟、返回保留相机；没有据此臆测第三方库内部泄漏位置。

## 全局活动、政策、选区与绘制的分离

- `worldSnapshot` 使用时间/能源/车型/模式条件，`regions=[]`。地图读取此快照及当前小时窗口；区域选择不进入车辆生成、生命周期、道路几何或全局查询缓存。
- 原 `snapshot` 保留给右侧所选区域统计。区域无覆盖、零时段与条件零结果在右侧说明，全局地图继续可操作。
- 面统计在统计层计算 Polygon/MultiPolygon 联合交集，保留洞和重叠去重；区内公里/车小时与“命中行程全程公里（含区外、不裁查询时段）”分别显示。展示路线保持完整。道路进入事件继续明确标为非区域进入量，没有冒充进区事件。
- 政策使用既有 `demo-policy-v1-日期-7-19-occupancy` 演示规则，作用于全部车辆的实际经过时刻，与当前选区无关。受限需求走合法有向绕行、已有等待或明确不可行。该规则是未校准的演示假设，不是武汉官方现行政策。
- SD桥隧归属优先依据原始 way ID 及 bridge/tunnel 属性；二维邻近候选不再直接当作确认桥隧交通。
- 视野和 LOD 只控制绘制预算。聚合代表绑定实际同路同向成员，沿连续轨迹插值；粒子尺寸、颜色、高亮、边界样式不参与业务总计。

## 底图与本地资源

`BasemapRecovery` 保留 source/图层，对关键 TileJSON 故障有限两次自动重试，提供“恢复在线底图”。单 tile/非关键错误只报告局部问题；成功内容恢复在线状态。错误 source 的 `isSourceLoaded=true` 不再被误判为真实地图成功。恢复不重建地图或相机。

底图独立于数据生成。OSM 来源道路高亮已离线生成 `citywide-road-glow.geojson`：3,998个有效主要道路显示片段、1,539,844字节；源几何不按政策面裁剪。道路类别/连接仍来自取得的道路资产，在线瓦片不用于猜测路由连接。

本地素材审计：

| 素材 | 实际覆盖 |
| --- | --- |
| 城市道路 | 24,263来源way；bbox 113.9470,30.3145—114.6157,30.9212 |
| 水面 | 4要素，主要为汉口周边长江段 |
| 绿地 | 28要素，主要为汉口 |
| 建筑 | 548要素，主要为汉口；缺高度仍按既有明确示意模式 |

在线底图实际提供城市地表、水系、道路与更广范围近景建筑；本地降级仍缺完整城市水面/绿地/建筑，界面明确称“本地道路参考降级”，没有把它称为完整武汉离线底图。未抓取公共栅格瓦片。OSM派生数据延续 ODbL 署名。

## 合成需求、覆盖与可追溯版本

数据集 `demo_wuhan_daily_v1`，生成器 `daily-v2.0.2-citywide-independent-demand`，seed `20261018`，路网 `osm-acquired-city-network-20261019-v1`。仅使用此前取得的 OSM node ID、完整方向/access标签及可用的80条转向限制；256,236有效有向边，缺少来源连接的组件保持断开。真实可路由范围与在线底图可见范围独立。

默认2,000辆，另保留384辆验收包与用户合法的已保存规模。全日一份全局需求，12个两小时独立出车机会，连续错峰，按时段/道路等级/稳定个体差异变速；独立停留、合法返程。100组有效全局OD包括区外与跨片行程。时段模板是演示分布，未声称复现武汉实际高峰。

2,000辆包：9,746条需求、19,492条去回行程记录、18,154合法完成、1,338模型内不可行记录，780,522活动片段。08:01约482在途，其中354在所有分析区域之外；23:55及23:59:59仍约145/146在途。离线生成330.02秒，含打包374.64秒；新参数仍可能有明显生成成本。

例如 `SYN-DAY-0012-D4:out` 保留相同OD，基准13.170975km、政策16.661701km，等待0；完整有向边序列与合法性证据见 [路线记录](screenshots/citywide-traffic/route-evidence-2000.json)。更完整来源、规则和生成边界见 [模拟资产说明](citywide-simulation-assets.md)。

## 启动、窗口与缓存

默认读取固定摘要目录中的不可变版本：`/demo/daily-v2.0.2-citywide-independent-demand-{384|2000}/independent-windows-v1/manifest.json`。

1. 页面和地图独立出现；读取 manifest 与当前独立窗口。
2. 窗口包含自身所需共享几何、速度关键点、完整跨窗stage和45秒锚点，不依赖完整日索引即可播放。384首窗约0.79MB gzip；2,000首窗约4.02MB。
3. 约200ms后后台读取完整政策索引。此时右侧、图表和时间轴业务指标明确 `null/loading`，不拿首窗充全天，不展示假0值。
4. 索引就绪后在同一可信config对象提交完整统计，不重置地图、相机或时钟。2,000政策索引仍约50.20MB gzip，是完整统计和内存的主要成本。
5. 基准索引按碳卡/对比/环境计算入口显式加载；缺配对时不回落旧版估算。日期切换清除旧日配对展示。

资源内容按解压后的原JSON字节SHA核验，兼容HTTP透明gzip与原始gzip；不接受文件自报来源。资源缓存10条/64MiB、解码日索引2份、窗口3份、预取并发2；请求合并、旧日期/旧窗口结果保护与卸载取消均保留。合成模板换日使用明确的上海时间原点，不平移真实历史记录。

旧试验产物和被替代的整窗包已可恢复地移至 `tmp/citywide-early-packages/`，不再随 public 复制；当前独立清单仍引用的完整日索引保留。默认启动不做全日求路、不静态 import 海量JSON、不重新下载武汉原始道路。

## 实际性能

同机 Windows、Edge155.0.4283.62、headless/D3D11、1440×900、同默认画质，10×回放08:01；每组冷/热各3次，以下中位数。冷为新隔离浏览器上下文，热为该上下文重载；未清空用户浏览器数据。在线底图成功加载的测量分别记录于 JSON；外部TileJSON冷请求约0.27—1.55秒，热缓存约0.001秒，单独保留 ResourceTiming，不将其称为本地CPU时间。

| 版本与规模 | 冷/热首个可播窗口 | 冷/热首次完整统计 | 冷/热页面壳 |
| --- | --- | --- | --- |
| 原交付版384，区域短途需求 | 46.765 / 47.797 s | 46.768 / 47.803 s | 0.227 / 0.156 s |
| 同v2.0.2输入384，浏览器Worker生成 | 18.360 / 17.833 s | 18.363 / 17.834 s | 4.479 / 4.032 s |
| 最终384，独立预生成窗口 | 1.455 / 1.178 s | 3.044 / 2.725 s | 0.632 / 0.427 s |
| 最终2,000，独立预生成窗口 | 1.462 / 1.548 s | 7.412 / 7.478 s | 0.580 / 0.320 s |

原交付版需求/道路/生产构建与新版不同，第一行仅是现场基线，不能当作相同工作量的纯优化倍率。第二行使用同一v2.0.2输入，控制差异为禁用预生成目录以走原Worker路径；这才用于同规模加载路径比较。各测量保留实际车辆数，没有拿384成绩冒充2,000。

2,000个体仍只绘制视野内有预算的代表：本轮三帧222/224/225个头部，视野活动权重636/636/638（包含停留），其中155个共同ID产生>0.1px位移。全局在途482和绘制头数是不同指标，统计没有乘显示权重。能源/车型/模式本次均全选。

最终MapLibre `render`提交事件频率：384冷/热中位约117.5/118.8次每秒；2,000约62.6/60.6次每秒，六次范围38.6—67.4。它是无头浏览器地图提交频率，不是物理显示器呈现FPS认证；旧脚本只有RAF的记录不用于宣称GPU帧率。部分早期实验在暂停后统计render得到0，已修脚本并重测，旧0不解释成播放冻结。测试期间存在独立验收浏览器任务，不将成绩承诺为任意演示设备保证值。

2,000选区反馈含实际控件操作：本轮约0.49—1.25秒，未全部达到1秒目标。2,000完整日索引解码/配对仍有CPU及内存压力，短测堆曾约2.24GB；不能声称低内存或长期压力认证。

原始结果：[最终384](screenshots/citywide-fix/after-384.json)、[最终2000](screenshots/citywide-fix/independent-2000.json)、[同输入Worker](screenshots/citywide-fix/same-input-worker-384.json)、[原版](screenshots/citywide-fix/before-384-network.json)。

## 业务、稳定性与截图

已实际完成：主动10×、08:01/08:01:30/08:02连续位置记录；暂停冻结；选三阳/东湖/澳门不改全局查询和时刻；同一允许车辆在边界两侧保持ID；五次日期修改及快速A/B/C；上海原点一致；最后五分钟播放；1920×1080、1440×900、1366×768；关闭专题保留完整在线底图。2,000业务脚本0页面错误，记录见 [业务验收JSON](screenshots/citywide-fix-2000/business-acceptance.json)。本轮日期自动化通过原生input事件操作，没有声称逐次操作了系统日历弹窗。

独立性实验真实阻断完整政策索引，384在08:01主动播放，59个共同代表中22个位移>0.1px、最大57px；释放索引后同一配置/时钟补齐统计。见 [独立回放验收](independent-window-replay-validation.md)。

最新384普通使用十分钟：600.005秒、41次采样、九次切页、0页面错误/窗口失败；同一Map、1canvas、7source、27layer、稳态4时钟监听；缓存守限。原始堆峰715.21MB、末238.97MB，期间自然回收。修复前后显式GC对照与路由/相机证据见 [生命周期复核](workspace-lifecycle-validation.md)。这些结果不替代2,000长时测试。

截图均来自本次实际网站；未录制视频，以真实连续截图和位移记录交付：

- [完整在线城市与2000符号](screenshots/citywide-fix/independent-2000.png)
- [连续时刻一](screenshots/citywide-fix-2000/citywide-moving-0.png)、[二](screenshots/citywide-fix-2000/citywide-moving-1.png)、[三](screenshots/citywide-fix-2000/citywide-moving-2.png)
- [选三阳仍保留全路网](screenshots/citywide-fix-2000/sanyang-selected-citywide.png)
- [稳定车辆穿区](screenshots/citywide-fix-2000/crossing-1.png)
- [日期与时间轴](screenshots/citywide-fix-2000/repeated-date-and-timeline.png)
- [关闭专题后的基础地图](screenshots/citywide-fix/base-without-thematic-layers.png)
- [合法配对比较](screenshots/citywide-traffic/lazy-pair/paired-comparison.png)
- [生产包操作](screenshots/citywide-fix/production-smoke.png)

## 文件与命令

核心修改：`App.tsx`、`Workspace.tsx`；`stores/app.ts`；`TrafficMap.tsx`、`BasemapRecovery.ts`、`style.ts`、`geography.ts`；`regionActivity.ts`、`Analysis.tsx`；`VehicleInstancePool.ts`、`DemoOdDataProvider.ts`、`DemoDatasetSwitch.tsx`；`daily.ts`、`policy.ts`、`store.ts`、`prebuiltCodec.ts`、`prebuiltReplay.ts`、`resourceCache.ts`、`prebuiltCatalog.json`；Timeline/Filters/碳卡/对比/情景仅作统计pending、按需配对及既有入口兼容，不扩展页面业务。相关契约、回归测试及离线/浏览器脚本一并更新。

```powershell
cd web
npm run typecheck
npm run lint
npm test
npm run build
node scripts/check-dist.mjs
node scripts/citywide-acceptance.mjs --fleet=2000
node scripts/citywide-acceptance.mjs --performance --url=http://127.0.0.1:5196 --label=independent-2000 --fleet=2000
node scripts/citywide-production-smoke.mjs
```

最终实际结果：typecheck、lint通过；29文件155测试通过；build通过；`check-dist`138文件通过；生产预览默认2,000首窗、24:00上限、主动播放、四导航往返均通过，无页面错误。保留依赖注释与主JS约2.88MB的大chunk提示。

## 尚未充分验证或受阻

- 2,000辆普通十分钟及更久的CPU/GPU/内存稳定性未执行；已执行的十分钟为384。现场目标设备、125%缩放本轮未重新全套验收。
- 完整日统计仍需较大索引；按需加载基准后内存与计算峰值还需继续压缩。自定义2,000新情景仍可能离线级慢，未宣称秒算。
- 完整离线城市地表、水面、绿地、建筑包缺失；离线降级覆盖不足处有真实限制。外网不可达时不能保证完整城市底图。
- 路网只代表已取得节点/标签/限制覆盖，缺失连接不等于现实不可达；官方精确政策GIS、货车完整通行/转向核验及真实交通校准仍缺。
- 排放仅既有明确参数的合成运营能源CO₂估算；真实排放/扩散/健康模型、生产数据库和授权真实数据未接入。
- 2,000选区反馈并非每次<1秒；主JS拆包、后台完整索引计算及更大规模内存是后续性能事项。

真实轨迹发布阻断和摘要白名单继续生效；所有车辆为 `SYN-` 合成身份。未写入研究原表、未接生产数据库、未向公网部署。
