# 总览运动、日期反复切换与选区显示修复

日期：2026-10-19。工程：`D:\school\前端2\web`。本轮仅处理这三个问题及其相关日期范围显示，没有重建全站或扩展模拟需求。

## 检查与复现

- 阅读 README、当前验收文档、package.json、package-lock.json、现有测试，以及时钟、LOD、日期、激活事务、区域与显示持久化代码。工作区及适用父目录未找到 AGENTS.md。
- `git status --short` 实际返回 `not a git repository`；本目录没有 Git 元数据，无法提供 Git diff 或提交状态。没有执行回滚或覆盖整个目录。
- 使用本轮新启动的 Vite：`http://127.0.0.1:5192/workspace`。5191 端口占用且请求超时，未用它作为验收依据。
- 浏览器：Windows / Microsoft Edge 155.0.4283.62，Playwright，WebGL / ANGLE D3D11；默认合成数据 240 辆、2026-10-18、seed 20261018。
- 先保存旧版复现，再修改代码。附件的“已暂停，00:00:00”未被当作冻结证据，运动复现确实点击了播放并选择 10×。

## 1. 总览运动

### 实际观察与原因

旧版实测中，时钟、访问器及实际 deck.gl `instancePositions` 都在更新。没有复现“所有总览点的绘制缓冲彻底冻结”，因此不把原因虚写成缺失 RAF、5 分钟缓存或旧闭包。

问题由两个具体行为加重：

1. 旧聚合 ID 为 `agg:道路:运行模式:分块位置`。车辆经过短路段、加减速状态变化时，即使仍是同一代表车辆，ID 也不断更换，难以连续追踪；成员替换还可能继承旧道路 ID。
2. 总览 `zoomBlend=0` 时，短尾整体透明度也是 0。全覆盖相机 zoom=10 下，实际行驶位移较小，且多数等待车辆正常静止，缺少运动方向线索。

旧版同一桶的 08:01:02、08:01:34、08:02:07 记录有 13—15 个行驶/返程代表，不能把所有可见点解释为停车。原记录：[motion-before.json](screenshots/overview-motion-date-region/motion-before.json)。

### 修复

- 聚合仍按同一有向道路、运行模式分组，保留原颜色含义。代表 ID 改为代表车辆与当前行程，跨相邻路段时不再仅因道路 ID 改变而重命名。
- `zoomTraffic` 根据同一个连续模拟秒数计算每帧地理 `position`；5 分钟桶只保留统计元信息。头部与光晕共同读取这个帧坐标，并保留连续时间 `updateTriggers`，提交实际位置属性更新。
- 总览保留正在行驶代表的低透明度短尾，仍沿原有合法轨迹；混合与细览继续按原稳定抽样显示短尾。没有增加车辆、修改实际车速、平移道路、移动相机或强制细览。
- 层 ID、道路几何、道路 source、路径数据和单一 RAF 保留。开发态有限频率样本增加 dataset/query/time_origin、桶、LOD、代表 ID、行程、生命周期、当前路段进度、地理及屏幕坐标，未新增客户诊断面板。

### 主动播放验证

固定全覆盖总览相机、10×，同一个桶 96 的三个实际连续帧：

| 时刻（相对秒） | 显示时刻约 | LOD |
| --- | --- | --- |
| 28862.339 | 08:01:02 | 高空聚合 |
| 28890.919 | 08:01:30 | 高空聚合 |
| 28921.004 | 08:02:01 | 高空聚合 |

11 个行驶代表在这三个帧中可按同一 ID 追踪。示例首末帧位移：

| 合成代表车辆 | 地理起点 | 地理终点 | 屏幕位移 |
| --- | --- | --- | --- |
| SYN-DAY-0033（返程） | 114.29578224, 30.59613595 | 114.29488238, 30.59499571 | 2.33 px |
| SYN-DAY-0055（返程） | 114.30560105, 30.61670039 | 114.30777366, 30.61823349 | 4.09 px |
| SYN-DAY-0073（去程） | 114.39820713, 30.63666793 | 114.39943652, 30.63340408 | 5.81 px |

所有抽查帧的访问器位置与实际绘制缓冲误差小于 `1e-6` 度。三阳路原生“片区总览”相机 zoom≈13.255 / pitch=45°，30.25 个模拟秒内两个稳定行驶代表分别移动约 11.59 / 19.01 px。全查询车辆统计和碳结果不随帧累计。

通过：暂停等待 2 秒位置冻结；继续不补跑暂停时长；拖回同一时刻身份和位置可复现；总览/细览往返保留时刻和统计；跨桶；全天结束停止；重演；切页返回后播放正常。完整记录：[motion-check.json](screenshots/overview-motion-date-region/motion-check.json)。其中 `progress` 是当前道路片段进度，换路段后会重新从 0 开始，并非整趟行程百分比。

![播放帧一](screenshots/overview-motion-date-region/overview-playing-0.png)
![播放帧二](screenshots/overview-motion-date-region/overview-playing-1.png)
![播放帧三](screenshots/overview-motion-date-region/overview-playing-2.png)
![三阳路总览播放](screenshots/overview-motion-date-region/area-overview-playing.png)

## 2. 日期反复切换

### 已复现根因

旧输入 `value` 取自当前 manifest；`onChange` 发起整套交通情景运行，却没有独立待激活值。首次选 10-19 后，输入立即弹回旧 10-18，同时因为 `status=running` 被禁用。2.5 秒后仍是旧快照且不能选第二天。不能把“生成期间锁住”推断成已证实的永久 running。记录：[date-repro.json](screenshots/overview-motion-date-region/date-repro.json)。

### 修复

- 独立 `useReplayDate`：输入中的 `pendingDate` 与 active manifest 日期分开。合成日期加载时继续接收新的选择；真实数据仍受原有真实覆盖与发布限制。
- 复用统一 `activateConfiguration`，增加 filter / preserveView / signal / isCurrent / seekToStart 等可选事务参数，不另造一套地图激活逻辑。
- 递增请求版本 + AbortController 取消旧 Worker。旧成功、错误、finally 和 Provider 返回不能提交或清除新任务状态。
- 输入同步更新；旧日暂停并保留可用快照，界面明确“正在加载哪天、当前仍显示哪天”。校验及查询通过后一次性提交新配置、manifest、快照、日期版本与时间原点；保留仍有效筛选、区域、显示设置和相机，游标回时段起点暂停。
- 成功后仅持久化经过 `validateInput` 的合成参数，刷新恢复；不保存上传轨迹、不平移真实数据、不收窄日期输入到刚生成的单日。
- 日期均为 `YYYY-MM-DD`，Asia/Shanghai 原点；全天仍为 `[0,86400)`。碳卡全天结束文案修为 `24:00`，避免“同日00:00—00:00”误读，核算数值未改。
- 新配置激活只更新相机所属配置引用，不重置用户相机；离开地图再返回时可以匹配新配置恢复同次会话视角。

### 反复操作结果

真实点击原生日期日历，连续完成 **10-18 → 10-19 → 10-24 → 10-18 → 10-19 → 10-18**，共五次修改。每次检查输入、activeDate、manifest、time_origin、数据/政策版本和时间轴一致，并实际播放、暂停、拖到 08:01。

快速 19→24→18：三个选择立即接受，最终仅 C（请求 17）生效；取消 24 日加载保留原有效 18 日；注入 Worker 失败后保留旧日并可继续选择/重试；重试 24 日成功；刷新及环境页面往返后保持 24 日。另用自动化测试故意让旧 A/B 在 C 后返回，确认迟到成功/失败不会覆盖 C 或清除 loading。

原点示例：10-18 `1792252800000`；10-19 `1792339200000`；10-24 `1792771200000`。记录：[date-verification.json](screenshots/overview-motion-date-region/date-verification.json)。故障为明确的测试注入，不声称发生了真实服务故障。

最终补验：18 日实际运行环境 CO₂ 计算后切换 24 日，环境旧结果显示“输入已变化，请重新计算”，没有冒充新日结果；碳卡实际显示 `2026/10/24 00:00–24:00`。切日前后及页面往返后的非默认相机均保持 center=[114.298,30.6]、zoom=13.6、bearing=24°、pitch=46°，选区 LT-01 和全天时段保留。记录：[日期、环境与相机补验](screenshots/overview-motion-date-region/date-environment-camera.json)。

![五次日历选择后](screenshots/overview-motion-date-region/date-five-calendar-selections.png)
![失败重试成功](screenshots/overview-motion-date-region/date-retry-success.png)
![刷新与页面返回](screenshots/overview-motion-date-region/date-refresh-and-navigation.png)
![新日期碳卡全天范围及相机保持](screenshots/overview-motion-date-region/date-camera-return-card-24.png)

## 3. 选区轮廓与浅填色

### 已复现根因

旧选中填色仅 0.07，灰紫轮廓宽 1.5 px、透明度 0.75 且为虚线，图层顺序在建筑之前；叠加亮路和建筑后辨识度很低。原本参考开关与选中 filter 已分离，不能误报为开关逻辑完全不存在。旧画面及图层记录位于 [before-region](screenshots/overview-motion-date-region/before-region/report.json)。

### 修复与验证

- 独立填面、深色底线、浅紫实线。填面 `#7967BF`、默认 0.12（0.06—0.18）；轮廓 `#C8B1FF`、0.96，随 zoom 2.2—3.2 px；深色底线约 4.6—5.5 px。
- 填面位于建筑和专题交通下，边界分析叠加保持可见；未关闭全局深度测试、未删除建筑或添加 DOM 遮挡面。
- 当前选中区域始终独立于“显示全部参考边界”；关填色只关面，轮廓保留。参考区域默认关闭且淡化。
- 设置中新增/复用选区填色、底色透明度和局部恢复默认。旧配置缺字段时按 true / 0.12 迁移，保留其他偏好。
- `restoreRegionLayers` 幂等恢复 style、选区与数据源，缓存相同几何，避免重复注册。区域/道路 source 和 ID 独立。
- 保留 Polygon / MultiPolygon 的外环、洞及独立面。有效线/点保留原始类型，不再把有效桥隧线全降成中心点。多选相交面按显示权重抑制累计透明度，不改原编码、来源、几何与统计去重。

实际通过三阳路、东湖、道路开/关、参考开/关、填色开/关、UI 透明度与恢复、总览/细览、48°俯仰和旋转、区域切换、样式重载与 SD 线区域检查。修改显示设置与相机时查询统计不变，图层 ID 无重复。

检查窗口：1920×1080、1440×900、1366×768；原生浏览器 125%（DPR=1.25，实际内容区 1066×537，无横向溢出）。报告：[区域浏览器记录](screenshots/overview-motion-date-region/regions/browser-report.json)、[125%记录](screenshots/overview-motion-date-region/regions/native125.json)。

![三阳路：道路辉光开启](screenshots/overview-motion-date-region/regions/LT-01-glow.png)
![东湖：道路辉光开启](screenshots/overview-motion-date-region/regions/LT-02-glow.png)
![原生125%](screenshots/overview-motion-date-region/regions/native125.png)

## 修改文件

| 模块 | 文件 |
| --- | --- |
| 总览坐标、代表身份 | `web/src/traffic/zoomTraffic.ts` |
| 帧提交、短尾、区域接线与相机配置引用 | `web/src/map/TrafficMap.tsx` |
| 回放日期事务与合成日期恢复 | `web/src/simulation/store.ts` |
| 统一激活事务 | `web/src/stores/app.ts` |
| 日期输入与加载/取消/重试反馈 | `web/src/filters/Filters.tsx` |
| 启动恢复合成日期 | `web/src/app/App.tsx` |
| 全天范围显示 | `web/src/emissions/CarbonBenefitOverlay.tsx` |
| 区域独立图层与几何类型 | `web/src/map/SelectedRegionLayers.ts`、`RegionGeometry.ts`、`style.ts` |
| 区域偏好迁移与控件 | `web/src/stores/displaySettings.ts`、`web/src/components/Settings.tsx` |
| 自动化 | `web/tests/overview-motion.test.ts`、`replay-date.test.ts`、`selected-region-layers.test.ts`、`policy-boundaries.test.ts`、`fixtures/region-display.geojson` |
| 浏览器复现/验收 | `web/scripts/overview-motion-repro.mjs`、`overview-motion-check.mjs`、`date-repeat-repro.mjs`、`date-repeat-check.mjs`、`date-camera-card-check.mjs`、`region-visibility-repro.mjs`、`region-fix-check.mjs` |

没有修改依赖或锁文件、需求规模/种子/速度、路网、政策条件、业务统计和排放因子；没有访问生产数据库、部署公网或降低真实数据发布/脱敏限制。

## 命令与最终检查

在 `web/` 执行：

| 命令 | 实际结果 |
| --- | --- |
| `npm run typecheck` | 通过 |
| `npm run lint` | 通过 |
| `npm test` | 20 个文件，113 项通过 |
| `npm run build` | 通过；保留既有大 chunk 提示与依赖纯注释提示，未关闭检查或修改警告阈值 |
| `node scripts/overview-motion-check.mjs` | 9 项浏览器检查通过，pageerror=[] |
| `node scripts/date-repeat-repro.mjs --verify` | 五次原生日历、快速选择、取消、失败/重试、刷新/返回通过 |
| `node scripts/date-repeat-repro.mjs --card` | 新日碳卡24:00、旧日环境结果失效、区域/相机保持通过 |
| `node scripts/region-fix-check.mjs` | 主流程与原生125%通过，errors=[] |

首次沙箱 Vitest 因临时模块 `ENOENT` 失败，随后按权限规则在本机环境重跑完整套件成功。开发期间有一次 HMR 使验收页返回初始化页面，已保留中断截图；源稳定并阻止测试页热更新后重新完成验收，未把中断流程计作通过。

## 真实性边界与未充分验证项

- 尝试 Playwright 实际录屏时缺少 `ffmpeg-1011/ffmpeg-win64.exe`，没有生成视频；连续真实截图与 GPU/地理/屏幕位移 JSON 作为替代，未假称录过视频。
- 内置十四个区域只有 LT-01（三阳路）、LT-02（东湖）提供通过几何校验的闭合参考面，来源仍为待核验政策道路重建，不能当作主管部门发布 GIS。第三面使用清楚标注的 `QA-FACE` MultiPolygon+洞测试夹具，临时注入 DEV 内存后移除；未新增“官方区域”。
- 聚合成员加入或离开同一路段时仍可能确定性重新分组；本轮保留车辆/行程代表身份，没有实现跨车辆组的历史淡入淡出。未宣称每个聚合组全天永不变化。换路段位置来自实际行程，不在两辆不同车辆间插值穿楼。
- 本轮不重新校准交通或排放模型，也不核验新增政策；合成数据继续明确标注，未来日期只是合成情景。
- 未做跨刷新恢复用户相机位置的新增功能；已验证同页日期激活不重置相机、同次会话页面往返保留视角。日期与经校验合成参数的刷新恢复已验证。
- 录屏、更多真实闭合政策面、真实历史多日数据需要相应外部条件；未用合成记录冒充真实观测。
