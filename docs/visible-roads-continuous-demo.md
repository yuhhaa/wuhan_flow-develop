# 可见主路辉光与统一连续车流

2026-09-29，工程 `D:\school\前端2\web`。增量修改，无生产数据、无公开部署。读取了 README、图层、Provider、播放时钟、相机、统计和旧验收实现；未发现适用 AGENTS.md，工作区仍无 Git 仓库，不能提供 Git diff，没有执行整仓回滚。

## 两个问题的实际根因

道路使用 MapLibre GeoJSON source `query-road-glow`，由 context / halo / band / core 四个 line layer 叠加，放在基础道路之上、建筑之下。图层存在、visibility 和控件绑定也正常，粒子着色解耦已实现。真正的视觉问题是原核心近景基准仅 1.1 px，zoom 曲线以 `/64` 外推远景，zoom 13.5 约 0.19 px；外光晕透明度仅 0.14，而底图大路为较亮的 `#526579`。因此“状态为亮”不等于画面明显发光。

车辆问题来自入口：原默认 `demo_wuhan_v1` 仍使用 75 秒左右的独立路段/聚合粒子，`start <= time < end` 直接决定显隐。它不是完整车辆生命周期；上一轮的连续往返仅存在于另一设置入口。原 OD 渲染又每帧构造头部对象，虽 ID 稳定，却没有真正复用车辆实例。此次用户进一步明确旧数据全为随机演示，授权统一入口，故不再要求用户自己寻找正确数据版本。

## 修复方式与设置

### 道路真正可见

- 保留四层架构及建筑正常遮挡。亮芯基准从 1.1 提升到 2.6 px，光带 6 px、柔光 14 px；对应透明度 0.98 / 0.65 / 0.4，再乘独立亮度与不透明度。柔光 blur 为 4，光带为 1。
- 宽度采用连续 zoom 曲线，在 zoom 13 为基准的 0.38 倍，zoom 15 为 0.72 倍，zoom 16 为 1 倍，zoom 18 为 2 倍；远景也有可读亮芯，近景自然变粗，未将正常 zoom 锁成恒定像素宽度。
- 基础主路局部调暗至 `#304657`，不换地图服务。关灯时基础道路完整保留。
- 默认 major 包含 motorway / trunk / primary；secondary 在 zoom 13–15 渐入至 0.4 权重，主次干道范围提升至 0.7。小路、未知类别不亮。连接线仍要求已有路径连接证据，不凭空补路。
- 道路主题、亮度、透明度、线宽继续独立保存；手动常亮不要求当前桶通过量大于 0。保留关闭 / 手动常亮 / 仅播放时亮，默认关闭。本轮没有新增可选的按流量动态增强模式或全路网爆亮模式。

### 固定车辆池与单一入口

- 默认 `/workspace` 自动在 Worker 中生成同一套连续车流；旧演示 URL 归一到 `demo_wuhan_continuous_v2`。设置仅保留“重新生成车流演示”，不再分三个入口。旧样例文件及原算法保留作契约/回归夹具，不再是主地图默认入口。
- 新 dataset_id：`demo_wuhan_continuous_v2`；data_version：`continuous-v2-seed-20260927-fleet48-od6-window-1800`。48 辆固定车辆、6 组经过节点与方向验证的 OD；去回程分别路由，没有 reverse 数组伪造返程。
- `VehicleInstancePool` 一次创建固定实例，包含 vehicleId / pathId / startTime / duration / speedFactor / spawnDelay / pauseAtEnd / returnDelay / state；渲染帧更新其位置和状态，不重新生成实例或路线。
- 状态为 pending → moving → arrived → returning → idle-recycle。首次待发时透明度为 0；发车后 6 个回放秒使用 smoothstep 淡入，与起步加速结合，不在路中间硬弹出。后续终点与起点停留始终保留同一个头部，无文字悬浮标记。
- 起点延迟按固定 seed 分布在 4–120 回放秒；终点停留 60–180 秒。车辆因子 0.82–1.18，沿用路段速度包络、起步/到站平滑变化。速度与能源身份无关。
- 状态来自统一回放时刻，暂停、倍速、拖动和换色不随机重建。初始默认暂停；30 分钟覆盖末尾停住，不将全体瞬移回起点。重新演示或重新生成都是用户明确操作。
- 原路段渲染兼容代码增加 2 回放秒透明度缓入/缓出，仅用于合成源；它不会伪装成有完整 OD 的车辆，也不扩展原始观测覆盖。默认主入口已不再走这条短片段分支。

### 粒子控件

基准半径从 6 m 增至 10 m，仍为演示符号而非真实车身尺寸。“粒子大小”保留 0.5×–3×；“粒子缩放跟随地图”默认开启，核心、光晕、描边和短尾使用地理单位，像素保底为 0。用户主动关闭时才使用明确的屏幕单位模式。“粒子尾迹强度”0–1 独立影响实际 TripsLayer 透明度。没有乘第二遍 zoom 或 DPR。

旧显示设置只补充 `particleFollowMap: true`、`trailIntensity: 0.8`，保留用户开关、主题、比例、碳卡和相机设置。

## 数据与统计

本轮增加车辆及 OD、改变初始发车延迟属于新合成数据行为，已新建上述版本。轨迹、道路进入事件、图表、速度和碳卡都从同一新行程表派生，不沿用旧总量。

默认完整查询：**48 辆、292 段有向行程、1,730 次道路进入事件**，平均运行速度显示 22.7 km/h，碳卡显示 **89.0 kg CO₂ 演示估算**。未知能源仍不参与配对碳估算；停留没有擅自增加怠速排放。显示变更不改这些合计。

## 本次修改文件

| 文件 | 作用 |
|---|---|
| `web/src/map/RoadGlowLayer.ts` | 实际亮芯/光带/柔光宽度、透明度、blur |
| `web/src/map/RoadHierarchyPolicy.ts` | 可见的连续缩放曲线、secondary 分级 |
| `web/src/map/style.ts` | 降低基础主路明度，提高辉光对比 |
| `web/src/map/ParticleScalePolicy.ts` | 10 m 默认尺寸与可选屏幕尺寸 |
| `web/src/stores/displaySettings.ts`、`components/Settings.tsx` | 控件接入与旧设置保留，单一演示入口 |
| `web/src/demo/VehicleInstancePool.ts` | 固定实例、可重建状态、淡入 |
| `web/src/demo/DemoOdSchedule.ts`、`DemoOdDataProvider.ts`、`schedule.worker.ts` | 48 辆/6 OD 独立版本与统计来源 |
| `web/src/demo/generateContinuousDemo.ts`、`DemoDatasetSwitch.tsx` | 可取消的 Worker 生成与统一重建入口 |
| `web/src/app/App.tsx`、`app/pages/Workspace.tsx` | 默认加载及旧链接归一 |
| `web/src/map/TrafficMap.tsx` | 复用池对象、透明度、粒子/尾迹缩放控件 |
| `web/src/demo/DemoJourneyReadout.tsx`、`traffic/engine.ts` | 待发与停留数区分，可选显示 alpha |
| `web/tests/continuous-fleet.test.ts`、`displayControls.test.ts`、`od-demo.test.ts` | 实例身份、阶段、复现、统计和新尺寸/分级 |
| `web/scripts/visible-roads-continuous-check.mjs`、`continuous-regression-check.mjs` | 像素对比、完整生命周期、矩阵、生产/手势/筛选/布局验收 |
| `web/scripts/aerial-od-check.mjs` | 更新大小控件名称；旧脚本整体验收条件已被统一入口替代 |

## 实际运行与验收

执行 `npm run dev -- --port 5180 --strictPort`、`npm run typecheck`、`npm run lint`、`npm test`、`npm run build`、`node scripts/check-dist.mjs`。检查全部通过，Vitest **8 文件 / 64 项**。生产预览 4173 已有服务，确认其 HTML 与最新磁盘 dist 一致并复用，没有启动第二套工程。构建仍提示原有大包和 zod 注释警告。

浏览器 Edge 154 / Windows / AMD Ryzen 7 8845H + Radeon 780M / ANGLE D3D11。实际使用本工程 5180 与 4173，在线 OpenFreeMap 底图。

1. **可见性通过真实像素检查**：同一暂停时刻、相同中心，在地图内部 470×260 像素区域比较关灯与手动常亮截图。亮度增加超过 20/255 的像素，远景 475 个、中景 1,322 个、近景 3,878 个；分别只占区域 0.39%、1.08%、3.17%，不是整片刷亮。已人工查看最终画面。
2. **24 组合通过**：能源 / 速度 / 桶 / 运行模式 × 关闭 / 手动 / 仅播放 × 暂停 / 播放。四子层状态与画笔一致，车辆对象引用、位置、状态、查询统计、碳卡和相机不变。隔离显示矩阵时临时冻结测试时钟；随后恢复正式 20× 连续播放。
3. **48 辆全部完整一轮**：不选车、不 seek 连续播放 47.705 秒墙钟，采集 252 组全体状态至回放 951.064 秒。每辆都观察到 pending / moving / arrived / returning / idle-recycle，所有采样保持同一实例引用。画面同时存在运行、到站停留和返程；暂停不动，回拖到 300 秒精确复现。
4. **实际 UI 控件**：粒子调到 2× 后真实半径 20 m；尾迹强度 0.3 后真实 layer.opacity 为 0.85×0.3；关闭/恢复随地图缩放会切换实际 units；切道路配色改变真实核心颜色。
5. **回归通过**：能源过滤 48→32→48，车型过滤空态与恢复，时段切换、三阳区域选择与重置、数据说明、碳卡隐藏恢复、环境页两 Tab、数据配置、总览和 1366×768 布局。真正右键横竖拖、Ctrl 拖和滚轮，播放不抢回相机。原生 125% 为 DPR 1.25 / CSS 1066×537，无横向溢出，截图等待地图加载完成。
6. **最新生产统一入口**：`/workspace`、旧 `demo_wuhan_v1`、旧 `demo_wuhan_od_cycles_v1` 都自动进入 48 辆新版；生产包没有开发检查引用。三个入口是兼容地址，不是三个演示模式。

3 秒附加回放性能采样 361 个 RAF 间隔，均值约 8.32 ms、P95 8.5 ms。这是本机调度实测，不是通用 GPU 帧率或大型车队压力认证。

## 可查看证据

- [主检查记录：实际像素、24 组合、252 组逐车状态](screenshots/visible-roads-continuous/report.json)
- [手势/筛选/生产/125% 记录](screenshots/visible-roads-continuous/regression-report.json)
- 主路发光：[远景](screenshots/visible-roads-continuous/far-on.png)、[中景](screenshots/visible-roads-continuous/medium-on.png)、[近景](screenshots/visible-roads-continuous/near-on.png)；[同中心关灯](screenshots/visible-roads-continuous/medium-off.png)
- [多车行驶/停留/返程同屏](screenshots/visible-roads-continuous/parallel-moving-arrived-returning.png)、[控件真正接通](screenshots/visible-roads-continuous/controls-connected.png)
- 连续阶段：[首次待发](screenshots/visible-roads-continuous/initial-pending.png) → [去程](screenshots/visible-roads-continuous/cycle-2-moving.png) → [到站停留](screenshots/visible-roads-continuous/cycle-3-arrived.png) → [回程](screenshots/visible-roads-continuous/cycle-4-returning.png) → [回到起点](screenshots/visible-roads-continuous/cycle-5-idle-recycle.png)
- [最新生产 1440](screenshots/visible-roads-continuous/production-1440.png)、[原生 125%](screenshots/visible-roads-continuous/production-native-125.png)

仍只使用加载路网的方向与节点信息，没有完整转向管制、停车设施或桥隧高程，不能称为真实车队仿真。48 辆是固定规模演示，不是微观交通引擎；有限时间窗结束暂停。未连接真实轨迹、生产库或部署公网。旧入口切换脚本依赖 2,400/12 辆及旧按钮，不再作为本轮正确性标准，已由上述统一入口脚本覆盖。
