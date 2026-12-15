# 道路辉光与碳减排浮层验收

2026-09-26，本机增量修改。工作区没有 `.git`，`git status` 返回非仓库；没有找到适用的 AGENTS.md 或实际存在的 V0.3。已依据 README、现有源码和锁文件实施，未重建项目、变更依赖、操作研究 SQL 或提交部署。

参考来自用户提供的四张视频截图。小红书短链访问失败，**未观看视频**。本记录的截图和录像均来自本工程运行中的合成演示。

## 使用

```powershell
cd D:\school\前端2\web
npm ci
npm run dev -- --port 5180 --strictPort
```

打开 <http://127.0.0.1:5180/workspace?dataset=demo_wuhan_v1>。默认启用「道路辉光」、青绿极光、5 回放秒短尾、浅青白粒子及「碳减排效益」卡。

1. 用「街区细览」查看建筑、连续道路和移动方向；点击播放/暂停、拖动时间轴。相机沿用原实现，总览仍适配完整车流覆盖。
2. 在显示设置的「道路与流动」切换辉光/简洁分析/轨迹细览三种显示预设，选择青绿、青蓝或紫光；这些选项不改变轨迹/聚合业务模式。
3. 关闭「显示流动粒子」，仍可看到查询涉及的道路。道路高亮也可独立关闭。
4. 成果卡的「口径」展示来源、假设、覆盖和计算边界；减号收起，地图内的恢复按钮重新显示。「成果浮层」提供背景 alpha、上下锚点和恢复位置。
5. 「数据配置」下载并导入 B 包，校验后启用；道路、时段、车辆筛选、完整统计和成果一起换到 B。

四项导航及 `/scenarios` 原「环境分析 / 交通情景」均保留。真实模型按钮仍按原逻辑禁用，没有用本次 demo 估算替换环境页业务逻辑。工作台仍只有概览/结构。

## 道路、粒子与数据口径

地理服务未更换：OpenFreeMap / OpenMapTiles 的 OSM 矢量底图，加既有本地真实 OSM 道路、建筑轮廓、水系。来源与许可沿用 [map-data-sources.md](map-data-sources.md)，署名常驻。没有新增道路、建筑或车辆。

`roadActivity.ts` 从已接受的完整 QuerySnapshot 构建道路集合，以道路网络版本、有向 edge_id、查询和区域版本关联。相邻轨迹点必须能在对应本地道路几何中验证，按所选时间裁剪，再合并同一几何原子段的重合区间。只高亮查询涉及的路径片段，不点亮整个 OSM 路网。不使用任意 GPS 弦线冒充道路；无法关联的片段提示限制，基础统计保留。

一个 GeoJSON source，四个批量 MapLibre line 层：所选时段背景线、外柔光、中光带、内细线。不是每辆车复制三条路径。相反方向重合时只画一套几何，**显示强度取两个方向中较大的桶计数，业务统计仍按方向分开**。片段连接使用圆端点/圆连接，宽度是屏幕像素，不是物理路宽。

| 层 | zoom 16 的宽度 | alpha | blur |
| --- | ---: | ---: | ---: |
| 背景线 | 1.25 px | 0.24 | 0 |
| 外柔光 | 14 px | 0.14 × 强度 | 5 |
| 中光带 | 5.2 px | 0.42 × 强度 | 1.4 |
| 内细线 | 1.8 px | 0.92 | 0 |

zoom 10、13 分别缩为约 26%、56%，zoom 16 以上限幅。圆角、低 alpha 避免路口叠白；没有全屏 Bloom、额外地图、扫描线或虚构 shader 参数。道路与粒子放在现有建筑层前绘制，粒子使用 `less-equal` 深度比较，未全局关闭深度测试。建筑高度未改：529 个无高度轮廓继续使用原有 18m 示意，并非本次新增真实高度。

默认色阶使用**当前五分钟桶的模拟通过事件数**，不是瞬时流量、拥堵或交通容量。A/B 登记演示包中，一个 render_id 定义为一个独立路段片段，非怠速片段最多有一次 passage event；同 ID 去重，事件按 `[start,end)` 计入。当前桶计数为 0 时关闭活动辉光，仍保留时段背景线。色阶采用平方根变换，上限来自完整查询全部桶，缩放/粒子抽样/每帧播放都不会重新归一化。

几何按查询快照及道路对象缓存，只在查询变化时上传；桶切换仅更新 feature-state。暂停、拖动、倍速、循环共享原单一播放时钟，没有新增业务 setInterval/RAF。时间拖动不保留旧桶过渡。

通过量视图在完成业务筛选后，按有向道路、桶和相同路径合并显示类别，仍调用原 weightedParticles 权重/余量/释放规则。按能源着色时恢复分类粒子，道路使用中性色；不存在多类线条混色再冒称分类的情况。默认最多 20 模拟车次/粒子，余量另计，5 秒短尾按回放秒计算，核心 1–4 px 限幅。样本不足时桶内某些时刻粒子可以很少或没有，保留道路结构，不为了持续热闹补造车流。

## 演示成果及边界

没有取得可供当前查询使用的真实环境结果 Provider、获准论文成果摘要或核算结果包。此次只启用独立 `DemoEmissionProvider`；真实数据无匹配结果时返回缺结果，**不会回退演示数值**。`EmissionSummaryAdapter` 是未来只读接入契约，不是已接通服务。

参数在 [demo-parameters.json](../web/src/emissions/demo-parameters.json)，复现样例在 [demo-emission-results.json](samples/demo-emission-results.json)。系数为交互演示设置，非官方排放因子：轻型 0.24、中型 0.60、重型 1.00 kg CO₂/合成车公里。合成 electric 类别在本演示专指假设纯电车，**仅尾气 CO₂ 假设为 0**，不代表真实所有新能源零排放。

计算使用同一查询完整片段活动集合：按 render_id 去重，按所选时间裁剪后以球面距离计算移动公里。基准为同一可算活动集合的「全部燃油假设」，当前为合成能源组合。未知能源或车型从两个可比集合同时排除，披露可算公里覆盖和排除片段数。不乘聚合粒子权重，不从画面粒子数推算。不包含怠速、电力上游、制造或生命周期。区域查询沿用原路段与区域相交选择契约，表示所选相交片段的活动，不宣称全部行驶距离严格裁剪在行政边界内部；部分覆盖也不外推到全区域。

减排差值 = 基准 − 当前；比例 = 差值 / 基准 × 100%，仅基准 > 0 有比例。负值显示「较基准增加」，实际零显示 0，零基准比例为 —，缺结果/不匹配为 —。内部 kg 保留原始精度，展示时 1000 kg = 1 t；当前仅实现 CO₂ 演示，不展示未经核算的 CO₂e、NOx、PM 等指标。

| 样例 / 原始时段 | 基准 kg CO₂ | 当前 kg CO₂ | 差值 kg CO₂ | 可算公里覆盖 |
| --- | ---: | ---: | ---: | ---: |
| A：2026-09-22 08:00–09:00 | 1950.09433249 | 766.68088822 | 1183.41344427 | 95.1% |
| B：2026-09-23 14:00–14:30 | 1056.75846384 | 0 | 1056.75846384 | 65.4% |

这些是合成配对演示，**不是实际政策成效**；B 的零来自已明确的合成纯电尾气假设，未知属性未纳入。卡片常驻来源和限制，小屏胶囊同样标记演示。

唯一时间模式是「所选时段合计」，不随播放累计。不提供假累计开关或用年度成果拆小时。查询/数据集/区域版本/时段/筛选必须匹配；加载中不展示旧数字。真实结果读取、研究摘要授权、正式模型均未接入。

浮层宽 280px（紧凑 260px，小屏同时开抽屉时 240px），背景 alpha 默认 0.65、blur 10px，文字不设置整体 opacity。不支持 blur 时使用更实背景。支持可靠上下锚点、恢复位置和小屏展开/收起，**未实现自由拖动**。小屏打开抽屉时，下锚点暂时夹取至上方，避免覆盖图例；关闭后恢复原锚点。位置相对 workspace，外层 pointer-events:none，只有卡片接收交互。设置沿用现有抽屉，没有新的后台表单。

显示版本迁移为 v2，保留 is3D，旧长尾/尺寸/代表比例改用新默认。仍只持久化原有安全显示偏好（尺寸、比例、尾长、is3D），其余新增显示选项是本次会话设置；数据持久化及受信包授权逻辑未修改。

## 源码改动

| 范围 | 文件 |
| --- | --- |
| 道路几何 / 桶 / 预设 | `web/src/traffic/roadActivity.ts`、`visualPresets.ts`、`engine.ts` |
| MapLibre 批量辉光 / deck 粒子 | `web/src/map/RoadGlowLayer.ts`、`TrafficMap.tsx` |
| 只读结果契约 / demo / 格式化 | `web/src/contracts/emissions.ts`、`web/src/emissions/{DemoEmissionProvider.ts,demo-parameters.json,summary.ts}` |
| 浮层 / 局部样式 | `web/src/emissions/CarbonBenefitOverlay.tsx`、`carbon-overlay.css` |
| 接入现有状态 / 页面 / 设置 | `web/src/stores/app.ts`、`web/src/app/pages/Workspace.tsx`、`web/src/components/Settings.tsx` |
| 查询版本字段 | `web/src/contracts/index.ts`、`web/src/datasets/configuration.ts` |
| 验证 | `web/tests/glow-emissions.test.ts`、`web/scripts/{glow-before,glow-inspect,road-glow-check,glow-zoom-check}.mjs` |

没有改写地图服务、相机算法、区域弹层、场景页面、导航、数据发布白名单、源地理素材、研究代码或依赖锁文件。

## 浏览器证据与视觉修正

真实本机 Edge 153.0.4234.48 / Windows 10 平台标识 / AMD Radeon 780M（ANGLE D3D11），Playwright 无头硬件 WebGL。1920×1080、1440×900、1366×768；原生 125% 缩放（隔离 Edge 临时配置，DPR 1.25、有效 CSS 1066×537），不是 CSS scale。浏览器访问本次 5180 Vite 服务，另以 4180 检查生产构建，不使用旧 5173 产物。

首轮观察：[first-detail.png](screenshots/road-glow/first-detail.png)。随后将年份、可算覆盖直接显示在卡片中，缩短卡片空白、简化图例，并在按能源模式明确中性道路。125% 设置抽屉截图发现卡片压住三维按钮：[修正前](screenshots/road-glow/settings-card-125-before-spacing-fix.png)。局部调整小屏抽屉锚点间距并加入 DOM 不相交断言，复查见 [修正后](screenshots/road-glow/settings-card-125.png)。没有移动相机或改全局字体掩盖遮挡。

| 内容 | 实际证据 |
| --- | --- |
| 同 1440×900、08:22:30、细览相机对比 | [修改前](screenshots/road-glow/before-detail.png) / [修改后](screenshots/road-glow/after-detail-1440.png) |
| 默认总览 | [修改前](screenshots/road-glow/before-overview.png) / [修改后](screenshots/road-glow/after-overview-1440.png) |
| 青绿辉光 / 成果卡 | [1920](screenshots/road-glow/default-1920.png) / [1440](screenshots/road-glow/default-1440.png) / [1366](screenshots/road-glow/default-1366.png) |
| 紫光 / 简洁分析 | [紫光](screenshots/road-glow/violet-alternative.png) / [简洁分析](screenshots/road-glow/analysis-preset.png) |
| 关闭粒子后道路仍在 | [截图](screenshots/road-glow/roads-without-particles.png) |
| 客户演示布局 | [1920](screenshots/road-glow/presentation-1920.png) / [125%](screenshots/road-glow/presentation-125.png) |
| 小屏区域搜索与成果卡 | [展开](screenshots/road-glow/region-card-125.png) / [滚动](screenshots/road-glow/region-scroll-125.png) / [搜索](screenshots/road-glow/region-search-125.png) / [空结果](screenshots/road-glow/region-empty-125.png) |
| B 切换 / 无覆盖 | [B](screenshots/road-glow/dataset-B.png) / [无覆盖](screenshots/road-glow/uncovered-no-stale-results.png) |
| 环境 / 情景原页 | [环境](screenshots/road-glow/environment-preserved.png) / [情景](screenshots/road-glow/scenarios-preserved.png) |
| 在线底图失败 | [本地降级](screenshots/road-glow/local-fallback.png) |

[12 秒实际地图录像](screenshots/road-glow/map-playback-12s.webm) 由原 WebGL canvas.captureStream + MediaRecorder 录制，**只含地图画布，不含 DOM 卡片/面板**；完整界面以上述截图为准。已另用 video 解码检查（1440×836，有实际视频帧），[解码画面](screenshots/road-glow/recording-decoded-frame.png)。动画测试比较两个不同回放时刻的地图像素，暂停后重复像素相等；见 [时刻一](screenshots/road-glow/moving-t1.png) / [时刻二](screenshots/road-glow/moving-t2.png)，不是用静态截图冒充播放验证。

浏览器自动检查还覆盖：关闭粒子仍有道路；无粒子同桶播放几何不变；桶前进/回退复现；镜头不改色阶上限；粒子比例/大小/配色/辉光不改合计；区域/能源/车型/模式过滤与卡片同 query_id；空区清旧结果；60 倍速循环不累计；B 下载→导入→校验→启用；四导航及环境两 Tab/刷新；返回单地图和 3 个时钟订阅，无增长。

完整实测 JSON：[browser-report.json](screenshots/road-glow/browser-report.json)、[zoom125-report.json](screenshots/road-glow/zoom125-report.json)。首轮沙箱无法访问在线底图；申请放行原有公开底图后完成在线验收，另外主动中断在线请求测试明确降级。开发诊断不含身份、原始记录或密钥，生产构建不暴露 road-activity 属性。

## 命令、版本和性能

| 实际执行命令（web 目录） | 结果 |
| --- | --- |
| `npm run typecheck` | 通过 |
| `npm run lint` | 通过 |
| `npm test` | 4 个文件、41 项通过；新增道路/成果测试 12 项 |
| `node --test ../tools/csv-diagnostic.test.mjs` | 3 项合成 CSV 诊断测试通过 |
| `npm run build` | 通过；最后一次 Vite 构建 10.59 秒 |
| `node scripts/check-dist.mjs` | 24 个构建文件检查通过；受控诊断标记未进入客户包，MapLibre worker 存在 |
| `node scripts/road-glow-check.mjs` | 12 组浏览器检查完成，pageerror/console error 为 0 |
| `node scripts/glow-zoom-check.mjs` | 125% 区域搜索、卡片、抽屉、演示布局和视频解码通过 |
| `node scripts/glow-inspect.mjs http://127.0.0.1:4180` | 本次生产构建总览/细览通过；开发 road-activity 属性不存在，成果卡正常 |

构建有非阻断提示：主 JS 约 2.784 MB（gzip 824.93 kB），超过既有 chunk 警告阈值；依赖 zod 的两处 PURE 注释被 Rollup 移除。未关闭警告或类型检查。此次没有为局部视觉改动引入依赖，也未对原有大包拆分作范围外重构。

最终构建入口 `index-Dpcvo5C9.js`，SHA-256 `33f821d0355baa1b745990fa6292569341a2cbeea5edc71d16a1f42ac69681c7`；CSS `index-DDq5MDgL.css`，SHA-256 `75c54a6bb8584b1f95581c5947ab3f7e3d6817bae498694d50a715b8e0bda3a6`。生产截图：[总览](screenshots/road-glow/production-overview.png) / [细览](screenshots/road-glow/production-detail.png)。版本来自实际 `dist/index.html` 与文件哈希，不是虚构 Git 提交号。

同一 A 查询（18,000 段 / 16,564 个通过事件），图层几何涉及 270 条本地道路、452 个有向 ID，合并成 1,888 个不重复几何原子段、3,776 顶点。默认完整时段建立 5,078 个带权显示粒子；08:22:30 活动 433 个、活动路径 3,200 顶点，旧版同一时刻活动 1,018 个。这里是完整查询/活动绘制集合规模，细览镜头只看其中一部分，不把视野外要素数冒称屏幕实见数量。关闭粒子后高亮集合相同。

固定 1440×900 细览中，从全量新快照构建道路并分桶实测 158.2 ms（一次/查询），后续不每帧执行。12 秒播放同时录制 canvas，采样到 1,439 次 rAF，平均间隔 8.34 ms、P95 8.5 ms；**这是该机器的浏览器回调间隔，不是 GPU 完成帧率保证**。浏览器报告 16 逻辑线程、deviceMemory 32；JS 已用堆从约 147.0 MB 到 165.9 MB，包含录像缓存，不等于进程/GPU内存，也不能据此认定长期无泄漏。两处时刻检查为 08:22:37 和 08:22:48，暂停后图像冻结。视角 zoom 15.9 / pitch 52° / bearing −25° 与修改前一致。

125% 最终抽屉状态：视角按钮右边界 422.4 CSS px，卡片左/右边界 429.6 / 669.6，工具条左边界 690；不相交。搜索区 bottom=287、列表 top=287/bottom≈471.4、底部区 top≈471.4；仅列表滚动，首项在搜索下方。详细矩形见原始 JSON。

浏览器脚本需要已启动开发服务及可访问 OpenFreeMap；`glow-before.mjs` 是本次改动前截图采集脚本，不要在新代码上重跑覆盖前图。旧 `config-acceptance.mjs` / `region-config-acceptance.mjs` 本轮没有单独全量重跑；本次脚本实际执行了 B 的完整导入激活、类别/区域筛选、原导航和场景页回归，原单元/集成套件均重跑。

未测：跨设备稳定帧率、长时间内存稳定性、超大规模压力档、离线全武汉覆盖及移动触屏设备。没有宣称所有设备 60fps。没有生产数据和核算成果可供本轮验收，数据库**未直连**，真实模型**未接入**。
