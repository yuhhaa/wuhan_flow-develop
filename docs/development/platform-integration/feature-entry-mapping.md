# 统一导航与验收路径

单一 React 入口为 /workspace。顶部七个页面共用品牌、数据说明与 AI 助手。对比分析沿用原来的一等入口，避免把可用的原有比较功能藏进未完成的碳预算模块。没有为候选站点增加外链。

| 导航或操作 | 页面与源码 | 可实际操作的内容 |
|---|---|---|
| 城市总览 | /overview · web/src/platform/Hub.tsx | 活动配置、合成车队规模、选区、查询车辆和当前研究路线。点击卡片回到业务页 |
| 地图工作台 | /workspace · web/src/app/pages/Workspace.tsx、map/TrafficMap.tsx | 二维回放，工具栏切三维，展开自然地理与业务图层切换各区。原区域统计、车流、图层与碳排放叠加保留 |
| 运输规划 | /routing · platform/PlanDesk.tsx、Results.tsx、PlatformMap.tsx | 默认严格，研究模拟须显式切换。自由取点或输入经纬度，核对方向后计算，定位冲突、切换情景、逐段检查及导出 |
| 原版与批量实验 | /routing?engine=classic · competition/PlannerPage.tsx | 原任务编辑、政策与批量实验。旧 task 和 request 深链仍走原实现。通过站内链接返回 2.4 |
| 协同调度 | /dispatch · platform/Hub.tsx | 读取时钟快照与合成车辆，最多展示 12 个符合车型、能源和运营筛选的有位置车辆，点击定位到同一工作台。无真实订单推断 |
| 节能减排 | /assessment · app/pages/Scenarios.tsx | 保留现有任务能耗、运输排放计算及审计。/scenarios 兼容重定向 |
| 对比分析 | /compare · app/pages/Compare.tsx | 既有同需求情景对比。与 2.4 单次 OD 页面上的 S0/S1/S2 互相独立 |
| 数据管理 | /datasets · app/pages/Datasets.tsx | 原轨迹包、表格、质量检查和高级 GPS 工具。真实 GPS 依原本机设置与授权 |
| 全站 AI 助手 | assistant/Chat.tsx、platform/RouteContext.tsx | 保留原问答。展开本地解读可读取当前目标、相对里程、等待、冲突数及权限待核里程，计算这一段摘要不外传路线 |

## 下一批开发接口

web/src/platform/engine.ts 的 TeamModules 保留可选实现。matching 收发 FleetTask，包含车辆、订单、引擎版本和路线摘要。emissions 返回 CarbonFlow，按路网版本和 way 记录车辆数、kgCO₂e 及核算方法。comparison 接收这些结果，返回预算及方案集合。地图碳流可消费相同的带版本结果。当前没有注册这些实现。平台不生成虚构订单、全车队 CO₂e 归因、道路碳流、碳预算或 Pareto 最优解，原 CO₂ 指标不改称 CO₂e。没有给合成车辆强行分配规划 OD。

## 快速复核

1. 进入 [工作台](http://127.0.0.1:5257/workspace)，播放车流、切三维。保持视角进入运输规划。
2. 默认示例为 OD1167。观察严格核验提示，切到研究模拟后分别确认两端方向并计算。看 S0 红色冲突及 S1 青色绕行，点击青色路段或选择逐段证据。
3. 选择 S2，回放、对照 2.2、返回 2.4 后导出。切到地图工作台可保留、定位或隐藏结果。使用 OD0401 可检查不能继承端点时的人工选路。
4. 从协同调度选择合成车辆，在统一地图查看橙色定位标记。无可显示位置时不会编造落点。

