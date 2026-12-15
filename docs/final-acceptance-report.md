# WUHAN FLOW 全天政策模拟与全站验收

日期：2026-10-18。工作区 `D:\school\前端2`，本机开发入口 `http://127.0.0.1:5188/workspace`。

## 工程现状检查与修改范围

- 开始前已读取 README、phase1 待办、地图数据来源、数据配置验收、隐私边界、政策区域记录、package.json 与锁文件，以及 Provider、地图、建筑、相机、筛选、时钟、道路、原有模拟与全部测试入口。
- 当前目录及 web 子目录不是 Git 仓库；`git status --short` 返回 not a git repository。没有可报告的 Git 差异或提交，未初始化仓库、覆盖历史或执行 reset。未发现本工作区及父目录适用的 AGENTS.md。
- 保留 React 19 / TypeScript / Zustand / Vite / MapLibre 6.10 / deck.gl 9.4 / ECharts 和原深色界面。本轮未增加依赖，package.json / package-lock.json 未修改。
- 重点修改 `web/src/demo/`、`web/src/map/`、`web/src/stores/`、`web/src/timeline/`、`web/src/filters/`、四个页面及碳卡。新增 `web/src/simulation/`、跨格式导入模块、生成与验收脚本、对应测试；没有重建工程。

## 已实现的功能与口径

### 全天合成活动与政策计算

数据集 `demo_wuhan_daily_v1`；生成版本 `daily-v1.0.0`；默认日期 2026-10-18、seed 20261018、240 辆；可配置 24—960 辆。实际测试规模在下方记录，960 只是输入上限，不表示已完成该规模性能认证。

采用 Asia/Shanghai 午夜为统一原点，查询及回放覆盖 `[00:00:00, 次日00:00:00)`，末尾停止。日期控件重新生成对应自然日；位置按秒以下连续插值，5 分钟统计桶独立于动画帧。合成车辆拥有稳定标识、属性、有效路网起终点和独立行程表。48 个半小时时段机会按 `demandPeriods` 不同权重错峰生成；基础速度、道路类型、时段系数及稳定车辆差异共同决定速度曲线。所有这些是演示参数，未校准武汉真实高峰。

每次运输包含独立去程、配送停留、重新搜索的合法返程及下一次等待。行程不能按时执行、禁行无法绕行、最多等待4小时仍不可达或当天不能出发时，记录不可行，不删除需求、不放宽限制。车辆到站保持头部可见，尾迹仅保留最近回放秒。某些行程到达次日时仍按实际绝对日期审计，但当前播放器仅覆盖所选自然日，不提供多日连续回放。

基准与政策共用同一需求、OD、属性、seed、路网及速度设定。政策搜索先按道路时间估计检查，再用完整加减速曲线重新核验；独立 `validateJourney` 检查来源边、方向、节点连接、转向、实际边占用时间及返程衔接。穿区几何按每个边界交点分段检查，处理两端在区外、中间穿区、孔洞和单纯边界接触。最终边界通过时间按速度曲线的距离积分求解。

默认演示规则：LT-01 参考闭合面内，在 07:00—19:00 限制燃油或关键属性未知的货车；确认属性完整的假设纯电类别可豁免。支持改时窗（包括跨午夜）、占用或进入检查。规则版本包括日期、窗口及检查类型；有效期、车型、能源、车身、例外、来源、核验状态、几何与排除道路字段独立保存。桥隧没有自动获得豁免；只依已加载节点连接判断空间关系，不把二维相交当作有向连接。

**全部为演示假设，不是武汉官方现行政策。** LT-01 面来自工程按政策列名道路重建的参考轮廓，尚无主管部门正式 GIS 边界。其他片区的区域查询仍为固定合成车组，不表示政策面内精确活动或实测流量。起终点的允许等待位置也是演示假设，未核验真实停车许可。原 OSM 提取的转向限制覆盖不完整，不声称实际货车上路合法性。

### 地图、建筑与车流表达

本地 548 个真实 OSM 轮廓，WGS84 经纬度；6 个 OSM 来源高度、13 个楼层 × 3m 估计、529 个缺失高度用18m示意。`prepare-buildings.mjs` 区分缺失/无效/来源高度，识别米与英尺，处理 min_height；原始素材不变。显示设置可关闭示意拉伸，来源高度优先。来源 OSM height 也不等于已获测绘认证。

在线 OpenFreeMap 周边建筑增加 extrusion；render_height 可能来自估计，界面有说明。建筑开关与透明度驱动本地及在线图层，样式重载后恢复自定义源、建筑与道路。街区细览默认聚焦有本地建筑覆盖的三阳路车组；页面切换保留同一配置的相机。

远景按当前有向道路节点边及模式分组，颜色表达代表成员属性，用确定性代表成员的道路位置移动，保留权重、5分钟桶、数据集与查询标识。不会将网格中心作为车辆位置。zoom 14.2—16.2 平滑过渡到稳定哈希抽样的独立车辆；局部轨迹使用相同真实合成路径。显示采样不会改业务车辆、需求、通过事件或排放。远景设置像素可读下限，近景限制核心与光晕最大尺寸，二者与描边共同响应用户比例。

道路保持独立完整几何、默认关闭、手动常亮/仅播放时亮、主次道路分级与独立颜色。保留能源/车型/速度/运行模式着色、区域选择、日期时段、回放、相机、粒子设置、碳卡隐藏恢复与说明入口。无覆盖区域清空旧车流、统计标缺失，不能解释为零。

### 四个导航与计算能力

| 页面 | 当前能力 | 限制 |
|---|---|---|
| 地图工作台 | 全天统一时钟、连续多车辆状态、过滤、三尺度表达、建筑与道路、配对碳卡 | 地理专题覆盖为已取得片区；显示粒子数不是车辆总数 |
| 对比分析 | 同需求基准/政策、时间/区域/能源/车型筛选、行程/可达性/距离/时间/等待/通过事件/CO₂估算、小时与差异图、配对完成行程绕行距离、打开对应情景地图 | 区域统计为合成车组；差异不是已证实因果效果；时段统计采用活动交叠，不能把全局距离差都称为绕行 |
| 数据配置 | 原标准 JSON 与配套属性/区域流程保留；新增 CSV/对象数组 JSON/带时刻 LineString GeoJSON 的映射、单位确认、校验、预览、登记合成样例启用 | 任意未知/真实文件不能解除现有发布白名单；无服务器上传或数据库写入；不支持 Excel/SHP/ZIP、原始GPS自动贴路 |
| 环境与情景：环境分析 | 实际运行本地距离 × 分车型能源示意因子，显示配对基准/当前/差值/变化率、覆盖与版本；缺因子阻断 | 仅运营能源 CO₂ 演示边界，未接真实排放因子、扩散或健康模型 |
| 环境与情景：交通情景 | 配置日期、时段、筛选、规模、seed、准入时窗与检查方式；参数校验、Worker计算、取消、失败原因、会话历史、关联版本、同输入复现 | 本地合成模拟；无外部标定模型；历史最多12条且仅本次会话 |

CO₂示意参数版本 `demo-energy-co2-v2`：燃油轻/中/重型 0.32/0.68/1.05 kg/km；假设纯电用电上游 0.12/0.26/0.48 kg/km。均为工程演示设定，非经核验真实因子，不得用于正式排放核算。未知属性排除并披露公里覆盖；不把所有新能源都当作零排放。结果不是 CO₂e、浓度或健康收益；基准零时变化率空，排放增加保留负减排。旧独立演示包仍使用其原始尾气方法并标注；全天数据的地图碳卡、对比与环境页统一使用新的配对方法 `daily-query-v1-clipped-activity`。

### 数据接入与存储

新跨格式入口有独立的解析器和候选字段；时间可显式选择相对秒/毫秒、Unix秒/毫秒、带时区文本，速度 km/h 或 m/s，必须确认坐标与单位。校验实际内容的字段、坐标、时间单调、重复、速度、同车重叠和跳点。字段和单位配置可以保存/恢复，恢复后必须重新确认；错误阻止启用，警告需确认。新文件不覆盖当前配置；失败与取消保留旧数据。启用后配置还保留来源文件摘要、字段映射、单位与时间处理选项、校验报告与通过状态、schema/mapping/processing版本；数据说明可查看来源与校验摘要。上述文件内容与报告仅随本次会话存在，不写入服务器。

新增40条的登记合成跨格式样例，生成自已登记合成素材，独立标识不伪装为连续OD。浏览器文件内容仅在内存；保存配置只持久化非敏感元数据及白名单引用，跨格式会话文件刷新需重选。未向老师数据库、任何生产数据库、外部地图匹配或分析服务上传文件。

查询继续使用取消与 requestVersion 保护；情景使用 AbortController、版本和当前数据/筛选校验，迟到结果不得启用。历史运行保存输入快照、数据/区域/政策/方法版本和摘要，不跟随当前表单变动。

## 自动化与浏览器实际结果

| 实际命令 | 结果 |
|---|---|
| `npm run typecheck` | 通过，exit 0 |
| `npm run lint` | 通过，无错误及警告 |
| `npm test` | 17个文件、96项通过；原测试全部保留 |
| `node --test ../tools/csv-diagnostic.test.mjs` | 3项通过，仅合成诊断样例 |
| `npm run build` | 通过；主包约2.85MB、gzip约849KB，保留大小和第三方注释警告 |
| `node scripts/check-dist.mjs` | 33个产物检查通过，受控工具未进入，地图Worker存在 |
| `node scripts/daily-inspect.mjs --full` | 16组完整浏览器检查通过，无pageerror |
| 原生125%子检查 | 通过，DPR 1.25，CSS视口 1066×537，无横向页面溢出 |
| `node scripts/daily-inspect.mjs --full --production` | 4组生产包检查通过，无pageerror |

本机 Windows、Node 24.16.0、Edge 155.0.4283.62、Playwright、D3D11。开发服务5188，当前源代码构建后的生产预览4188；未复用旧5180/4173产物。在线瓦片最初受浏览器沙箱限制，获准本机浏览器命令后正常验证。未新增地图服务、密钥或上传车辆数据。

浏览器实际覆盖1920×1080、1440×900、1366×768及独立Edge临时配置的原生125%缩放。已执行实际运行 → 浏览器操作 → 截图 → 修正 → 再验证；修正了无覆盖车组错误报零、街区镜头落在无车位置、样式重载道路未恢复、配置切换相机归属以及确认框排版。原区域测试由“无车组=0”修正为“unconfigured/null”，保留断言并增加空几何断言，符合本轮明确的数据缺失要求；没有删除失败测试或关闭检查。

完整操作记录：[浏览器报告](screenshots/final-acceptance/browser-report.json)、[原生125%报告](screenshots/final-acceptance/native-125-report.json)、[生产报告](screenshots/final-acceptance/production-report.json)。16组主流程检查包括八个全天时刻、三种缩放、显示设置、道路独立、碳卡恢复、播放/暂停/倍速、鼠标旋转、页面往返相机、无覆盖、三窗口、样式恢复、环境缺因子、情景失败/取消/复现/历史、CSV启用与失败回退、切回全天数据、直接访问/scenarios。生产包另实际完成JSON和GeoJSON映射、校验、预览与启用。

### 可复核的默认结果

日期2026-10-18、seed20261018、240辆、全天、全部车型能源、默认07—19占用限制：两方案各6,330条有向去返程需求。基准可完成5,766条、不可行564条；政策可完成4,599条、不可行1,731条。基准道路距离7,164.63km，政策5,530.49km；政策等待189.50车·h。基准尾气/用电上游示意CO₂为2,174.104kg，政策1,684.882kg。489.223kg差异包括未完成需求和活动裁剪，**不是完成同等运输任务的实证减排，更不是实际城市政策成效**。具体数值绑定上述版本；修改输入应重算。

高空zoom12：68个聚合粒子表达可视范围内192辆；片区zoom15.1：105个过渡绘制单元关联83辆；街区zoom17：28个代表绘制单元关联29辆。混合过渡会同时绘制聚合和个体，同一车不能因此重复计业务量。全局查询车辆始终240，视口与显示数量只用于渲染。

### 实测性能边界

| 环境与操作 | 本轮测量 |
|---|---:|
| initial daily 240 load | 24.894 秒 |
| fleet48 | 5.028 秒 |
| fleet384 | 28.401 秒 |

另在384辆、1440×900环境记录90次RAF回调间隔，平均8.20ms、最大8.70ms。这是浏览器回调采样，**不是GPU呈现帧率或跨设备性能承诺**。尚未做960辆、10分钟堆内存趋势、其他硬件和浏览器认证。

### 本次网站截图

- 地图与立体建筑：[08:00](screenshots/final-acceptance/daily-0800-buildings.png)、[1920](screenshots/final-acceptance/workspace-1920.png)、[1440](screenshots/final-acceptance/workspace-1440.png)、[1366](screenshots/final-acceptance/workspace-1366.png)、[原生125%](screenshots/final-acceptance/workspace-native-125.png)。
- 缩放表达：[高空](screenshots/final-acceptance/traffic-zoom-12.png)、[片区](screenshots/final-acceptance/traffic-zoom-15.1.png)、[街区](screenshots/final-acceptance/traffic-zoom-17.png)、[道路独立](screenshots/final-acceptance/roads-without-particles.png)、[无覆盖](screenshots/final-acceptance/uncovered-region.png)。
- 业务结果：[政策对比](screenshots/final-acceptance/compare-results.png)、[交通情景](screenshots/final-acceptance/scenario-completed.png)、[环境估算](screenshots/final-acceptance/environment-result.png)、[缺因子](screenshots/final-acceptance/environment-missing-factors.png)。
- 数据接入：[CSV草稿](screenshots/final-acceptance/import-validation.png)、[CSV启用地图](screenshots/final-acceptance/import-activated-map.png)、[JSON实际校验与预览](screenshots/final-acceptance/production-import-preview-json.png)、[GeoJSON实际校验与预览](screenshots/final-acceptance/production-import-preview-geojson.png)、[JSON生产地图](screenshots/final-acceptance/production-import-json.png)、[GeoJSON生产地图](screenshots/final-acceptance/production-import-geojson.png)。

所有截图均由本轮实际网站产生；first-*和failure.png为早期修正痕迹，不作为最终通过证据。

## 实际修改文件

- 新增计算模块：`web/src/simulation/{daily,policy,store,emissionSummary,AnalysisControls,Results}`；`web/src/traffic/zoomTraffic.ts`、`web/src/map/Buildings.ts`。
- 地图与显示：`map/{TrafficMap.tsx,style.ts}`、`stores/displaySettings.ts`、`traffic/engine.ts`、`components/Settings.tsx`、`filters/Filters.tsx`、`timeline/Timeline.tsx`、`styles/global.css`、`emissions/CarbonBenefitOverlay.tsx`、`contracts/index.ts`，以上目录均在web/src下。
- 数据与模拟接线：`demo/{DemoOdSchedule.ts,DemoOdDataProvider.ts,generateContinuousDemo.ts,schedule.worker.ts,VehicleInstancePool.ts,DemoDatasetSwitch.tsx}`；`datasets/{configuration.ts,tabular.ts,TabularImport.tsx,trusted-assets.json}`。
- 页面：`web/src/app/App.tsx`及`pages/{Workspace,Compare,Datasets,Scenarios}.tsx`。
- 资产与脚本：`public/geo/buildings.geojson`、三个`public/packages/sample-import.*`，以及`scripts/{prepare-buildings,generate-import-samples,daily-inspect,daily-acceptance-core,daily-native-zoom,daily-production-smoke}.mjs`。
- 测试：新增`daily.test.ts`、`tabular.test.ts`、`scenario-state.test.ts`、`building-height.test.ts`，更新`regional-fleet.test.ts`缺失口径；更新README与本报告及截图记录。

登记跨格式样例可先运行原`generate-packages.mjs`，再运行`generate-import-samples.mjs`生成并登记；更新原样例后应按此顺序重建摘要。建筑单独用`node scripts/prepare-buildings.mjs --write`重建，不重写道路或原始OSM素材。

## 尚未完成与外部依赖

- 武汉全域获准路网、完整转向/货运限制、正式边界、现行政策核验及真实停车许可尚缺；本地演示不能代替这些资料。
- 真实车辆Provider、生产授权/伪匿名服务、老师源库、真实GPS自动贴路未接入，已有阻断保留。
- 真实排放因子与标定、扩散/健康/外部交通模型未取得或未接入，不能声称正式政策效果。
- 任意原始GPS点表的自动道路匹配、Excel与SHP/ZIP解析、多日连续回放、跨刷新恢复会话文件和情景历史尚未实现。
- 完整浏览器流程、原生125%、48/384规模及生产包检查已完成；其他设备、更大规模与长时间内存稳定性未充分验证。
- 未公网部署，未索取凭据，未连接生产数据库，未执行研究SQL，未修改原始研究数据。
