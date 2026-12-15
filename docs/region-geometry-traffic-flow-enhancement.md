# 区域几何、桥隧筛选与流动增强交付记录

2026-10-19，`D:\school\前端2\web`。在已有 React / MapLibre / deck.gl 工程上修改，未重建平台。所有交通仍是**合成模拟，不代表真实交通观测**。

## 检查与实际根因

已阅读 README、相关区域/全天模拟/验收文档、package.json、package-lock、现有测试与时钟/模拟/筛选/绘制代码。适用目录未找到 AGENTS.md；`git status --short` 返回本目录不是 Git 仓库，无法提供提交差异，没有执行回滚。依赖及锁文件未改。

### 区域为何成为乱线

原始十四项中只有 LT-01、LT-02 是 Polygon。重建器在其他合围区道路链不闭合时，将整条列名道路集合输出为 MultiLineString；其中包括范围外延伸、内部道路和不同方向分量。这些对象具有“合围片区”语义，却被当作真正线状通道渲染，造成截图中的分叉、断线与延伸。

另一个可重现解析错误是用 `name:zh || name` 识别道路：黄浦大街的 `name:zh=黄浦路` 覆盖 `name=黄浦大街`，导致 LT-03 必需道路被漏掉。修复为并列检查主名、中文名、替代名与旧名后，11 条实际道路链能够闭合。

### 桥隧为何无数据

- `assignRegions` 原先只接受面状对象，线状桥隧根本没有空间匹配。
- `odConfiguration` 又按 `vehicle.demoRegions` 覆盖了空间归属。SD 旧车组为空，因此即使轨迹经过真实桥隧，也可能始终显示无演示车组。
- SD-01 来源只按部分桥名匹配，漏掉 `tunnel=yes` 和 `bridge:name`；SD-02 也不是完整已采集桥梁集合。
- 缺面、无覆盖、当前时段没有记录和属性过滤为空使用同一种空态；全市多座桥隧共用一个过大的相机框也削弱可读性。

### 粒子为何少而停留显眼

旧默认 240 辆，半小时一次低概率出发机会，终点停留 180—1680 秒；模板按固定区域车组顺序取用，真实在途占比低。旧版定量 08:01:00 / 08:01:30 / 08:02:00 只有 17 / 15 / 18 辆在途；12:00 只有 5 辆。此处是实际活动分布问题，没有通过漂移停车点或只改光晕制造运动。

旧版测量保留于 [flow-original-v1.json](screenshots/region-geometry-traffic-flow/flow-original-v1.json) / [flow-before.json](screenshots/region-geometry-traffic-flow/flow-before.json)。

## 最终区域类型与来源

| 类型 | 编码与名称 | 本轮处理 |
| --- | --- | --- |
| 闭合面 | LT-01 三阳路、LT-02 东湖 | 保留已有道路链/图示配准参考面 |
| 闭合面 | LT-03 澳门路 | 修复道路别名识别后，沿真实来源道路链闭合 |
| 闭合面 | LS-02 珞狮路—东湖、LS-03 杨春湖路—团结大道、LS-04 临江大道—建设八路、LS-05 东西湖、LS-07 江夏纸坊 | 由工程已经取得的政策附图提取并配准参考轮廓，保存源图哈希、控制点、矩阵和残差 |
| 线状通道 | LS-08 黄陂前川列名道路、LS-09 康居路等道路段 | 保持实际独立线语义；不强行闭合 |
| 线状通道 | SD-01 桥梁隧道控制道路、SD-02 其他桥梁高架道路 | 保留 186 / 1310 条独立来源 way，按实际桥/隧属性和道路等级核对，不连接不同通道 |
| 缺失面，仅定位 | LS-01 二环线内、LS-06 光谷三路—九峰一路 | 无可靠完整闭合链/参考图；显示明确缺项，原始开放控制线保存在离线审计，未编造面 |

因此本轮是 **8 个有效闭合参考面、4 个线状通道组、2 个缺面定位对象**，没有把全部十四项一律改成面。

参考轮廓不是主管部门发布的测绘 GIS。LS-02/03/04/05/07 的控制点拟合残差分别约 23—95 / 9—11 / 8—82 / 87—111 / 2—12 米；这些是控制点拟合程度，**不是边界精度保证**。只用于清楚标识的合成演示分析，不支持官方面积、法律准入或真实政策效果结论。详见 [区域来源逐项审计](region-geometry-source-audit.md)。

面显示复用独立浅紫填面、深色底线与清晰浅紫实线，保留内洞、多面、原 code 和来源。通道只以原始线显示，30 米半宽仅用于分析匹配，未写成官方缓冲边界。

## 空间筛选、桥隧路线与空态

- 新增编译型区域匹配器。面按实际路径相交判断，起终点都在外但中间穿区仍命中；洞和多个独立面保留。
- 线采用可配置 `corridor_half_width_m`，默认半宽 30 米，允许 2—100 米；按整条路径与来源线段的最短距离匹配，独立线之间不跨接。没有新增虚构的大面范围。
- 采用局部米制距离及网格索引，有界缓存按几何集合复用。29.99 米命中、30.01 米不命中、稀疏定位跨越、独立线间空隙、Polygon/MultiPolygon 内洞均有自动测试。
- 删除固定演示车组覆盖空间归属。Worker 将真实匹配回写到 schedule 和 stage 的同一批片段，完成行程的区域由实际片段汇总；不能从 `demoRegions` 获得区域数据。未知/不可行路线不伪造实际经过的区域。
- 新增桥隧 OD 模板：候选必须来自对应 SD 的 `source_way_ids`；从真实节点沿有向图生成去程，独立搜索返程，逐段核对连接、方向和已加载转向限制。无合法返程就不生成。备用路径也受同一道路等级及已采集范围限制，排除了园区 service 隧道和城外高架误分类。
- 全日运输需求随后按同一 seed 生成基准与政策结果，桥隧专用模板不是把其他区域标签换成 SD；原有区域车辆中确实经过桥隧的片段也按真实相交计入。
- 查询明确返回 `covered`、`no_coverage`、`zero_time`、`filtered_empty`。无覆盖的数值为缺失并解释原因；有覆盖但零记录或过滤为空是零，原因分别显示。
- 渲染还用当前位置裁剪可见点，统计仍用实际轨迹片段，避免把当前在区外的车画到所选范围里，也不只凭当前位置漏掉历史穿越。

通道组包含武汉多处独立对象。默认定位有活动的完整已加载连通通道，并标识“通道总览 · 全组统计”；没有在播放中跟车或改变统计范围。未覆盖通道也保留其原始线与缺项提示。

## 全天活动与粒子策略

版本提升为 `daily-v1.1.0-asynchronous-delivery`，新会话默认 384 辆；规模仍在情景表单配置，已有合法用户参数不被清空。日期、Asia/Shanghai、完整 24 小时、种子、政策约束、独立合法返程保持。

- 从合法独立 OD 均衡取模板，不沿用历史四成员同步脚本。
- 每 15 分钟提供独立出发机会，时段权重仍由配置控制；出发抖动落在 0—880 秒，配送停留 45—240 秒。
- 个体基础速度、道路等级、时段系数、去返程扰动共同决定速度，使用稳定种子和有限分档；仍有加速、转向减速和终点减速，不是每帧随机速度。
- 同一车完成合法返程才接受下一次机会，错过/受限需求保留不可行记录；不传送、不反转坐标造返程。
- 相邻同一有向来源 way 的数据合为连续道路记录，合法性校验仍逐个 Arc 检查。道路通过事件按新版本的来源道路记录入口计数，与旧逐节点片段版不直接同比。
- 总览按视窗和在途活动分配 96—520 个绘制预算，细览 40—160；优先在途、保留少量真实停留点。这里只是绘制预算，不是车辆或通过量。
- 聚合不混合方向、能源、车型和运行模式；代表点读取同一连续时钟的实际道路坐标，身份基于车辆与行程。业务权重不因为抽样或 LOD 改变。
- 细览镜头修至 zoom=16.4，确实进入街区代表轨迹 LOD；核心最大半径即使 3× 设置也不超过 10 CSS px，光晕同步限制，继续保留短尾。
- 道路高亮保持冷色主次路分级、完整来源几何与三种模式，独立于暖色粒子和紫色边界；本轮没有把尾迹当路网，没有让小路全强度发光。

### 实际连续播放结果

Edge 155.0.4283.62，1440×900，384 辆，10×固定总览相机，同一个五分钟桶的连续三个时刻：

| 模拟时刻约 | 显示点数 | 行驶/返程显示点 |
| --- | ---: | ---: |
| 08:01:01 | 187 | 129 |
| 08:01:31 | 189 | 131 |
| 08:02:01 | 180 | 122 |

89 个相同代表 ID 在首末帧具有可测屏幕位移。暂停后位置冻结，期间全查询统计和碳结果不随每帧累计。桥隧组在同一 08:01 附近实测：SD-01 全日 95 辆覆盖，焦点画面 8→10 个运动点；SD-02 全日 133 辆覆盖，18→26 个运动点。上述是本次合成结果，不能称为实测桥隧车流。

记录：[地图浏览器 JSON](screenshots/region-geometry-traffic-flow/browser-report.json)。

![连续播放1](screenshots/region-geometry-traffic-flow/overview-flow-0.png)
![连续播放2](screenshots/region-geometry-traffic-flow/overview-flow-1.png)
![连续播放3](screenshots/region-geometry-traffic-flow/overview-flow-2.png)

## 其他页面收口

原页面已有真实本地计算与导入，没有重做成静态展示。

- 数据配置：将无操作的来源按钮改为清楚的能力说明；保留实际文件选择、映射、校验、预览与受信合成文件启用。实际执行 40 条 CSV 导入到地图；导入后比较/环境不会伪造不存在的政策配对结果。
- 对比分析：车辆/能源/区域等过滤确实重算同一配对活动，增加地图切换加载与防重复提交，复用新的覆盖状态说明。
- 环境：结果同时关联 dataset_id、data_version、query_id、region_version、policy_version 和 filter；失败、缺参数、新查询均不能冒用旧结果。CO₂ 实际按演示参数计算，NOx 缺因子明确阻断。
- 交通情景：非法规模被阻断，实际 48 辆连续运行两次结果一致，历史输入/版本保留。四导航和 `/datasets`、`/scenarios`、环境/交通两个 Tab 保留。

最终页面验收为独立新运行，384 初始活动、8 面/4 走廊/2 缺面类型和新区域版本均已核对；三种窗口、17 张新截图、六组实际流程通过，pageerror 为空：[页面验收记录](screenshots/region-traffic-pages-final/browser-report.json)。

## 截图与几何验收

实际检查 1920×1080、1440×900、1366×768。选择 LT-01、LT-03、LS-02、LS-04 验证闭合与浅填色；SD-01/02 验证独立通道、相机和播放。显示设置与相机变化不改变查询统计，日期快速切换仍由最新请求生效。

![澳门路闭合面](screenshots/region-geometry-traffic-flow/area-LT-03.png)
![珞狮路—东湖闭合面](screenshots/region-geometry-traffic-flow/area-LS-02.png)
![临江大道—建设八路闭合面](screenshots/region-geometry-traffic-flow/area-LS-04.png)
![桥隧控制通道播放](screenshots/region-geometry-traffic-flow/corridor-SD-01-playing.png)
![其他桥梁通道播放](screenshots/region-geometry-traffic-flow/corridor-SD-02-playing.png)
![最终1920街区细览](screenshots/region-geometry-traffic-flow/1920-final-detail.png)
![最终1440街区细览](screenshots/region-geometry-traffic-flow/1440-final-detail.png)
![最终1366街区细览](screenshots/region-geometry-traffic-flow/1366-final-detail.png)

## 修改文件与命令

主要产品代码：

- `web/src/map/RegionMembership.ts`、`geography.ts`：几何类型与实际路径归属、通道网格索引。
- `web/src/map/CorridorFocus.ts`、`camera.ts`、`TrafficMap.tsx`：通道焦点、细览层级、可见点裁剪、动态预算、空态与尺寸上限。
- `web/src/demo/CorridorSchedule.ts`、`RegionalSchedule.ts`、`DemoOdSchedule.ts`、`DemoOdDataProvider.ts`：实际桥隧路由、独立返程验证、去除固定标签空间覆盖。
- `web/src/simulation/daily.ts`、`traffic/zoomTraffic.ts`：版本化错峰需求、连续道路记录、真实归属与显示预算。
- `web/src/contracts/index.ts`、`datasets/configuration.ts`、`filters/RegionSelector.tsx`：查询状态契约、三类空结果与说明。
- `web/src/app/pages/Compare.tsx`、`Datasets.tsx`、`Scenarios.tsx`、`emissions/environmentContext.ts`、`styles/global.css`：非地图交互收口与结果归属。
- `web/public/geo/regions.geojson`、`policy-regions.geojson`；离线重建脚本、五份配准记录与审计文件见几何子报告。

测试：新增 `region-spatial.test.ts`、`region-membership-regression.test.ts`、`traffic-flow-enhancement.test.ts`、`environment-context.test.ts`；更新 `policy-boundaries.test.ts`、`regional-fleet.test.ts`、`moving-groups.test.ts`、`scenario-state.test.ts`、`daily.test.ts` 的真实契约。旧模板 168/42 和 SD=0 不再适用，备用源模板现为真实 208 成员/52 组，未靠制造额外 OD 保住旧数字。

浏览器脚本：`region-flow-check.mjs`、`final-detail-check.mjs`、`pages-delivery-check.mjs`。

在 `web/` 执行：

| 命令 | 实际结果 |
| --- | --- |
| `npm run typecheck` | 通过 |
| `npm run lint` | 通过 |
| `npm test` | 24 个测试文件，128 项通过 |
| `npm run build` | 通过，保留已有大 chunk 与依赖注释提示，没有关闭检查 |
| `node scripts/region-flow-check.mjs` | 最终七组地图流程通过，无 pageerror |
| `node scripts/final-detail-check.mjs` | 96辆，三窗口实际进入16.4街区LOD、3×核心半径上限10px、两个真实桥隧片段播放通过；无pageerror，见 `browser-detail-final.json` |
| `node scripts/pages-delivery-check.mjs` | 最终六组非地图流程通过，无 pageerror |

沙箱 Vitest 遇到临时 SSR 文件 ENOENT 时按权限规则重跑本机测试；没有删除失败用例。真实源集成测试在并行高负载下超过原 5 秒阈值，保留全部断言并给该单项 30 秒时限，最终通过。

## 性能、真实性及尚未完成项

- 384 辆完整全天配对在多浏览器与测试并行的本机环境中，最终首屏就绪记录为 92.13 秒；第一轮为 78.56 秒。前者已统一空间赋值版本、消除了激活时重复匹配。该数据包含生成、Worker 结果传输、查询与地图加载，**仍有明显冷启动成本**，不声称秒开或指定帧率。96 辆额外细览/尺寸验收首屏为 40.76 秒；小规模不能冒充 384 性能。
- 独立 Node 样本：14 个区域匹配器编译 11.86 ms，2000 条已加载道路匹配 43.07 ms；不能当作浏览器播放帧率。未完成 960 辆负载验收，不声称该上限已通过演示设备验证。
- LS-01、LS-06 的完整闭合面仍未完成，需要可靠 GIS、可配准完整附图或补齐来源链；当前显示明确缺项，未用随机线、凸包、旧稀疏假面或其他区域数据冒充。
- SD 只覆盖本地已经取得且可核验的部分桥隧来源，不宣称武汉全部桥隧或完整法定三环控制范围；无连接/无合法返程的路线保留缺失原因。
- 30 米是演示走廊匹配容差。几何相近的上下层道路仍可能落入同一分析容差，不能把二维匹配当作真实政策道路准入结论。专用桥隧 OD 已另外核验真实桥隧来源。
- 本轮复用了独立主次路结构辉光，没有增加按每帧活动量改变道路亮度的外部交通模型；路网颜色不表示实测拥堵。
- 只有演示运营能源 CO₂ 参数；未接真实排放因子、扩散或健康模型。Excel/SHP/ZIP 解析和情景历史跨刷新存储仍按已有能力限制说明，未伪造支持。
- 未连接生产数据库、上传真实轨迹、部署公网或放宽脱敏/发布白名单。所有截图均来自本轮本地实际运行页面。
