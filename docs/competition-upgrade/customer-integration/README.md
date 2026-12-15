# 客户界面验收 · 路径规划与节能减排评估

本轮改动在现有 `/routing`、`/scenarios` 和地图工作台内完成。改动前在浏览器直接打开 `/routing` 已能算出三种情景；主导航只有四项，表单仅有成对起终点选择，路线图源每次仅收到一个方案。工作台卡片的全天基准活动为按需加载，首次只加载政策回放。第二轮批量结果与该回放使用不同任务集合和核算参数。

## 可操作的流程

1. **顶部「路径规划」**。选用原有八组预设，或从 13 个已登记的武汉 OSM 节点独立选择起点与终点。选择日期、发车时刻、车型、能源、A* 或 Dijkstra、距离或时间目标，运行「计算三种情景」。已提交的参数和选中的情景写入地址，刷新后按这组参数重新计算。表单中尚未提交的编辑和播放游标不会被保存。
2. **同图比较与工作台叠加**。蓝、橙、绿线分别对应 S0、S1、S2，沿同一道路时用少量屏幕偏移区分；导出和路由计算使用原道路几何。可点击线条、图例或表格切换，播放或拖动所选路线。S0 标示无政策基准，S1/S2 显示演示规则检查状态，不可行行保留原因。导出 JSON 包含请求、真实路网节点、方案逐边 ID、时间和核算结果。「在工作台叠加此路线」打开原工作台；可定位、清除或通过「查看路线能耗」回查单笔方案。叠加仅在本浏览器标签页的会话内保存。
3. **环境与情景 → 节能减排评估**。页面读取第二轮冻结的合成实验。可切换八套假设、展开敏感性对照、选择该假设下的任一任务，分别看到 S0/S1/S2 的完成数、不可行数、里程、驾驶/等待/总时间、燃油 L、电能 kWh 和 kg CO₂。评估 JSON 给出当前假设、三组汇总、两组配对变化、所选任务、模型/路网及来源文件指纹。
4. **从实验反查路线**。「查看任务路线与结果」带入该笔任务的原始请求，由现有 Worker 重新求解。展示归档对应关系前验证模型、路网、起终点、输入参数、三个方案的可行性、行驶/等待时间、里程、能耗及 CO₂。失败时显示原因；仅对可行方案绘制路网路线。评估假设、任务及规划选中方案支持刷新与回查。
5. **工作台碳卡**。未加载配对时明确标注当前回放未计算，可按需「加载配对估算」，也可直接进入独立评估。只有数据集、数据版本、时间原点和查询范围匹配才显示回放结果。卡片口径显示当前查询的基准与政策方案，按“基准减当前方案”解释增减。叠加的单笔路线仅用于查看规划。候选 OD 缺少车辆与因子信息时保留未计算提示。

## 三种数字的来源

| 画面 | 对象与单位 | 实测例 |
|---|---|---|
| 节能减排评估 | 固定 192 个合成任务 × 8 套假设，共 4,608 条情景结果；柴油与电能各自求和，配对变化为后者减前者 | 参考假设完成数 192 / 183 / 186。两组共同可行样本各 183，S1−S0 为 +42.81 kg CO₂，S2−S1 为 −20.07 kg CO₂。改用场站等待用量假设，后一项为 −14.77 kg CO₂。 |
| 单笔规划 | 同一任务的三个方案，包括逐边行驶与场站等待。参考用量、速度惩罚、排放因子随请求记录 | 浏览器选取等待用量假设、跨区去程、中型柴油、18:45，实际导出三条含道路边 ID 的方案；逐项与冻结明细对照。另验收限行面内终点的不可行任务。 |
| 工作台回放 | 当日回放数据按当前时段、范围和属性筛选，按该回放的因子估算运营 CO₂ | 2026-10-18、384 辆演示包、完整时段和默认全覆盖查询，实际加载配对后基准减政策约 −176.42 kg CO₂，表示政策情景估算排放较高。 |

[第二轮原始逐任务记录](../round2/cohort.json) · [第二轮汇总](../round2/cohort-summary.json) · [本轮浏览器明细](browser.json)

## 浏览器与回归

本机 Edge 157，开发服务 `127.0.0.1:5264`。每种尺寸使用独立浏览器上下文。测试通过实际页面操作并下载 JSON，点击地图测试从真实渲染的政策路线中段选取像素，播放后检查游标推进。刷新工作台后核对 MapLibre 中的路线层，加载回放基准后读取碳卡值。另检查 GPS 合成实验入口、数据配置、对比分析、原环境与交通情景和车流时间轴。

| 窗口 | 实验评估 | 路线切换与回放 | 当前回放未计算 | 配对核算口径 |
|---|---|---|---|---|
| 1920×1080 | [评估](1920-assessment.png) | [路线](1920-routes.png) | [碳卡](1920-workspace-pending.png) | [口径](1920-workspace-accounting.png) |
| 1440×900 | [评估](1440-assessment.png) | [路线](1440-routes.png) | [碳卡](1440-workspace-pending.png) | [口径](1440-workspace-accounting.png) |
| 1366×768 | [评估](1366-assessment.png) | [路线](1366-routes.png) | [碳卡](1366-workspace-pending.png) | [口径](1366-workspace-accounting.png) |

Typecheck、lint、完整 Vitest 和 build 的退出码见[检查记录](checks/results.json)。完整测试共 34 个文件、185 项。生产构建仍有大分块提示。[测试日志](checks/test.log) · [构建日志](checks/build.log)

## 修改文件

路径以工程根目录为起点。本工作区无 Git 仓库，文件范围按上一轮已核验的最终快照比对。

| 范围 | 文件 |
|---|---|
| 导航、现有页面 | `web/src/app/App.tsx`、`web/src/app/pages/Scenarios.tsx`、`web/src/competition/GpsLab.tsx` |
| 单笔规划与地图 | `web/src/competition/PlannerPage.tsx`、`planner.ts`、`RouteMap.tsx`、`WorkspaceRoute.tsx`（后面三个同目录）。沿用原有路由 Worker 和搜索算法。 |
| 实验评估与导出 | `web/src/competition/EnergyAssessment.tsx`、`assessment.ts`、`download.ts`、`lab.css`（后面三个同目录） |
| 回放碳卡 | `web/src/emissions/CarbonBenefitOverlay.tsx`、`web/src/emissions/carbon-overlay.css` |
| 合成实验展示数据 | `tools/competition/publish_assessment.py`、`web/public/competition/assessment-round2.json` |
| 验证 | `web/tests/customer-planning.test.ts`、`web/scripts/customer-integration-check.mjs`、`web/scripts/od-checks.mjs`，以及本目录下的日志与截图 |

从工程根目录执行 `python -B tools/competition/publish_assessment.py` 可按两份冻结文件重建展示包。进入 `web` 后执行 `npm run dev -- --port 5264 --strictPort`。另一个终端从 `web` 运行 `node scripts/customer-integration-check.mjs` 和 `node scripts/od-checks.mjs --integration`。

## 使用限制

公开输入是合成运输需求。规划范围受实际载入的武汉有向路网、已有转向关系和登记节点限制，现有实验使用 LT-01 演示政策。路网路径推演不构成真实 GPS 行驶记录。准入资格、载荷、实测油电耗、等待条件和地区电网排放因子仍需外部核验。现场实际节能效果不能由这组任务直接外推。
