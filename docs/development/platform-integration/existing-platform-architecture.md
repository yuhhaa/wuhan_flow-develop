# 整合前的工程审查

检查本地工作树中的入口、构建脚本和真实资源。开始时本地 main 落后既有远程跟踪引用 3 个提交，未跟踪项为阶段 2.3、2.4 与湖北 PBF。沿用本地工作区，不拉取或切换分支。

| 模块 | 现有文件和调用 | 运行方式 |
|---|---|---|
| 正式站 | web/package.json → vite.config.ts → index.html → src/main.tsx 的 BrowserRouter → src/app/App.tsx 的 ProductionApp | web 目录 npm run dev -- --port 5256 --strictPort，/workspace |
| 导航 | App.tsx 保留工作台实例，延迟加载 app/pages/{Workspace,Compare,Scenarios,Datasets}.tsx 和 competition/PlannerPage.tsx | /workspace、/compare、/assessment、/datasets、/routing，/scenarios 重定向 |
| 地图 | Workspace → map/TrafficMap.tsx → MapLibre Map、交错 deck.gl MapLibreOverlay、map/sandbox/useCitySandbox.ts → cityLayer.ts。MapControls 的 DimensionButton 驱动城市沙盘，orientation.ts 管理俯仰。Three.js 以地图实例为 WeakMap 键共享渲染器 | GL 上下文与地图共用，地图卸载或上下文丢失时 dispose。地图不是独立站点 |
| 车流 | stores/app.ts、simulation/prebuiltReplay.ts、demo/VehicleInstancePool.ts、timeline/clock.ts、Timeline.tsx | public/demo 下 384 或 2000 合成车窗口，区域分析和播放分离 |
| 生产规划 | competition/PlannerPage.tsx、planner.worker.ts、planner.ts、RouteMap.tsx 和 WorkspaceRoute.tsx | 浏览器 Worker 执行原规划，未发现必须另启的生产规划 HTTP 服务。RouteMap 原有独立二维任务编辑器，WorkspaceRoute 负责叠加已生成的生产方案 |
| 2.2 | web/vite.routing-phase22.config.ts 代理 /phase22，docs/optimization/universal-od-research/phase2-2-routing-quality/{service.py,citygraph.py,proofs.py,judge.py} | 5396 → 5395，仅供原封存研究版本 |
| 2.4 | 同目录树 phase2-4/serve24.py → candidate.py → bounded.py、referee.py；phase2-3/od-comparison/adapter/v2.py 创建只读临时视图；phase2-3/road-network-v2/candidate/wuhan-highway-20261212-phase2-3-v2.sqlite | 回环 5426，原 view.js 创建另一张地图。旧库在 phase1-road-network/wuhan-highway-20261201-phase1-v1.sqlite |
| 城市与自然 | web/scripts/terrain-d3/{build,serve}.mjs 使用 VITE_TERRAIN_D3 等旗标和 terrain-d3-assets-v2；city-procedural/serve.mjs → industrial-d2/serve.mjs、landform/serve.mjs → nature/server.mjs → lod1/batch2-server.mjs 的 T 配置 | D3 实际默认 5315，5314 是程序化街区，5282 是自然地理。建筑占用与材质元数据在 trial-config.js 注入。不同服务不必串行监听 |
| 空间资产 | web/public/geo/{city-sandbox,lod1,lod1-detail}、tmp/{lod1-batch2-assets,city-procedural-assets,nature-p1-r1,landform-assets,industrial-d1-assets,industrial-d2-assets,terrain-d3-assets-v2}；src/map/nature/{CityBlocks,NatureControls,YardControls}.tsx、terrainD3.ts、roadSurfaceD3.ts | 地标和重点建筑 GLB，地形、晕渲 PNG，街区和自然 MVT，树木和道路分块 JSON。运行依赖本机历史数据目录 |
| AI、GPS、碳 | Vite 的 scripts/chat-local.mjs、local-observations.mjs、gps-local.mjs；src/assistant/Chat.tsx、datasets/LocalObservationPanel.tsx、competition/{GpsLab,EnergyAssessment,CarbonAuditPanel}.tsx、emissions/CarbonBenefitOverlay.tsx | /api/ai/{status,chat,reset}、/api/local-observations、条件启用的 /api/competition/gps。未读取密钥值。当前路由表、应用源码中未发现单独登录页或登录接口，不能宣称登录测试通过 |

## 设计决定

先隔离配置与服务，再挂接共享地图，最后接业务页。使用同一 Vite 根应用增加显式整合启动模式，默认 dev 与旧候选旗标保持原含义。把 2.4 当成按需启动的本地进程，通过标准输入输出传递结构化消息，网页只访问同源 API。2.2 仅在归一化请求完全吻合时提供历史对照。以 MapLibre 实例和原 Zustand、PlaybackClock 为唯一业务地图、筛选和车流时钟，补充运输规划与车辆定位状态。不同路网的内部段号不互换，工作台只消费 WGS84 几何和带版本的路线记录。三维资产通过白名单在同一个 Vite 服务器提供。
