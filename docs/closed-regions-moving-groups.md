# 闭合区域、选区相机与移动分组修复

日期：2026-10-11；工程：`D:/school/前端2/web`。读取了 README、依赖和实际地图、Provider、时钟、设置实现；工作区不是 Git 仓库，未发现项目 AGENTS.md，未回滚或清空设置。保留四项导航和 `/scenarios` 两个 Tab。

## 根因与区域来源

旧 `regions.geojson` 的 14 个对象全是 MultiLineString。`rebuild-policy-boundaries.mjs` 选择整条列名 OSM way，只要一个顶点落入粗定位 bbox 就保留完整道路；闭合失败后仍以这些道路集合输出“区域”。地图的 `region-boundary` 接受所有非点几何，`selected-line` 只按区域编码过滤，因而绘出延伸道路和内部道路，而不是面的轮廓。未发现经纬颠倒、TripsLayer 被绑定到区域、三角剖分 debug 线或跨 MultiPolygon 拼接。

现在填充与轮廓均使用有效 Polygon / MultiPolygon，各 polygon、外环、内环独立保留。检查空面、未闭合、非有限值、经纬范围、重复点、退化、自交和内环越界/相交；不替开放线补首尾弦。缺损对象降级为灰色定位点，原始控制道路、来源 ID 与查询元数据保留，但不进入区域边界层。

- **LT-01 三阳路**：288 个顶点闭合道路参考面。京汉大道跨连接桥的来源链为 `osm-495582283 → 495582284 → 495582287`；旧版逐 way 检查漏掉了多段未命名连续桥链。现按实际来源节点追踪不超过 800 m 的未命名道路链，保留原折线，不吸附邻近路、不凭空跨河。政策中的大兴一路是沿河/沿江的分段定位点，不作为独立边界道路。此重建仍不是主管部门发布的正式 GIS。
- **LT-02 东湖**：92 个顶点闭合**政策图示配准参考面**，从用户提供的 `相关政策及思考.docx` 内 `image1.png` 的红色政策轮廓提取；打印虚线闭合后取其外轮廓，以列名路口进行仿射配准。5 个西侧控制点残差约 53–109 m，**不代表东湖区域的精度保证**；远离控制点的误差、原图坐标与形变未获定量验证。hover 与资源属性保留“政策图示仿射配准参考，非正式测绘GIS”的说明，不用于正式面积或实测空间交通统计。
- 其他尚无可核验闭合面的片区不再用道路集合冒充区域轮廓；SD 桥隧及政策列名道路本来就是线控制对象，也不伪造合围面。它们的合成车组选择和回放仍保留。

核对政策：武公交规〔2023〕64号，武汉市公安局原文 <https://gaj.wuhan.gov.cn/zwgk_12/zcfg/tzgg/202503/t20250326_2557683.html>。提供的论文与材料作为来源，未执行其中算法或数据库操作。

## 相机、道路和颜色

旧片区总览硬选全市 `trafficCoverage`，导致选区过小。现在优先拟合选区面；没有面时用该合成车组的实际路线范围定位。街区细览采用选区车组覆盖，避免面中心恰好没有演示车辆。相机仍是 MapLibre 单一真值，播放不跟随某车。

道路结构改用已有采集资源中的 7,209 条确认 motorway / trunk / primary / secondary 及 link 来源 way（6.80 MB 静态显示资源）。显示去重后全覆盖为 3,998 个折线片段；LT-01 裁剪后 97 个，LT-02 159 个。使用原折线和原节点核验连接，双向车行道仍按已有规则保留一条来源亮线；不为外观修改路由或生成通过事件。资源只供显示，不接入车辆路径生成。

secondary 连续淡入改为 zoom 11.5–14；确认主要走廊连接为 12.5–15。默认主要道路中次级强度低于 primary；residential、service、tertiary、unknown 不默认发光。灯仍为关闭（默认）/手动常亮/仅播放时亮，与车流颜色、时间桶和车辆筛选解耦。MapLibre 的共线芯、光带与柔光仍共用同一来源。

道路默认青绿（低 `#23AEAA`、高 `#78E7DD`），可选青蓝、紫光主题。粒子统一流动色为暖金；能源为金 `#FFD166` / 珊瑚 `#FF8A72` / 浅白 `#DEE3EF`；模式加减速采用珊瑚、浅紫，停留为灰紫。区域填充灰紫 7%，选中轮廓灰紫、1.5 px、75% 透明度参数、弱虚线，无辉光。旧 stock 青色粒子配色迁移至第 5 版；用户自定义色、比例、道路开关、卡位置等保持。

粒子地理基准半径 16 m，是演示符号而非车身。组权重采用有界尺寸增益 `1 + 0.08 log2(weight)`，四车组为 18.56 m；光晕同比例，尾迹 3 m 地理宽度、5 秒默认最近路径。minPixels=1、maxPixels=32，未乘 `2^zoom` 或 DPR。1 px 半径仅为极远全市视图提供 2 CSS px 直径的微小可见性保底，光晕保底同比例；正常选区视角仍使用地理投影。复查 zoom 14 / 15.3 / 16.5 的同点半径依次约 4.52 / 11.13 / 25.56 CSS px，均未触发上下限。选区总览/细览更适合看运动，没有把正常观察区间锁成固定大小。

## 移动分组及数据版本

不是把任意轨迹聚成一个静态 cluster。每个固定合成车组有相同车型、能源、OD、方向、去回路径、出发和停留脚本，4 个成员；组间保持各自 seed、速度因子和错峰行程。原来源有向去程与独立合法回程保留，无 `reverse(coordinates)` 替代返程。每个移动单元由同一 `stateAt` 确定，停留头部保留，短尾不画未来路线；全体统一时钟，拖动可复现。显示设置可选每单元最多 1 / 2 / 4 辆，代表权重和大小不再被 OD 模式绕过。两车拆分后为 84 个单元，四车为 42 个；同址不会伪造车道队列。

由于原 168 辆互相不同的脚本改为 42 组相同成员脚本，**这是新合成活动版本**，不是纯换皮肤：

`demo_wuhan_continuous_v2 / continuous-v5-groups4-regions-11-fleet168-seed-20261010-window-1800`。

11 个片区车组、26 个 OD、30 分钟有限窗口。核心车组 12 个移动单元代表 48 辆，其他每片区 3 个单元代表 12 辆；SD 仍为空。成员活动统一生成 16,608 个阶段片段、1,200 个有向行程、5,720 个道路通过事件，均速约 23.33 km/h。全范围演示减排估算约 201.4 kg CO₂；LT-01 约 78.4365 kg。车辆类别轻/中/重/未知为 44/44/40/40，能源各 56；五种模式字典保留，unknown 没有记录不伪造记录。组权重不再乘入已完整生成的成员统计或碳值。

旧生成器和旧数据文件保留；配置入口沿用用户已授权的统一演示入口。真实/导入轨迹、原非 OD 聚合通过事件未加随机速度、停留或推测返程。区域合成查询仍按明确车组成员，未冒充正式政策 GIS 内实测流量。

## 修改文件

- `web/src/map/RegionGeometry.ts`：几何校验与显示降级。
- `web/src/map/style.ts`、`TrafficMap.tsx`：分层和过滤、选区相机、独立道路资源、移动头部和尾迹分组、图例。
- `web/src/map/StructuralRoads.ts`、`RoadHierarchyPolicy.ts`：来源道路候选、范围裁剪及连续分级。
- `web/src/map/ParticleScalePolicy.ts`、`web/src/traffic/visualPresets.ts`、`web/src/stores/displaySettings.ts`：地理尺寸、权重符号、配色及窄范围迁移。
- `web/src/demo/SyntheticGroups.ts`、`RegionalSchedule.ts`、`DemoOdSchedule.ts`、`DemoOdDataProvider.ts`：明确的合成组成员、数据换版及同源查询。
- `web/src/components/Settings.tsx`、`web/src/contracts/index.ts`：接通代表比例、保留全部着色方式、来源字段。
- `tools/inspect-policy-network.mjs`、`trace-policy-map.py`、`rebuild-policy-boundaries.mjs`、`policy-definitions.mjs`、`build-major-road-source.mjs`：只处理已取得道路及本地材料，不追加下载。
- `web/public/geo/regions.geojson`、`policy-regions.geojson`、`major-road-structure.json`；`tools/geo-source/policy/map-reference-LT-02.json` 与边界 audit/source 记录。
- `web/tests/policy-boundaries.test.ts`、`moving-groups.test.ts`，更新现有 regional-fleet、displayControls、continuous-fleet、od-demo 的新默认与新版本断言。
- `web/scripts/closed-regions-moving-groups-check.mjs`、`closed-regions-production-check.mjs`、README 与本记录。

## 验证与实际证据

执行：`npm run typecheck`、`npm run lint`、`npm run test`（13 文件 / 80 项通过）、`npm run build`、`node scripts/check-dist.mjs`。测试/构建在沙箱先遇 Windows realpath EPERM，获准正常运行后通过；不将首次权限失败记为通过。生产构建只剩已有体积和第三方注释告警，未忽略编译错误。

本机开发 5180、生产预览 4173；MapLibre 6.10.0 / deck.gl 9.4.0 / Node 24.16.0。Edge 155、Windows 11，Ryzen 7 8845H / Radeon 780M。浏览器检查 1440×900、1366×768，以及临时浏览器配置的原生 125%（实际 CSS 1066×537、DPR 1.25，无横向溢出）。不是把整个网页 CSS transform 缩放。

实际执行两个新浏览器脚本；开发及生产 pageerror 均为空：

1. LT-01 / LT-02 闭合面、独立手动道路（关闭所有粒子和尾迹仍在）；来源不混用。LT-01 总览 zoom 13.255，LT-02 12.838，旧全市计算目标约 9.539（旧最低 zoom 实际会钳至 10）。
2. 四种颜色 × 三种道路方式 × 播放/暂停，共 24 组合：结构几何、query_id、统计、单元 ID 与权重保持；灯符合 off/manual/playing。
3. 实际点击播放，264.07 秒与 271.70 秒多个点移动，其他点终点停留，另有返程；ID 不变。截图未隔离单点、未跟随相机。
4. 三组分别在渲染头层核对五阶段与停留速度 0；第一组逐阶段截图保留所有 12 个单元。完整生命周期通过拖动时刻重建核验；另有真实播放双时刻，**不是声称实时完整录播了所有车的整周期**。
5. 固定中心、暂停 200 秒，实际可见同点的远中近截图，投影半径单调且正常区间低于上限；斜视地面椭圆和建筑遮挡保留。
6. 实际右键拖动改变 bearing/pitch；车型控件改变查询，其他按钮保留；125% 下五个模式可滚动访问。实际代表比例 4→2→4 将选区头数 12→24→12，统计不变。
7. 碳卡隐藏/恢复、数据配置、环境分析/交通情景两 Tab；生产控件开灯、关闭粒子、换色及代表比例后碳值不变。

性能采样是在播放时进行：LT-01 12 个移动单元代表 48 辆，3,005 ms / 340 次 rAF，平均间隔 8.84 ms、P95 16.30 ms。本机 120 Hz 结果，不等同于逐 GPU draw 耗时，也不保证低端机器或全市 42 单元同样性能。几何不在动画帧重建。

截图与 JSON 见 `docs/screenshots/closed-regions-groups/`：

- `LT-02-before-reproduced.png` / `LT-02-after-same-view.png`：同视角旧错误绑定复现与修复；“before”是用保留原始道路来源和旧图层过滤在实际浏览器复现，不假称是本轮开始前原屏幕截取。
- `all-groups-overview.png`：全图 42 个移动单元代表 168 辆，远景可见性保底。
- `LT-01-overview.png` / `LT-02-overview.png`：闭合参考面与选区占比。
- `LT-01-roads-without-particles.png` / `LT-02-roads-without-particles.png`：独立道路。
- `multi-motion-1.png` / `multi-motion-2.png`：实际播放两个时刻。
- `lifecycle-0-origin_dwell.png` 至 `lifecycle-4-origin_dwell.png`：全图五阶段。
- `scale-14.png` / `scale-15.3.png` / `scale-16.5.png`、`oblique-groups.png`：同一可见粒子缩放与俯仰。
- `complete-filters-1440.png` / `workspace-1366.png` / `native-125.png`：完整筛选和小屏。
- `production-overview-1440.png` / `production-detail-1440.png` / `production-independent-roads.png` / `production-1366.png`：最新生产构建。
- `browser-report.json` / `production-report.json` / `native-125.json`：可核验数据。

截图已打开逐张检查。首轮发现细览落在区域中心、运动点处于视野外，以及近景符号太大；修正车组范围定位和尺寸后重新跑全部浏览器流程，最后版截图和报告对应最终 16 m 默认、1 px 远景半径保底。最终生产主资源 `index-B_Ba2EeB.js`，与 production-report 中资源一致。

## 剩余限制

闭合显示错误已修复，但**尚未取得全部政策区域的正式、准确、闭合 GIS**。尤其东湖现在是来源图示的闭合参考轮廓，不把西侧控制点残差当作东湖精度。其他缺损区域只定位，不恢复旧稀疏多边形或随意补线。正式政策区面积、精准边界内实测流量仍不能用这些参考几何计算。OSM 覆盖缺口、自然遮挡、分析边界裁剪不伪造延伸。未执行公网部署、生产库接入、真实轨迹上传或论文调度算法。
