> 历史记录：本文件中“隐藏环境与情景入口”和“仅本地底图”已被最新用户要求覆盖，当前实现与验收见 [map-nav-dropdown-fix.md](map-nav-dropdown-fix.md)。

# 工作台局部修整验收

2026-09-22；与数据配置改造同轮。未重建工程、未提交/推送/公网部署。附加文本与直接指令在情景导航上存在冲突，本轮按用户直接指令隐藏没有计算能力的客户入口，保留模块与契约。

## 实际根因与排查

1. `map/style.ts` 的 source 是本地 GeoJSON（道路、水系、绿地、建筑、区域），并非在线城区瓦片，也不只是 background。正常浏览器请求没有404/CORS/样式错误；不存在 source-layer 不匹配或 setStyle 删除专题层。
2. 已取得 OSM 片区 bbox `[114.282,30.574,114.312,30.598]`，完整way有少量框外延伸。A/B轨迹真实几何包围框约 `[114.272526,30.568633,114.3182385,30.608222]`；研究边界覆盖更广的武汉范围，与车流/建筑覆盖不同。经度在前，WGS84。
3. 旧「城区总览」硬编码 center `[114.32,30.57]` / zoom11.2，把小片区拉远；旧持久化相机允许恢复远景。参考边界默认全部显示，进一步放大空旷和拥挤观感。没有现成完整城区道路底图可恢复。
4. 原地名是独立 deck.gl TextLayer，可见性只在时钟/样式重绘时判断。暂停后手动缩放没有可靠更新；现已监听实际 move，并集中控制阈值及屏幕空间避让。无底图 symbol/常驻区域 DOM 标签，因此没有遗漏另一套文字层。
5. 原定位 effect 依赖查询快照中的 regions 与 presentation，容易在查询结果变化时抢视角。现在只有初始准备、显式定位/视角与分析范围操作触发定位；播放、样式颜色和统计更新不 fitBounds。发现边界开关曾连带重设pitch，拆分维度 effect 后浏览器验证相机不变。
6. canvas 延伸在两侧面板之下；fitBounds 只计算一份遮挡 padding，并按窄屏右侧抽屉模式调整，没有给中间窄canvas重复加侧栏。MapLibre响应窗口尺寸变化。

## 已完成

- `map/geography.ts` 分开定义 basemapCoverage；状态保存当前 trafficCoverage，filter.regions 代表 selectedAnalysisRegion，referenceRegions 保留原研究目录。默认街区细览，片区总览围绕真实素材，不再展示伪城区底图。
- 区域定位处理多要素/集合、点线面及小范围最大zoom；无效坐标在导入时阻断，bbox计算排除非有限/越界值。空结果仍定位选中边界，不自动返回汉口车流。
- 远景关闭道路文字；中近景渐进显示稀疏道路标签，按实际zoom而非按钮历史更新，屏幕空间避让。参考长名称不常驻，悬停边界显示文本详情。地图署名、演示标识、粒子比例始终保留。
- 全部参考边界默认关闭，独立「显示全部参考边界」开关。未选边界低饱和细线，选中边界保持清楚；线点不当面填充。开关不改查询或相机。
- 左侧唯一「分析范围」：默认当前数据覆盖范围，可搜索、分组、键盘操作、折叠多选。覆盖状态来自当前合成段与真实面的相交；有片段只保守标部分覆盖，线/点仅定位。14份边界没有被写成14份已有车流。
- 未覆盖指标为“—”、曲线不冒充零交通，地图不残留旧粒子；覆盖内筛选为零与无覆盖区分。跨面道路两端在外仍保留相交片段，不重连离散路段。
- 右侧只保留概览/结构，去掉质量与显眼查询快照/技术字段。旧质量状态不被读取，默认概览；底层query_id、数据版本、质量与发布标记保留。顶部小型数据说明可关闭。
- 客户导航为地图工作台/对比分析/数据配置。`/scenarios` 一次重定向并提示暂未开放，不循环；Scenarios代码、ScenarioRequest与其他研究契约保留。
- 地图请求失败会保留已加载图层并明确提示/重试，不会被后续load事件错误清除。仅测试本地资源失败，不声称测试了未接入的外部瓦片服务。

## 素材与剩余缺项

本轮复用既有 OSM / ODbL 道路419条、建筑548处和水系，来源版本2026-09-22；没有下载整个武汉、公共栅格离线包或其他城市数据。详细出处见 [地图来源](map-data-sources.md)。529栋示意18m、13栋楼层估算、6栋原高度，仍不把示意高度当实测。

**完整城区底图仍未完成。** 本轮交付的是可用的片区总览/街区细览。要开放城区总览，仍需适用服务/资产、署名与授权范围确认；不新增付费服务。真实流量、道路匹配、环境/情景模型、数据库、真实AI仍未接入。

## 实测命令与设备

`npm run typecheck`、`npm run lint`、`npm test`（28项）、`npm run build`均通过；独立CSV合成测试3项通过。构建产物隔离检查通过。构建仍有约2.76MB主分块与第三方注释警告，没有关闭检查或提高阈值来掩盖。

`node scripts/config-acceptance.mjs` 12组通过，含A/B切换、像素移动/暂停冻结、时间轴拖动/倍速循环、类别筛选、比例统计守恒、选区/无覆盖、手动缩放、边界相机不动、情景深链接及模拟水系请求失败。`node scripts/region-config-acceptance.mjs` 4组通过。生产构建另在本机4174预览，地图Worker和配置页冒烟通过。4173已被占用，未结束原进程。

Windows本机，Node24.16.0，Edge153.0.4234.48，Playwright无头Edge/D3D11，deviceScaleFactor1。验证1920×1080、1440×900、1366×768。硬件CIM读取被拒绝，未记录未知CPU/GPU型号。A18,000段/136,278顶点，B7,200段/53,873顶点；初始有效时间窗口A1,018、B808个活动聚合粒子（依查询/比例而变）。没有新增帧率或全设备60fps承诺。

**未执行**：跨设备对比、10分钟压力认证、真实数据库/模型/完整城区底图验收。现有本地素材不需要网络瓦片，外部瓦片故障测试不适用。

## 截图检查 → 修正 → 复查

第一次本地截图 [初查](screenshots/refinement-first.png) 仍显得偏远且活动粒子少。修正默认细览、初始桶中时刻、面板不透明度，复查如下；同时修复了资源失败提示被load清除的问题。没有用表单截图替代地图验收。

| 场景 | 1920×1080 | 1440×900 | 1366×768 |
|---|---|---|---|
| 工作台 | [截图](screenshots/refinement/workspace-1920.png) | [截图](screenshots/refinement/workspace-1440.png) | [截图](screenshots/refinement/workspace-1366.png) |
| 设置 | [截图](screenshots/refinement/settings-1920.png) | [截图](screenshots/refinement/settings-1440.png) | [截图](screenshots/refinement/settings-1366.png) |
| 演示布局 | [截图](screenshots/refinement/presentation-1920.png) | [截图](screenshots/refinement/presentation-1440.png) | [截图](screenshots/refinement/presentation-1366.png) |

[片区总览](screenshots/refinement/overview-1440.png) · [街区细览](screenshots/refinement/detail-1440.png) · [手动缩小](screenshots/refinement/manual-zoom-out.png) · [手动放大](screenshots/refinement/manual-zoom-in.png) · [开启参考边界](screenshots/refinement/boundaries-on.png) · [覆盖外选区](screenshots/refinement/uncovered-region.png) · [数据说明](screenshots/refinement/data-info.png) · [资源失败](screenshots/refinement/asset-failure.png) · [生产工作台](screenshots/refinement/production-workspace.png)

页面检查：两侧面板内部滚动，1366右栏通过抽屉打开；时间轴和署名未被抽屉覆盖；配置页可纵向滚动并在窄屏堆叠预览。表单没有扩大地图权限。截图仅含合成标识与公开地理名称。

主要修改：`map/TrafficMap.tsx`、`map/style.ts`、新增`map/geography.ts`、`filters/RegionSelector.tsx`与`Filters.tsx`、`analytics/Analysis.tsx`、`timeline/Timeline.tsx`、`app/App.tsx`、`app/pages/Workspace.tsx`、`components/Settings.tsx`、`stores/app.ts`及共享样式。数据配置变更与测试详见 [数据配置验收](data-config-acceptance.md)。
