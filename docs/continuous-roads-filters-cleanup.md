# 连续道路、完整筛选与界面精简验收

2026-10-10。当前工程在 `D:\school\前端2\web`；检查 README、依赖与工作区后未发现 AGENTS.md 或 Git 仓库，无法提供 Git diff。保留原文件与用户已有改动；未连接生产数据库、上传轨迹或部署。

## 根因与实现

原道路辉光使用 `buildRoadActivity(snapshot, roads)` 提取车辆实际走过的片段。即使手动常亮，未被当前车辆覆盖的部分也没有几何。这不是 TripsLayer 的虚线或单纯线宽问题。例如沿江大道 `osm-178329464` 原折线长约 1117.39 m，旧查询只留下约 434 m；`[114.2945274,30.5827461]` 往西南的道路没有被完整上传。现由 StructuralRoads 从实际加载的完整路网构建独立结构层，保留原始折线、确认的连接段与合法范围裁剪，不读取时钟、时间桶或车型/运行模式查询。

专题使用 MapLibre 的 context、halo、band、core 四个**同位置**线层，共同开启/关闭，圆角线端和接头，无虚线；它们组成一条亮线而非四条道路。TripsLayer 仍只绘制车辆近期尾迹。结构层在空车辆查询下也可以存在；style 重载时重新挂载。

分隔道路之前把两条 OSM 单向车行道都点亮。SingleRoadHighlight 只在显示集合中对同名、同等级、同桥隧层位的反向邻近车行道去重，保留一条已有源线，不新画中线。沿同一走廊统一选择方向，避免按片段长度切换两侧造成接缝；按保留几何的并集判断覆盖，兼容不同分段位置。三环线 `osm-205366210` 缺 name，但两端来源节点分别接到同名同等级道路，才能补齐它的**显示走廊名**并去重；原字段、去回程有向图与统计均不改。无法确认的平行道路或不同层位不强行合并。

新演示曾把所有车型写成中型，所有移动片段写成 Cruise；筛选选项又从这些数据的 distinct 值产生。现选项来自稳定字典：轻型、中型、重型、未知；原契约没有微型，本轮没有混入另一套分类。运行模式为 Idle、Cruise、Accel、Decel、unknown，显示停留、匀速行驶、加速、减速、未分类。同维度取并集、跨维度取交集；选择一项不会删除其他选项。未知模式无记录时返回空结果。

车型按 seed 分配并保持车辆属性稳定。MotionOperations 从实际速度时间表的有符号加速度划分模式（进入阈值 0.12、退出 0.08 m/s²），保留位置与时间锚点，只有原道路通过片段的第一次切片保留 event_time，避免模式细分重复计数。不是仅给匀速点贴 Accel/Decel 标签。

删除 DemoJourneyReadout、选中车辆隔离分支、单车路径解释和相机跟随入口；头部不再 pickable，点击不会隐藏其他点。URL 与存储迁移只移除 solo/follow 相关偏好。时间轴为“车流回放”，图例缩短，地图无往返实现标题和在途/停留计数；顶部演示标识、必要合成性质说明、碳结果来源与地图署名保留。待发点和停留点仍可见，生命周期没有被删除。

## 修改文件

- 地图：`web/src/map/StructuralRoads.ts`、`SingleRoadHighlight.ts`、`RoadGlowLayer.ts`、`TrafficMap.tsx`、`geography.ts`。
- 数据：`web/src/demo/DemoOdSchedule.ts`、`MotionOperations.ts`、`VehicleInstancePool.ts`、`DemoOdDataProvider.ts`、`RegionalSchedule.ts`、`schedule.worker.ts`。
- 筛选/状态/界面：`web/src/filters/dictionaries.ts`、`Filters.tsx`、`RegionSelector.tsx`、`web/src/datasets/configuration.ts`、`web/src/stores/app.ts`、`retireSolo.ts`、`web/src/app/App.tsx`、`pages/Workspace.tsx`、`web/src/styles/global.css`；删除 `DemoJourneyReadout.tsx`。
- 自动测试：`web/tests/continuous-cleanup.test.ts`、`single-road-highlight.test.ts`、`regional-fleet.test.ts`、`policy-boundaries.test.ts`。
- 资产、来源和生成脚本详见 [政策与多片区记录](policy-boundaries-regional-demo.md)。

## 数据版本和统计

补齐车型与运行模式后由 v2 更新为 continuous-v3；增加片区活动后进一步更新为 `continuous-v4-regions-11-fleet168-seed-20261010-window-1800`，统一入口 `demo_wuhan_continuous_v2`。不更改用户导入包的轨迹与观测时间。

最终演示覆盖 1800 回放秒、168 辆、26 组 OD、16944 个状态/路段片段、1168 个有向行程、5777 次道路进入事件，运行距离/运行时间均速约 23.327 km/h。车辆多趟不重复计为新车辆；去与回分别计行程；事件只按预生成活动计一次，不按帧累加。当前整时段 CO₂ 演示差值约 212.8 kg，来自同版本活动的演示参数配对估算；不添加无依据的停留能耗，不引用论文/旧演示总量。

亮路、粒子比例、着色、视角与隐藏卡片是显示操作，不能改变同一查询的统计。政策封闭 GIS 尚未完整取得，片区查询目前是明确标识的固定合成车组，不能当成正式政策边界内的车流统计。

## 实际检查

执行 `npm run typecheck`、`npm run lint`、`npm test`：76 项通过；另运行 `node --test tools/csv-diagnostic.test.mjs`，3 项通过。`npm run build` 与 `node scripts/check-dist.mjs` 通过，保留现有大包提示和依赖 PURE 注释提示。受限执行最初出现 Vite realpath EPERM，已在获准本机环境重跑；不将该失败当成测试通过。

浏览器使用本机 Edge 155.0.4283.45、Playwright、WebGL2/D3D11，无头截图。开发 5180 与生产预览 4173 均只监听 127.0.0.1。

运行环境：Windows 10.0.26200，AMD Ryzen 7 8845H / Radeon 780M，Node 24.16.0；实际合并路网 3095 条源道路，结构亮路约 478 个保留片段。桥隧与未确认道路没有因视觉效果被改级。

- `continuous-cleanup-check.mjs`：1440×900、1366×768；4 种着色 × 3 种亮灯 × 播放/暂停共 24 组合。道路几何不随桶、点、颜色、车型或模式伸缩。暂停换颜色时头部位置、状态、数量、相机、碳结果不变。关闭粒子/尾迹仍有道路。
- 每种车型均 42 辆；Idle/Cruise/Accel/Decel 有实际活动，unknown 模式为 0。全选模式跨状态仍保留同一对象。
- 实际播放约 800 回放秒，逐秒采样，不只比较静态图片；168 个对象身份保持一致，152 辆在采样中经历 moving、arrived、returning、idle-recycle。不同车辆的独立阶段与速度可检查 `report.json` 的 frames。暂停、回看、末尾暂停与重新演示通过。
- 右键横拖/竖拖、Ctrl 拖动、滚轮、时间轴输入、碳卡拖动/隐藏/恢复、数据配置、环境分析与交通情景两个 Tab 已实际操作。
- `regional-policy-check.mjs`：实际搜索并选取全部 14 选项，12 个区域选项有车组，2 个桥隧选项为空；其他片区截图与 100/130 秒多点位置对照已保存。
- 原生浏览器 125% 使用独立临时 profile。窗口参数 1366×768，实测 CSS 视口 1066×537、DPR 1.25；两列筛选可在侧栏滚动访问，弹层不越界。小屏分析面板使用既有折叠方式。
- 同一 200 秒、固定中心的 zoom 14.2/15.4/16.6，10 m 地理半径的投影半径依次约 2.80/6.43/14.76 px；位置、query_id 和统计相同，保底像素为 0，地面平行符号不是固定屏幕按钮。保存远/中/近景和 50° 斜视截图。
- 生产截图发现部分政策道路外接范围的中心落在演示路网之外；已修正未闭合政策线对应的合成片区定位，按固定车组的实际来源路径取相机范围，统计/边界本身不变。空桥隧组仍按已有道路定位，不补造车流。
- 168 车播放实测 3 秒 RAF：233 帧，平均 12.88 ms、P95 16.8 ms；这是本机无头环境观察值，非用户硬件性能承诺。路网 35211 有向原始弧，Worker 生成约 887 ms，固定规模，无逐帧重建路网。

## 截图与原始证据

同视角 [修复前](screenshots/continuous-cleanup/before-roads.png) → [关粒子后的修复结果](screenshots/policy-regional/after-roads-particles-off.png)。原断点使用完整来源折线覆盖核验，最终去重保留相邻原始车行道，不伪造接线。

[完整筛选](screenshots/policy-regional/complete-filters.png)、[精简图例](screenshots/policy-regional/compact-legend.png)、[多点时刻一](screenshots/policy-regional/multi-motion-5.png)、[多点时刻二](screenshots/policy-regional/multi-motion-18.png)、[其他片区](screenshots/policy-regional/region-LS-03.png)、[125% 车型](screenshots/policy-regional/filters-125.png)、[125% 模式](screenshots/policy-regional/modes-125.png)。

`docs/screenshots/policy-regional/report.json`、`regional-report.json`、`native-125.json` 保存实际状态、区域数、测试组合与布局。远/中/近及斜视、最新生产构建截图在同目录，独立报告注明其检查范围。

[远景](screenshots/policy-regional/scale-far.png) / [中景](screenshots/policy-regional/scale-middle.png) / [近景](screenshots/policy-regional/scale-near.png) / [斜视](screenshots/policy-regional/scale-oblique.png)。[生产包独立亮路](screenshots/policy-regional/production-independent-roads.png)、[生产包 1366](screenshots/policy-regional/production-1366.png)，`production-report.json` 记录实际构建 hash 和 UI 控件检查。

## 剩余限制

政策道路几何不是完整、经审核的封闭政策区；桥隧演示车组未构造；在线底图获取间歇不可用，已在 125% 与个别片区检查中明确降级为本地道路，未换地图服务。不同层位或无法可靠配对的平行道路保留，避免把高架和地面合为一条。现有 OSM 方向/转向验证不等于真实货车通行许可或微观仿真。详情见下一份记录，未以构建通过代替这些限制。
