# WUHAN FLOW：主要道路、俯瞰投影与合成往返演示

**2026-09-29 后续修复**：用户确认旧数据均为随机演示，已合并为一个默认连续车流入口（48 辆 / 6 组 OD），并实测增强主路发光的可见性。后续实现与验收见 [可见主路辉光与统一连续车流](visible-roads-continuous-demo.md)。本文的 12 辆入口、6 m 粒子及独立切换说明作为历史记录保留。

日期：2026-09-27。工作区 `D:\school\前端2`，项目 `web/`。本轮为局部增量更新，没有连接生产库、上传轨迹、引入论文调度算法或部署到公网。

## 工程检查与修改边界

- 根目录及 `web/` 均没有 `.git`；`git status` 返回 not a git repository。检查了目录层级及工程内的 AGENTS.md，未发现适用文件。不能提供 Git diff/提交记录，也没有执行回滚。
- 修改前将 `web/src`、`web/tests`、README 保存到本机临时目录 `C:\Users\11098\AppData\Local\Temp\wuhan-before-aerial-20260927-130243`，原有实现与用户文件通过增量修改保留。
- 实际读取了 README、Provider/发布验证、Zustand、单一播放时钟、MapLibre/deck 图层、相机、道路活动与碳估算实现。
- 锁定版本仍是 MapLibre GL JS **6.10.0**、deck.gl **9.4.0**。依赖及锁文件未更换；核对安装包的 interleaved overlay 和图层类型定义。仍使用 OpenFreeMap，不换地图服务。
- `/scenarios` 源文件、两个 Tab、接口、四项导航保留。导入包、旧演示 A/B、数据配置和旧聚合事件语义保留。

## 根因与显示修正

原 Scatterplot 核心使用 `radiusUnits: pixels`，2–10 px 半径上下限；光晕也使用固定像素。Trips 尾宽有 1.2 px 保底。这使粒子像贴在屏幕上。道路辉光仅依据查询/桶活动，没有网络功能分级；context 层还在没有当前桶活动时保留亮度。

现在 `ParticleScalePolicy` 使用 **6 m 演示符号半径 × 显示比例**，范围 0.5×–3×、默认 1×。这是可辨认的地理符号，不是真实车身尺寸。核心、描边、光晕和尾宽使用 meters；最小像素为 0，核心仅在极近距离设 32 px 半径上限。平行地面的圆点随俯仰自然产生透视。没有额外乘 `2^zoom` 或设备像素比，没有 CSS 缩放地图。UI 尺寸维持屏幕单位。

尾迹来自最近若干回放秒的 timestamp 路径，默认 5 秒。点头和尾迹共用相同 sampled waypoint-time 位置表。未抬升粒子到楼顶，保留深度比较、建筑遮挡与现有地理裁剪。

`RoadHierarchyPolicy` 将 highway、OpenMapTiles 的 subclass/class、明确 reviewed 的 roadLevel 分开映射，不依据线宽、长度、路名、桥隧猜类别。当前 419 条来源道路中：primary 27、primary_link 6、secondary 25、secondary_link 3、tertiary 60、tertiary_link 2、residential 81、living_street 139、service 74、unclassified 2。缺字段为 unknown；unclassified 是有效类别，不是缺失。

按本轮最新纠正，专题亮灯集合是“查询中已验证来源几何 ∩ 允许类别 ∩ 缩放层级”，再应用用户亮灯方式；**移除当前时间桶活动门槛**。这是查询相关道路结构，不能解读为瞬时车流或拥堵。四个子层（context、halo、band、core）使用同一门控：

| 设置/尺度 | 行为 |
|---|---|
| 道路亮灯方式 | 关闭 / 手动常亮 / 仅播放时亮，默认关闭 |
| 主要道路（默认） | motorway、trunk、primary；本片区实际主类为 primary |
| 主要及次要道路 | secondary 在 zoom 14–15.5 连续淡入，强度为主路的一半 |
| 主走廊连接线 | 仅合成行程有节点连接证据、实际经过的 major link；zoom 14.5–16 淡入 |
| 远景 | 主骨架低强度、窄线，细碎文字继续使用已有标签阈值 |
| 小路/unknown | 普通底图与统计保留，不进入默认辉光 |
| 选中单车 | 仅解释该车当前路段的细线，可包含小路；不是全网高亮，也不是未来尾迹 |

线宽使用集中 zoom 表达式，缩放过程中连续变化。未重新计算 query_id、归一化最大值或统计。统计桶单位仍为五分钟，但结构道路不再使用其计数控制颜色或透明度。粒子四种着色不控制道路图层的主题、加载或显隐。

显示设置迁移为 `visualVersion: 4`：旧 px 设置一次迁移到 1×，不会把 8 px 当成 8 m；保留原道路开关、颜色、权重、碳卡开关及位置。后续保存保留用户比例。

## 同一相机与鼠标

实际已有 MapLibre `dragRotate`、`pitchWithRotate` 配置，原生右键和 Ctrl 手势可以工作；本轮明确启用原生 dragPan、scrollZoom、dragRotate，俯仰限制 0–60°，补充可关闭提示。只在地图 canvas 局部阻止 contextmenu。interleaved deck 共享 MapLibre canvas 和相机，未创建第二相机。

角度面板、回正北与手势继续双向同步；MapLibre 为真值，UI 快照不回写相机。播放 tick、样式和查询更新不触发 fitBounds；主动“总览/细览/区域定位/切数据”仍有定位功能。浏览器验收等待旋转惯性结束再比较相机，不将正常惯性误判为播放抢相机。

## 独立合成行程

入口：地图工作台 → 显示设置 → **独立演示数据集 → 往返行程演示（合成）**；也可从数据集入口显式生成。支持取消。生成成功后切换 URL/Provider/统计并关闭设置，初始暂停在 0 秒。可从同处切回原演示 A；B/导入包继续通过数据配置恢复。

- dataset_id：`demo_wuhan_od_cycles_v1`。
- 默认 data_version：`od-v1-seed-20260927-envelope-5m-window-1800`。
- 12 辆固定合成车辆、3 组 OD、seed 20260927、有限 1800 秒覆盖。运行时来源身份由内部生成配置的 WeakSet 验证，不凭名字启用信任。导入数据不能自称 OD 演示获得此能力。
- 生成在 Vite Worker 中完成；取消/卸载终止 Worker，提交前核对原配置，Provider 原有请求版本/AbortController 阻止旧查询覆盖。
- 每车固定 ID、seed、0.82–1.18 速度因子、两端节点、分别计算的去回路线，以及重复衔接的阶段表。
- 起点停留 10–40 回放秒、终点停留 60–180 回放秒。这是演示参数，不是实测装卸时长。使用统一播放时钟与倍速，没有停车 setTimeout。
- 生命周期为起点待发 → 去程 → 终点停留 → 回程 → 起点再次停留。`stateAt(vehicle, simTime)` 纯函数，二分定位阶段；头部 ID 不随道路片段更换。**全体通过筛选的点同时参与**，选中只用于可选状态详情。停留尾迹消退而头部保留；按最新纠正移除地图停留文字，共址点不横向挪动伪造队列。
- 暂停、任意 seek 和不同帧率得到相同状态。全局不取模，不会一起传送。时间末尾暂停在最后一帧；明确点击“重新演示”才回到起点。旧数据集保留循环能力。

### 路网与回程依据

`prepare-demo-network.mjs` 只读取已取得的 `tools/geo-source/osm-source.osm`，产生精简本地 `public/geo/demo-network.json`。没有联网补路。使用 OSM 节点 ID 连接道路，坐标完全匹配已加载 419 条道路；得到 2417 个来源节点、3995 条可用有向 primitive。单纯平面交叉不建立连接。

遵守显式 oneway=yes/1/true、-1、no/0/false；对已确认 OSM 来源的缺省方向，按 OSM 常规规则解释，roundabout/motorway 为单向。未知方向值、条件限制、禁用机动车/货车/私人等属性保守排除。禁止算法内部立即 U-turn。node-via 的 no/only 转向关系可处理；不支持的关系排除涉及道路而不是忽略。

**原始片区文件有 0 条转向限制关系。** 这表示资料覆盖不足，不能据此宣称现实道路均可自由转向，也不构成真实货车通行许可。当前演示只验证所加载网络的连接和方向，没有新增现实交通限制模型。源 SHA-256：`bd97a5954d3b75a7fd4f9c65ceb7873e626a753b5a86439f76a66d4c80816877`。

边状态 Dijkstra 分别寻找 O→D、D→O；不使用 reverse(coordinates) 伪造单行道回程。默认选点过程排除了 4 个不满足完整往返/长度/空间约束的候选。路网不足以找到三组时显式失败，不填假线路。

例如 SYN-OD-01 去程经过 `osm-177634328 → osm-1525361212 → osm-178329464 → osm-177634331`；回程经过 `osm-128479428 → osm-1525361213 → osm-177782758 → osm-177782760 → osm-177782717 → osm-177782714 → osm-177612002 → osm-177634328`。全部逐弧核验，方向约束测试覆盖。

起终点是现有道路节点，标签仅称“演示停留点”，不是停车场、企业或仓库。原始桥隧没有完整三维高程，本轮没有构建桥隧高程模型。

### 速度与连续性

道路类别只用于演示基础速度（不是法定限速），乘稳定单车因子；返程允许不同的小幅倍率。按累计地理距离每 5 m 及原始节点建立速度约束，前后扫描施加起步 0.8 m/s²、减速 1.0 m/s² 包络。仅完整去/回行程两端降至 0，不在每个路段或数字化顶点停车。

转弯依据前后 25 m 弦的夹角，过滤微小数字化折点。相邻包络点间按恒加速度解析积分得到时间，不按顶点数量推进。Trips 线性插值表进一步按 0.2 秒加密，并保留全部原始道路节点和时间锚点；头部也从同一表插值。相同 seed 可复现，不使用逐帧随机数。数值检查比较 5 m 与 2.5 m 分辨率；具体结果见测试记录。

当前运行模式筛选沿用两个合成语义：Idle 为停留片段，Cruise 为运行片段（内部含起步、减速与转弯），不声称真实发动机工况、红绿灯、跟驰或换道。当前单车速度显示取同一包络的瞬时值。

## 统计与碳口径

| 指标 | 新数据定义 |
|---|---|
| 车辆数 | 查询内去重 vehicle ID，同车多趟不重复 |
| 有向行程数 | 与查询相交的独立 trip_id，去、回各算一趟，含跨窗未完成行程 |
| 道路通过事件 | 一次连续进入来源有向道路的事件，event_time 为该段进入时刻，半开区间 `[start,end)` |
| 五分钟趋势 | 上述事件归桶，不按动画帧累计 |
| 平均运行速度 | 查询裁剪后的运行总距离 / 运行总时间，排除停留时间 |
| 当前在途/停留 | 从查询允许的 segment ID 与 stateAt 求得，分别显示，不改变时段合计 |
| 区域 | 沿用实际几何相交分配；停留点也按自身几何核验，不按整条来源路推测 |
| 碳估算 | 同一新查询裁剪后的移动公里数，沿用原演示配对系数；不增加无依据的怠速能耗 |

默认全覆盖得到 12 辆、76 段有向行程、602 个运行/停留片段、525 次道路事件；108.1767 km 总移动距离，71.4940 km 有已知能源与车型可进入配对估算。4 辆未知能源保留在车数/通过量中，排除碳配对，结果明确为 partial。

全燃油假设基准 42.8964 kg CO₂，合成能源组合 17.6020 kg，差额 25.2944 kg（卡片约 25.3 kg）。不是现实减排成效；不搬用旧 A 约 1.18 t 的总量。改变镜头、道路层级、粒子比例、辉光和播放帧数不改变此结果。左右相邻查询窗事件不重叠，距离/碳合计可相加。

## 修改文件

- 显示策略：`web/src/map/RoadHierarchyPolicy.ts`、`ParticleScalePolicy.ts`、`CameraGestureController.ts`。
- 地图接入：`TrafficMap.tsx`、`RoadGlowLayer.ts`、`map-controls.css`；`traffic/roadActivity.ts` 验证加密路径仍落在原始道路 primitive，拒绝转弯跨弦；`traffic/engine.ts` 位置查找改为二分。
- 新演示：`web/src/demo/DemoOdSchedule.ts`、`DemoOdDataProvider.ts`、`DemoTripStatsAdapter.ts`、`schedule.worker.ts`、`DemoDatasetSwitch.tsx`、`DemoJourneyReadout.tsx`。
- 现有结构接入：contracts、datasets/configuration、stores/app、stores/displaySettings、components/Settings、App/Workspace、Filters、Timeline、Analysis。
- 来源生成：`web/scripts/prepare-demo-network.mjs` 与生成的 `web/public/geo/demo-network.json`。
- 验证：`web/tests/od-demo.test.ts`、旧 displayControls 测试的世界尺度迁移、`web/scripts/aerial-od-check.mjs`、`aerial-od-production-check.mjs`。旧 config/region 浏览器脚本只增加可选证据输出目录，避免覆盖上一轮记录。

## 首次升级验收记录（本次纠正复测见文末）

详尽机器结果与截图位于 `docs/screenshots/aerial-od/`。

| 检查 | 实际结果 |
|---|---|
| `npm run typecheck` | 通过 |
| `npm run lint` | 通过 |
| `npm test` | 6 个文件、56 项通过；含阶段/片段边界、停留速度 0、单行/转向约束、不可达路径、seed、帧率、分桶边界、碳合计可加性、未知覆盖不得伪报 0、旧设置迁移 |
| `node --test ../tools/csv-diagnostic.test.mjs` | 3 项通过；仅合成测试输入 |
| `npm run build` | 通过；保留原有大 bundle 提示和第三方 zod 注释提示，没有新增依赖或整站拆分 |
| `node scripts/check-dist.mjs` | 通过，26 个文件；MapLibre Worker 打包，受控工具不进入客户包 |
| `node scripts/aerial-od-check.mjs` | 8 组浏览器检查全部通过，0 个页面/渲染错误 |
| 旧 `config-acceptance.mjs` | 12 项通过；A/B 导入/校验/切换/筛选/属性冲突/循环/环境页/地理失败回退，0 错误 |
| 旧 `region-config-acceptance.mjs` | 4 项通过；区域空间关联、刷新恢复、配置移除保护、旧报告失效，0 错误 |
| `node scripts/aerial-od-production-check.mjs` | 本机 4173 最新 dist HTML 与磁盘一致；实际加载打包后的行程 Worker，12 辆/525 事件/25.3 kg，新演示播放暂停通过；1440/1366 截图；不带开发检查引用；5 个缩放瓦片请求延迟 4 秒跨过启动超时，在线底图仍保留 |

开发服务为本工程 5180，生产预览为本工程 4173，均仅监听本机。浏览器为 Edge 154.0.4258.37，Windows，AMD Ryzen 7 8845H / Radeon 780M，ANGLE D3D11，Node 24.16.0。没有使用旧 5173 页面冒充新构建。

完整浏览器检查包括 1440×900、1366×768 和隔离 Edge 临时配置中的原生 125%（DPR 1.25，CSS 可视区域约 1066×537）。125% 用 CDP 的原生整视口截图，避免 Playwright 普通截图的缩放裁切；人工查看了最终图片。窗口无水平溢出，碳卡处于时间轴上方、控件可读；小窗口提示不会压住总览/细览按钮。

暂停于同一回放 **120 秒**，固定中心，实际相机投影得到核心直径：zoom 13.5 为 **2.063 px**，zoom 15 为 **5.836 px**，zoom 16.5 为 **16.506 px**。这是实际 MapLibre 投影测量而非图片像素分割。另记录连续 900 ms 缩放的 **109 帧**，MapLibre 与 deck 投影坐标最大差约 **1.91×10⁻⁸ px**；实际滚轮也能缩放，地图运动期间未等到 zoomend 才同步。

真正执行了右键横拖、右键竖拖、Ctrl 拖动、多次跨越 360°，俯仰保持 0–60°。等待原生惯性结束后播放/暂停，相机中心、zoom、bearing、pitch 不变。辉光四层共用类别与缩放表达式（最新纠正已移除活动门槛）；显示项调整前后 query_id 和完整统计相等，碳值不变。

在正式演示 **20×** 倍速下实际连续播放约 32 秒，未在生命周期测试中 seek，采集 **276 次画面对应状态**，覆盖回放约 1.498–644.210 秒。SYN-OD-01/02/03 均完整经历起点停留、去程、终点停留、回程、回到起点；所有采样中三个头部都存在。01 在约 555.740 秒回到起点，02 约 609.689 秒，03 约 640.703 秒。分阶段实际截图不是把五个静态状态冒充连续播放。此轮交付使用逐阶段截图，没有另附录像。

播放阶段记录 **3884 个 RAF 间隔**，平均 **8.334 ms**、P95 **8.400 ms**，未观察到 >50 ms 的 long task。这是本机调度间隔实测，不等于通用设备或大型数据集的 GPU 帧率保证。默认生成数据有 **602 个片段、109249 个位置锚点**；测试进程本次生成约 **106 ms**。3 组去/回路径的 5 m 与 2.5 m 包络检查，最大时长相对差 **0.340%**；相同道路上的单车速度确有稳定差异。

最初沙箱请求在线地图有 `ERR_NETWORK_ACCESS_DENIED`，在获准的浏览器运行中复核正常。生产复查另发现原有的 12 秒启动超时守卫在底图已经成功载入后仍执行：后续变焦恰好在加载瓦片时，会被误判为首次加载失败并移除底图。现以首次 content/idle 完成标记限定启动超时；真正的首次加载失败和资源错误仍保留降级提示。生产脚本将后续缩放瓦片延迟 4 秒、跨过 12 秒期限验证这一修复，详见 `production-report.json`。没有更换地图服务或伪造在线状态。

### 可检查证据

- [浏览器完整记录](screenshots/aerial-od/browser-report.json)、[行程/统计/收敛记录](screenshots/aerial-od/schedule-report.json)、[生产构建记录](screenshots/aerial-od/production-report.json)。
- 同时刻：[远景](screenshots/aerial-od/far-same-time-120s.png)、[中景](screenshots/aerial-od/medium-same-time-120s.png)、[近景](screenshots/aerial-od/near-same-time-120s.png)。
- 连续行程：[起点停留](screenshots/aerial-od/cycle-01-origin-dwell.png) → [去程](screenshots/aerial-od/cycle-02-outbound.png) → [终点停留](screenshots/aerial-od/cycle-03-destination_dwell.png) → [回程](screenshots/aerial-od/cycle-04-inbound.png) → [回到起点](screenshots/aerial-od/cycle-05-origin_dwell.png)。
- [真实鼠标转角](screenshots/aerial-od/actual-mouse-pitch-rotation.png)、[原生 125%](screenshots/aerial-od/native-125.png)、[125% 区域弹层](screenshots/aerial-od/native-125-region.png)、[125% 设置](screenshots/aerial-od/native-125-settings.png)。
- [生产俯瞰 1440](screenshots/aerial-od/production-aerial-1440.png)、[生产 1366](screenshots/aerial-od/production-aerial-1366.png)。
- 旧流程证据分别保存在 `regression-config/`、`regression-regions/` 子目录，没有覆盖原 refinement 记录。

未执行真实轨迹回放验收、微观仿真或调度优化验证、大规模压力认证和公开部署，这些均不在本轮已获准范围内。

上一轮 `particle-*-check` 脚本中的固定像素断言不适用于本轮世界尺度要求，没有将旧 8 px 验收结果冒充新结果；显示单测已迁移，浏览器证据使用新的 aerial-od 脚本。

## 仍有的限制

- 本地 OSM 提取不是完整交通管制数据，没有实测车道、停车设施、桥隧高程、信号控制或真实货车权限；不能称为真实车队或微观交通仿真。
- 仅验证 12 辆小规模可靠行程；未开展大车队压力认证，不提供无限播放或持续分窗统计。
- 无获准真实轨迹样本；真实源继续 blocked，未用真实样本作在线验收。
- 原研究区域许可/边界仍待核验。网络不可用时仍使用原本地降级底图，并明确显示降级。
- 新演示当前为会话内 Worker 生成，可按同 seed 重建；刷新后需显式进入/生成，不把 URL 当作数据发布授权。

## 最新纠正：全体并行与道路独立高亮（2026-09-27 14:39 复测）

本节覆盖旧版“道路必须有当前桶活动才亮”和“粒子按通过量着色才有道路主题”的行为。道路是当前查询相关结构，手动常亮允许零桶通过量；它不是活动或拥堵指标。

### 根因与实际修改

- `RoadGlowLayer.ts` 原先接收完整 DisplayStyle，按 `colorBy` 在流量渐变与中性道路之间切换；`RoadHierarchyPolicy.ts` 又将四个子层透明度绑定到 `feature-state.count > 0`。现在画笔只接收道路专用的 `RoadGlowStyle`，颜色由独立道路主题决定，透明度只依赖道路亮度、不透明度、类别、zoom；彻底移除粒子着色与桶计数输入。桶统计仍照原事件计算，不控制结构辉光。
- `TrafficMap.tsx` 道路画笔 effect 仅订阅道路字段与亮灯状态，切换粒子颜色不卸载 source、不上传新几何。旧聚合模式原先按 volume 切换 `volumeFlows` 合并分组，导致换色时点数量与位置变化；现在所有颜色沿用同一能源/类别/方向分组，颜色不参与几何 memo 依赖，代表权重和统计定义不变。
- 删除地图 `demo-dwell-counts` TextLayer 及其逐帧分组，停留时不在点上显示文字。头部继续独立绘制，面板只保留在途/停留总数及用户主动选点后的详情。`DemoJourneyReadout.tsx` 默认提示“全体并行 · 可选查看单点”，`Settings.tsx` 将误导的“往返单车”改为“多点往返”。没有增加自动跟随相机。
- `displaySettings.ts` 增加独立 `roadOpacity`，默认 1、范围 0.1–1；已有 glowIntensity 明确标为道路辉光亮度，原道路配色/线宽/开关保留。旧 v4 设置缺失此新字段时只补默认值，保留用户粒子比例和其他偏好，没有清空存储。
- 新增 `tests/road-decoupling.test.ts`，补充 `glow-emissions.test.ts` 的无事件有效几何测试；更新 `aerial-od-check.mjs` 的旧活动门槛断言；新增完整浏览器脚本 `scripts/multi-point-road-decoupling-check.mjs`。README 同步修改语义。旧 `road-glow-check.mjs` 使用旧控件名及“中性道路”预期，属于历史脚本，本次使用新矩阵脚本替代，未声称旧脚本通过。

本次是显示纠正，**没有重新生成或改变行程算法、seed、路径或时刻表版本**：仍为 `demo_wuhan_od_cycles_v1` / `od-v1-seed-20260927-envelope-5m-window-1800`。12 辆共享 3 组有依据的 OD 走廊，每辆独立时刻表，任何时候全部符合筛选的点都参与统一时钟。多个车辆允许同址停留，没有挪点伪造队列。旧演示与导入/真实数据没有获得虚构回程。

### 全部颜色与开关矩阵

自动从工程的着色 select 枚举了全部 **4 种**（volume、energy、speed、operation），逐项操作真实 UI；道路主题固定青蓝，亮度 0.8、不透明度 0.8、线宽 0.9，暂停/播放均固定在同一回放 300 秒比较。此显示矩阵专门将测试时钟 speed 设为 0 来隔离播放状态；随后的生命周期恢复 UI 正式 20×，连续推进。

| 粒子着色 | 关闭：暂停/播放 | 手动常亮：暂停/播放 | 仅播放亮：暂停/播放 |
|---|---|---|---|
| 桶通过量 | 不亮 / 不亮 | 亮 / 亮 | 不亮 / 亮 |
| 能源 | 不亮 / 不亮 | 亮 / 亮 | 不亮 / 亮 |
| 速度 | 不亮 / 不亮 | 亮 / 亮 | 不亮 / 亮 |
| 运行模式 | 不亮 / 不亮 | 亮 / 亮 | 不亮 / 亮 |

**24/24 通过**：context/halo/band/core 全部显隐一致；各模式的颜色、透明度与线宽表达式完全相同；道路 source 与行程表对象未更换，几何集合不变。逐项比较所有头部 ID、位置、速度、运行状态、query_id、数据版本、完整统计、碳卡内容及相机，均相等。没有停留文字图层，也没有默认解释路线。

另通过真实 Provider 查询回放 **126.970273–127.970273 秒**：12 个已核验几何段（含 primary）、4 条有向 edge，事件数/桶通过量/maximum 都为 **0**。四个道路层仍手动常亮，未伪造通过事件或道路。旧聚合另验证了暂停时 1,021 个点在 volume → energy → volume 后逐点 ID/位置/数量不变，统计、碳值和相机也不变。

### 全体多点连续播放证据

不选择任何车辆、没有 seek、没有自动跟随相机，使用正常演示 **20×** 连续运行 **38.554 秒墙钟时间**。采集 **208 组**画面状态，覆盖回放 **2.836–767.216 秒**，每组都包含全部 **12 个头部**。

SYN-OD-01 至 SYN-OD-12 **每一个**均依次完成 `origin_dwell → outbound → destination_dwell → inbound → origin_dwell`；部分已进入下一趟，回到起点的时间不同。截图记录了去程、回程、停留同时存在（示例画面在途 8、停留 4），没有串行演示或集体重置。测试期间相机与时段统计保持不变；暂停后全体位置不变，拖回 300 秒精确复现矩阵中的每个位置和状态。

- [完整矩阵、逐点时序、运行环境](screenshots/multi-point-road-decoupling/report.json)
- [未选点初始暂停](screenshots/multi-point-road-decoupling/all-points-initial-paused.png)、[同屏去程/回程/停留](screenshots/multi-point-road-decoupling/parallel-mixed-outbound-inbound-dwell.png)
- 连续播放截图：[起点](screenshots/multi-point-road-decoupling/parallel-cycle-01-origin.png) → [出发](screenshots/multi-point-road-decoupling/parallel-cycle-02-outbound.png) → [终点停留](screenshots/multi-point-road-decoupling/parallel-cycle-03-destination_dwell.png) → [回程](screenshots/multi-point-road-decoupling/parallel-cycle-04-inbound.png) → [回到起点](screenshots/multi-point-road-decoupling/parallel-cycle-05-origin_dwell.png)
- 同一 300 秒：[能源](screenshots/multi-point-road-decoupling/color-energy-manual-paused-300s.png)、[速度](screenshots/multi-point-road-decoupling/color-speed-manual-paused-300s.png)、[运行模式](screenshots/multi-point-road-decoupling/color-operation-manual-paused-300s.png)、[桶通过量](screenshots/multi-point-road-decoupling/color-volume-manual-paused-300s.png)
- [零通过事件仍可手动常亮](screenshots/multi-point-road-decoupling/manual-zero-events-real-query.png)

### 本次检查结果与边界

`typecheck`、`lint`、`test`（**7 文件 / 60 项**）、`build` 和 `check-dist` 全通过。构建仍有既有包体积及第三方 zod 注释警告，不影响成功。新浏览器脚本 5 组检查通过、页面错误 0；原 aerial 脚本 8 组回归通过，覆盖右键/Ctrl 实际拖动、缩放、末帧暂停、卡片恢复、区域弹层、环境两个 Tab、数据配置、旧演示切回和 1440×900 / 1366×768 / 原生 125%。

同一 120 秒的远/中/近粒子投影直径仍为 2.063 / 5.836 / 16.506 px。当前回归记录 3,867 个 RAF 间隔，均值 8.334 ms、P95 8.4 ms，无 >50 ms long task；环境仍为 Edge 154、Windows、AMD 8845H/780M、ANGLE D3D11，不据此承诺大规模 GPU 性能。

在线底图首次检查有加载超时，既有本地降级可正常运行；单独重试后最新 4173 生产构建在线通过（HTML 匹配磁盘，Worker 确认加载，2 个缩放瓦片延迟 4 秒仍保留在线底图）。最终多点矩阵及连续行程在在线 OpenFreeMap 底图完成；同脚本的旧聚合先行检查处于本地降级。记录中如实保留两种状态与失败尝试，不把降级截图称为在线。期间一次脚本格式化触发 Vite 全页刷新，中断了一次测试，停止修改测试文件后重跑通过；不是播放自身重置。

本次未重跑旧 config/region 全套独立脚本和 CSV 工具测试（首次升级已执行）；aerial 回归已实际覆盖对应页面基本流程。没有真实样本可用于真实回放验收，没有改变 `/scenarios` 源码或接口，没有扩大演示车辆规模或公开部署。
