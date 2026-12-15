# 武汉城市沙盘 · 第一阶段灰模验收

2026-12-08。地图工作台已接入黄鹤楼、武汉长江大桥和江汉关大楼三个独立 GLB。首版可用于演示地标位置、道路配准和合成车流。桥面采用与交通图层一致的相对零面，绝对高程、实际净空及精细桥体仍需资料。

## 打开与操作

1. 打开[本机地图工作台](http://127.0.0.1:5256/workspace)，点击地图右侧工具栏顶端带 **2D** 的地图按钮。按钮变为 **3D**，地图保留中心、缩放和方位角。
2. 在“武汉城市沙盘”标题下选择地标定位。点击模型可识别地标并查看标高说明。右键或 Ctrl 拖动旋转和倾斜，滚轮缩放，视角面板可回正北或俯视。俯仰到 0° 后仍可查看沙盘。
3. 建筑、粒子、区域和道路亮灯沿用工作台图层控件。点击 **3D** 回到二维。业务选区、播放和规划路线继续使用同一套工作台状态。

![二维工作台](evidence/01-2d.png)
![生产预览中的黄鹤楼灰模](evidence/09-production.png)

## 地理、模型和使用权

| 地标 | 配准方法与依据 | 灰模边界 |
|---|---|---|
| 黄鹤楼 | 下载 OSM way 81641900 v20 指定对象，标签为五层塔楼、高 51.4 m。由闭合轮廓外包框中心得到锚点 **114.2970471, 30.54707765**，以底边主角点确定朝向。轮廓中另有独立的入口节点。 | 五层体量、檐口、基座和屋脊均为原创示意。蛇山地形和细部尺寸待核。[源轮廓](../../web/scripts/city-sandbox/yellow-crane.json) · [OSM](https://www.openstreetmap.org/way/81641900) · [武汉市政府](https://www.wuhan.gov.cn/wwwz/ywwz_1/travel/tourist4attractions4an4incomplete4list/202110/t20211026_1819226.shtml) |
| 武汉长江大桥 | 直接使用当前路网两条分向 way 的全部 18 和 22 个坐标，保留两岸端点和弯折。灰模按每条中心线到对向中心线的距离确定示意带宽，沿外侧建立护边。 | 桥面顶相对既有车辆平面下偏 0.12 m，避免共面闪烁。该值、板厚和护边尺寸均为绘制参数。道路 way 含接近段；双层钢桁结构有文献依据，精确墩位、轨面、纵坡和两岸台基仍待核验。[道路一](https://www.openstreetmap.org/way/28908192) · [道路二](https://www.openstreetmap.org/way/455183575) · [武汉市政府](https://www.wuhan.gov.cn/ztzl/25zt/qiao/whzjdq/index.shtml) |
| 江汉关大楼 | 原始 OSM way 128400530 的 U 形平面与本地发布轮廓逐点一致。按建筑史资料中的北侧主立面及本地长边放置钟楼和示意列柱；不依赖门牌或景区地址定位。 | 采用第一阶段选定的 45.85 m 总高参考值，现场评测前保留不同文献的高度口径差异。四面钟盘、分层比例和立面为示意。[OSM](https://www.openstreetmap.org/way/128400530) · [建筑史研究，图 17 与正文](https://libap.nhu.edu.tw:8081/Ejournal/4052000901.pdf) · [武汉市档案馆](https://www.whda.org.cn/dawh/whjy/202512/t20251223_2699298.shtml) |

模型以米导出，glTF 的 +X 向东、+Y 向上、+Z 向南。每个资产的锚点、朝向、标高说明、局部包围盒、版本、LOD、字节数和来源均在[资产清单](../../web/src/map/sandbox/landmarks.json)。本机未在 PATH 或标准安装目录找到 Blender，灰模由项目脚本生成，后续可在 Blender 中打开。重新生成三个 GLB、建筑分块文件及资产清单，五份产物的 SHA-256 全部一致。

地理轮廓与道路源自 © OpenStreetMap contributors，派生几何随 ODbL 来源记录使用。艺术体块由项目脚本原创，无第三方模型或照片贴图。事实参考资料的图片权利未随模型转授。[OSM 许可](https://www.openstreetmap.org/copyright)

## 渲染与业务隔离

MapLibre GL JS 6.10.0 的 `render(gl, options)` 将本帧 Mercator 矩阵传给独立加载的 Three.js 0.180.0 模块。模型锚点由 `MercatorCoordinate.fromLngLat` 定位，米制缩放按纬度计算。地标合并同材质网格，使用宿主 canvas、WebGL2 上下文与深度缓冲，在 `road-center` 前插入。deck.gl 9.4.0 继续提交既有头部、轨迹和业务叠加。绘制关闭自动清屏，恢复宿主帧缓冲与视口；模型就绪只请求地图重绘。退出时取消未完成的读取，释放几何、材质与 renderer，保留宿主上下文。

沙盘依旧使用实际 OSM 建筑面做普通挤出。汉口原包的 548 栋中，547 栋保留原轮廓、高度及来源，江汉关由独立模型接替。依据稳定的 way/ID/部件/规则版本选择分类颜色。原始 way 可回查原标签；缺层数和高度的建筑沿用明确标注的示意口径。在线挤出层在本地建筑提取范围和黄鹤楼锚点处避让，其他区域沿用底图。屋顶分型、relation 内院的新增数据导入以及经校准的分类层高属于后续阶段。

## 实际验收

| 检查 | 结果 |
|---|---|
| 桥面配准 | 独立读取最终 GLB 的顶面三角形，用 MapLibre 坐标换算逐段检查两条有向轴线。38 段 × 5 次取样全部落在顶面内，包含道路接点与端点。此项核验的是导出几何与已发布路网的一致性。 |
| 实际桥上运动 | 从 2,000 辆固定合成车的已发布日程选出 `SYN-DAY-0351`，对应 `osm-455183575-forward`。在原有时钟约 00:35:37 至 00:35:41 回放，确认该 ID 进入真实渲染列表，并截取位置变化。 |
| 相机与绘制 | 检查顶视、45°、60°及相反方位，黄鹤楼与江汉关可分别定位、点击识别。验证建筑、粒子、区域及道路照明设置，重载本地样式后地标恢复。 |
| 业务连续 | 暂停时切换后时刻、播放状态、数据集和选区一致，相机中心/方位/缩放在浮点容差内一致。播放中切回二维，时钟继续前进。通过规划页“在工作台叠加此路线”发送真实计算结果，切换前后 GeoJSON 路线坐标逐项一致。 |
| 回退与离线 | 阻断所有非环回 HTTP 请求，本地资源完成加载；单独阻断一个地标文件时自动回到二维并给出重试提示。恢复后可重新进入。另用最终生产预览检查三份 GLB、普通建筑、Three.js 分包全部 HTTP 200。 |
| 生命周期 | 连续十轮切换，宿主地图对象恒等；返回二维时自定义层均已移除。每次采样均为页面 2 个 Canvas、1 个页面 Worker、1 个待调度 RAF。该统计不覆盖驱动层显存。 |

[江汉关 45°](evidence/02-customs-45.png) · [黄鹤楼 60°](evidence/03-tower-60.png) · [桥面顶视](evidence/04-bridge-top.png) · [桥面 45°](evidence/05-bridge-45.png) · [反向 60°](evidence/06-bridge-60-opposite.png) · [桥上车辆前一帧](evidence/07-bridge-vehicle-a.png) · [后一帧](evidence/08-bridge-vehicle-b.png)

## 性能

同机 Edge 158.0.4370.61，1440 × 900，2,000 辆合成车，外部底图请求被拦截。二维启动取三个全新浏览器上下文的中位数，前测使用修改前已有的生产构建，后测使用本轮生产构建。旋转测量在开发构建对 MapLibre 的实际 `render` 事件计时，持续播放并在 4.2 秒内转动 140°。

| 指标 | 前测或二维 | 后测或三维 | 判断 |
|---|---:|---:|---|
| 二维首个可播放时刻 | 1.474 s | 1.461 s | −0.9%，均从导航开始计至点击播放后游标移动 |
| 二维完整 2,000 辆统计可见 | 7.065 s | 7.748 s | +9.7%，接近 10% 门槛；三轮样本不足以解释波动原因 |
| 播放中旋转，提交帧间隔 P95 | 10.0 ms | 9.8 ms | 各 503 个间隔，本机短测达到 33 ms 目标 |
| 二维请求地标 GLB | 0 | 0 | 只在打开沙盘后加载 |

首批 GLB 合计 **141,332 B**，本地建筑 **307,775 B**，三维 JS 分包 **573,938 B**。三项合计 **1,023,045 B**（未压缩文件大小），低于 4 MiB。该值不含已有底图、业务数据与浏览器开销。统计变化接近门槛，竞赛展示机宜优先复测完整统计就绪时间、长播帧间隔和 GPU 显存。[前测](evidence/before.json) · [后测](evidence/after.json) · [交互与帧间隔](evidence/browser.json) · [生产资源响应](evidence/production.json)

## 工程检查与复现

在 `web/` 执行 `npm run typecheck`、`npm run lint`、`npm test`、`npm run build`，最终四项均通过。Vitest 共 **46 个文件、237 项通过**，含 3 项新增资产与桥面回归。首次全套测试因隔离临时目录 ENOENT 有 41 个套件加载失败，在正常临时目录重跑全部通过。构建保留现有依赖的 Rollup 注解提示。

* `node scripts/city-sandbox/generate.mjs` 从已登记的本地输入重建资产；运行时无需请求 OSM API。
* `node scripts/sandbox-browser.mjs` 对实际工作台做 Edge 回归并生成截图。该脚本使用全新上下文、固定合成数据和本地网络资源。
* `node scripts/sandbox-benchmark.mjs before` 与 `after` 分别对当时的生产构建取样。重新采样应先另存本次证据。
* `npm run preview -- --port 5256 --strictPort` 启动已构建版本。

## 变更与剩余问题

| 类型 | 文件（相对于 web/） |
|---|---|
| 依赖与现有工作台 | `package.json`、`package-lock.json`、`src/map/{TrafficMap.tsx,MapControls.tsx,map-controls.css}`；锁文件内既有依赖版本未变。观测点层增加样式重载恢复。 |
| 沙盘接入 | `src/map/sandbox/{cityLayer.ts,useCitySandbox.ts,landmarks.json}` |
| 模型输入与导出 | `scripts/city-sandbox/{generate.mjs,yellow-crane.json}`、`public/geo/city-sandbox/{bridge.glb,tower.glb,customs.glb,blocks.geojson}` |
| 验证 | `tests/city-sandbox.test.ts`、`scripts/{sandbox-browser.mjs,sandbox-benchmark.mjs}` |

工作区未初始化 Git。核心改动前文件在 `private/backup-city-sandbox-phase1/`，CSS 原文从本轮追加规则前的字节恢复；工程文件逐项摘要见[SHA-256 清单](evidence/changes.json)。截图与实测记录在本报告同级 `evidence/`。

优先待补的是桥面纵断面、桥墩定位、两岸可靠标高与核心区其余建筑面。取得这些资料后才能验收桥下净空和实地垂直配准。晴川阁留在第二批。本轮业务验收使用合成数据，真实 GPS 未重新采样或导入；现场在线底图、低端显卡、长时间显存占用和真实历史观测的空间精度未在本次测试中核证。
