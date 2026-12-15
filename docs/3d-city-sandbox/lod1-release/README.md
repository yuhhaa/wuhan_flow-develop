# 武汉首批 LOD1 建筑制作与工作台验收

2026-12-09｜候选数据版本 `20261201-r2`｜生产构建单独预览｜© OpenStreetMap contributors

**四个制作窗口合计选中 24,953 个建筑对象。** 24,951 个进入静态 MVT，其中 24,256 个可挤出、695 个保留为复核轮廓。黄鹤楼、江汉关大楼继续使用独立模型。旧三维层的 850 个面来自 848 个唯一对象，已经包含在本批中。武汉长江大桥保持原道路和模型配准。建筑只在快照有轮廓的位置出现。纸坊仍有明显缺口，现实建筑完整率需有独立底册才能计算。[版本清单](manifest.json) · [逐栋建筑表](buildings.csv)

## 在本机查看

**首批可在独立预览中使用，扩大制作范围还需通过内存验收。** 高空鸟瞰可查询 24,256 个可挤出建筑 ID，两江两岸中景由旧版 837 个增至 4,757 个。固定 2,000 辆负载下，八个移动镜头帧间隔 P95 为 11.0–18.9 ms，连续播放十分钟 P95 为 9.3 ms。实测中央采样区域首次出现本地建筑像素为切入三维后 842 ms。80 次交错启动对照中，冷进程首动 P95 由 2.211 秒变为 2.352 秒（+6.4%），新上下文两版均约 1.29 秒。[逐镜头性能、原始计数及测量口径](performance.md)

**未达标项是汉阳近景内存。** 统一两版截图和采样条件后，候选相对 P1 的渲染进程私有内存增加 **137.5 MiB**、GPU 进程私有内存增加 **175.4 MiB**，超过预设的 +128 / +64 MiB。第一次取景检查也观察到相同方向的差异。十次关闭后专属源已移除，Three 几何和纹理归零。保留的二维地图、浏览器缓冲及驱动分配仍占用进程内存。下一轮应在固定鸟瞰→汉阳镜头上拆测已解码建筑瓦片、GPU 缓冲和基础地图各自的增量，优先验证远景瓦片跨缩放驻留的影响。在这项预算复核前，继续用原生产资源服务正式站点。[首次候选取景原始记录](evidence/first-camera-pass/workspace-B.json) · [统一条件复测](evidence/workspace-B.json)

打开 [候选工作台](http://127.0.0.1:5268/workspace)，在地图右侧点击 **切换二维/三维**，展开 **首批建筑 · 取景与筛选**。在“制作窗口”选择主城两江两岸、沌口、阳逻或纸坊。已定位后可按行政区、建筑用途和最低高度筛选。点建筑可查高度来源，点“汉阳桥头”可查看与旧近景的交接。车流播放按钮和时间轴在屏幕下方。未选择的行政区仍可能有建筑，因为部分制作框跨区。

![四个制作窗口及其中的登记建筑轮廓](coverage.png)

| 制作窗口 | 选中主体 | 入瓦片 | 阅读结果 |
|---|---:|---:|---|
| 两江两岸主城 | 21,008 | 21,006 | 含武昌、汉阳、汉口。沿街体量与空缺并存，两栋地标另绘 |
| 沌口 | 1,945 | 1,945 | 居住及厂区可辨，边缘取完整建筑轮廓 |
| 阳逻 | 1,865 | 1,865 | 使用同日快照补充本地 XML 的缺口 |
| 纸坊 | 135 | 135 | 制作框大于立项时的 2 km 对照圆，原圆只统计到 6 栋 |

## 来源、归区与几何处理

基础数据为 Geofabrik 湖北月度 PBF，2026-12-08 获取，快照截止 **2026-12-01 20:58:13 UTC**。56,728,714 字节，SHA-256 为 `af20476662a63add65717b8dd39faf2c8c721eb8e77ac80410130ef34de531b8`。地理输入为 WGS84，距离、面积和概化使用 EPSG:32650，瓦片使用 Web Mercator XYZ。公开地理衍生数据库沿用 ODbL 1.0。分发时连同署名、许可、版本化瓦片、生成脚本和对应快照来源一起提供。[Geofabrik 月度快照](https://download.geofabrik.de/asia/china/hubei/hubei-261201.osm.pbf) · [OSM 许可](https://www.openstreetmap.org/copyright) · [瓦片许可文件](../../../web/public/geo/lod1/20261201-r2/LICENSE.txt)

- **对象归并。** 用 `way/id`、`relation/id` 连接本地 XML 与快照。31,876 个有效本地对象中，31,736 个同版、90 个快照更新、50 个仅本地。首批以快照为基准。按关系组装外环、内院和多个外环。仅在对应关系有效时去掉重复 outer way。四框取与框相交的完整面，按面内代表点归区。全市基准为 57,207 个可组装且可归区的主体。13 区表中的百分比分母是本区快照对象数，汉南沿用 OpenStreetMap“武汉经济技术开发区（汉南区）”的边界。[31,876 条版本匹配](versions.csv) · [13 区覆盖统计](districts.csv) · [制作框坐标与处理汇总](processing.json)
- **建筑部件。** 794 个首批部件中，756 个能唯一定位包含它的主体，LOD1 统一采用主体外壳。38 个无唯一归属的部件记录为待核验。源中发现的 3 个无法组装的面保留错误信息。最高精度瓦片解码后，24,951 个稳定 ID 与输入逐项相符。输入有闭合内院的 115 个对象均至少在一个瓦片中保有闭合内环，另有 4 个多外环对象。跨瓦片查询需要按 ID 去重。[部件及原始标记](parts.csv) · [独立解码校验](evidence/decoded.json)
- **522 对大于 1 m² 的建筑重叠。** 254 对落在首批窗口，竖向归属无法确认时双方保留轮廓。其余 268 对在首批之外，其中一对几何完全相同，保留规范 ID 映射。最大相交面积 41,861.13 m²，两面同形，其中一面有 `layer=2`，未进入本批。首批最大为 `way/927232886` 与 `way/927232887`，8 层零售面包含 40 层商业面，相交 11,702.24 m²。两面都有真实标签，从这些字段无法确定裙房、塔楼的上下关系，故两面均降为复核轮廓。每一对的版本、相交类型、双方面积占比和标记均在台账内。[522 对重叠清单](overlaps.csv)
- **水与路。** 对快照水面、公园及项目已发布的地面路中心线逐项求交。记录 36 条水面相交、268 条道路穿入、448 条公园相交。水面和地面通行关系无法判明时不作新增实体。公园可包含真实建筑，单独记录。该检查只覆盖已取到的水面、公园和运输路网，对所有便道、路宽、草坪及垂直净空没有完整底册。[空间异常逐项清单](spatial.csv)
- **近景水面复核。** `way/675341995`、`way/675341996`、`way/675341997` 与水面 `way/55455995` 分别相交 77.93、71.26、231.46 m²。候选版移交给瓦片复核轮廓，同一近景块其余 12 栋沿用原环、锚点、屋顶和立面生成方法，另存为版本化资源。这块在汉阳四块精细样板之外。旧墙、原 GLB 均有保留。[复核对象与替代路径](../../../web/scripts/lod1/legacy-water.json) · [可复现近景生成器](../../../web/scripts/lod1/legacy-detail.mjs)

## 高度、用途和视觉

2,717 个对象使用可解释的 OSM 高度标记，4,166 个由登记楼层和分类层高换算，18,068 个使用示意高度。登记高度本身没有现场测量精度保证。分类层高为住宅 3.0、办公 3.5、商业 3.6、公共 3.4、工业 5.0 米。缺失值按用途和稳定 OSM ID 取值。同区同类有至少 8 个高度或楼层样本时，以该组中位数约束示意高度。旧近景沿用相同 ID 的既有高度，使屋面与墙体对齐。瓦片保留 `uid/ver/use/kind/district/h/base/src/basis`，有原值时还保留 `raw_h/levels/roof`。14 个分类色按 ID 稳定分配。15,800 个对象用途仍为未知。LOD1 为平顶挤出，已核验窗口的近景资源才有坡屋面或立面细节。[建筑表](buildings.csv) · [高度异常清单](height-exceptions.csv)

高度清单含 342 个对象，一栋可有多个标记。27 个高层进入复核，311 个底部标高或竖向关系不足。0 高度与缺失值分别留存，超过现有楼层换算范围而具有有效高度的高楼保留登记高度。图面不会以 `layer=1` 推断架空一层的实际净空。

## 瓦片、接管与回滚

**独立试切发现并修正了一项远景几何问题。** r1 逐栋概化后，原交叠面积 ≤1 m² 的可挤出建筑之间新增了 113 对超过 1 m² 的相交，最大 44.215 m²。r2 对简化后超出原占地的 4,267 栋保留了原环。切瓦前在米制平面复算，这一类新增相交降为 **0 对**，全部 24,951 个远景几何有效，内环与外环数量保持一致。总占地由 28,886,578 m² 变为 28,866,418 m²，差异约 −0.070%。这些数字对应切瓦前的几何。MVT 整数网格仍有随缩放而变的量化误差。中近景 z12–15 的瓦片与 r1 独立试切逐字节一致。原试切的几何台账随报告保留。[r1 异常对](r1-comparison/far-adjacency.csv) · [r2 独立几何校验](evidence/geometry.json) · [分区面积及高度分位数](lod-area.csv)

首批共有 **2,623 个 PBF，14,320,221 字节**，其中 733 个非空、1,890 个为有效空瓦。空瓦填补 XYZ 包围矩形的索引空位。z9–11 按每个多边形在米制平面做 2 m 保拓扑概化。z12–15 使用原始轮廓。瓦片 extent 8192、buffer 64，z15 以上放大已有细瓦。单个 z9 瓦最大，原始大小 1,870,388 字节。全包逐瓦片路径与内容的 SHA-256 为 `ee66e0bf17d3fa8260b8df73cbe6d0804d26d58ae027c03eb7ce683e627b991a`。[可部署 XYZ 目录](../../../web/public/geo/lod1/20261201-r2) · [TileJSON](../../../web/public/geo/lod1/20261201-r2/tiles.json)

1. 二维启动走原地图。开启三维后，现有 MapLibre 实例创建版本化 vector source。两个 `fill-extrusion` 层分别处理 z9–13 和 z13 以上，复核面从 z13 起画轮廓。普通楼按视口取瓦，沿用 MapLibre 原生解码 Worker 和有界瓦片缓存。
2. 新源就绪后，在制作窗口遮盖在线底图的建筑挤出。z13 起旧样板提供自己的墙体和近景模型，MVT 排除同一批 ID。筛选开启时，旧混合街区网格退回可按属性筛选的 MVT 体量，独立地标继续显示。属性筛选复用现有源。
3. 退出三维或离开工作台时注销监听、移除本层和数据源。切页返回按原三维状态重建专属图层，保留工作台地图实例。元数据或瓦片报错时恢复基础图层，重新开启三维可以重试。MapLibre 对单个 HTTP 404 会尝试父子瓦片，因此发布前还需核实每个受管空瓦实际返回 PBF。静态部署建议对版本目录返回 `Cache-Control: public, max-age=31536000, immutable`、正确的 PBF 类型，路由器的 SPA HTML 回退应排除瓦片路径。浏览器缓存与进程内的 GPU/Worker 资源分别计量。
4. 旧 `web/dist` 和 `web/public/geo/city-sandbox` 保留原状，候选产物在 `tmp/lod1-release-r2`。本机可直接比较 [旧建筑模式](http://127.0.0.1:5268/workspace?p1-buildings)。同一运行版本也可只切回二维。需要恢复原发布时切换静态根到原 `web/dist` 即可。文件级备份含旧入口、编译包、既有建筑与地图接入源码，未对远程服务执行部署。[备份目录](../../../private/lod1-before-20261209)

## 复现和修改文件

### 实际操作与回归证据

| 检查 | 结果与证据 |
|---|---|
| 独立图层及接管 | 单独加载四个制作窗口。用相同真实建筑面重放底图挤出，确认窗口内无双画，卸载后恢复。分别注入 TileJSON 和单片 503，基础图层可见。此测试可断网复现。[独立 Edge 验收](evidence/isolated.json) |
| 实际在线底图 | 另用候选预览连接现有 OpenFreeMap 服务。在武昌测试镜头，接管前可查询 15 个在线建筑片段，接管后在线片段显示数为 0，本地显示 148 个唯一 ID，原始在线源仍有 20 个片段。移到窗口外后可查询 12 个在线建筑片段，切回二维后在线建筑恢复。此项独立于断网性能试验。[在线实测](evidence/online.json) · [在线工作台截图](evidence/online-core.png) |
| 工作台操作 | 实际点击制作窗口、切换行政区筛选、点击沌口建筑 `way/143496285`，显示 v2、OSM 登记高度 5 m。暂停状态切换十次，游标与四项统计一致。四次切页返回均释放并重新挂载三维专属源。使用同一张画布，保留车流、区域与已有地标。[楼栋识别](evidence/workspace-inspect.png) · [候选工作台原始测量](evidence/workspace-B.json) |
| 全天回放 | 同一业务实现逐小时核验 24 小时，去重车辆 2,000、单程 18,154、道路通过 375,865、逐点记录 9,173,609、总里程 162,158.5961 km。与冻结业务指纹一致。真实鼠标拖动、跨小时播放、暂停恢复、日期切换、筛选和统计索引 503 后重试均有记录。[24 小时指纹](evidence/parity-B.json) · [实际交互](evidence/interactions.json) |
| 规划和 GPS | 192 项冻结规划任务得到 561 个成功方案，逐任务核对路线指纹、出发、到达、驾驶、等待、距离、能源和估算 CO₂。真实 GPS 在单独启用的环回研究配置完成 6 项验证，含真实采样断点内车头消失、下一观测后恢复。公共候选预览使用合成交通负载，GPS 原始文件和截图保存在私有目录。[规划结果](evidence/after-1.json) · [脱敏 GPS 验收](evidence/gps-summary.json) |
| 工程及可回滚性 | 最终源码 TypeScript、ESLint、生产构建通过。Vitest 50 个文件、252 项均通过。一次中间并行试验有四项触及既定 5 秒时限，限制两个测试 Worker 后原断言、原时限通过。比对旧备份 270 个文件，并逐一核对候选构建中的 2,626 个瓦片目录文件。[最终构建](evidence/build-final.txt) · [最终测试](evidence/tests-final-2workers.txt) · [哈希核验](evidence/rollback.json) |

鸟瞰、中景和街区截图均取自完整工作台，右侧保留同日合成交通统计。纸坊的空白直接可见。[高空鸟瞰](evidence/workspace-overview.png) · [两江两岸中景](evidence/workspace-core.png) · [汉阳桥头](evidence/workspace-hanyang.png) · [黄鹤楼](evidence/workspace-tower.png) · [长江大桥](evidence/workspace-bridge.png) · [沌口](evidence/workspace-dunkou.png) · [阳逻](evidence/workspace-yangluo.png) · [纸坊](evidence/workspace-zhifang.png)

### 生产命令与文件

项目根目录的 Python 环境依赖沿用立项审查，Node 侧使用项目锁定的 geojson-vt、vt-pbf 与第二套 MVT 解码器。生成器先写暂存目录，已有同名瓦片版本必须通过摘要一致检查。任何新增区域或数据变化应使用新版本目录。下列命令在 PowerShell 运行。[立项时核验的 Python 依赖及数据指纹](../citywide-lod1/README.md)

```powershell
$env:PYTHONPATH = 'tmp/citywide-lod1-audit/pylib'
python -X utf8 web/scripts/lod1/prepare.py tmp/citywide-lod1-audit/ranges/hubei-261201.osm.pbf
Push-Location web
node scripts/lod1/tiles.mjs
node scripts/lod1/legacy-detail.mjs
node scripts/lod1/verify.mjs
node scripts/lod1/isolated.mjs
npm.cmd run typecheck
npm.cmd run lint
npm.cmd test
npm.cmd run build -- --outDir ../tmp/lod1-release-r2
node scripts/lod1/verify-release.mjs
node scripts/lod1/workspace.mjs
node scripts/lod1/workspace.mjs B --endurance
node scripts/phase3-p0-benchmark.mjs --lod1
node scripts/lod1/performance.mjs
node scripts/phase3-p0-functional.mjs B --p01 --lod1
node scripts/routing-round3.mjs after 1 --p01 --lod1
Pop-Location
python -X utf8 web/scripts/lod1/coverage.py
python -X utf8 web/scripts/lod1/geometry-qa.py
```

| 用途 | 文件及目录 |
|---|---|
| 数据制备与验证 | `web/scripts/lod1/{prepare.py,windows.json,tiles.mjs,legacy-water.json,legacy-detail.mjs,verify.mjs,verify-release.mjs,geometry-qa.py,coverage.py}` |
| 发布资源 | `web/public/geo/lod1/20261201-r2/`、`web/public/geo/lod1-detail/20261201-r1/` |
| 静态服务 | `web/vite.config.ts` 为版本化 PBF、TileJSON 和近景补丁提供 MIME 与不可变缓存。缺失瓦片返回 404。其他数据接口保留原有行为。[本机实际 HTTP 响应](evidence/preview-headers.txt) |
| 接入与交互 | `web/src/map/TrafficMap.tsx`、`web/src/map/sandbox/{lod1.ts,useCitySandbox.ts,detailAssets.ts,BuildingControls.tsx,building-controls.css}` |
| 浏览器证据 | `web/scripts/lod1/{isolated-entry.mjs,isolated.mjs,workspace.mjs,online-check.mjs,performance.mjs}`。旧 `phase3-p0-server.mjs`、`phase3-p0-benchmark.mjs`、`phase3-p0-functional.mjs`、`routing-round3.mjs` 增加独立候选或输出目录选项 |
| 交付与回滚 | 本目录的图、台账、测试证据，`private/lod1-before-20261209/` 旧文件备份，`tmp/lod1-release-r2/` 独立生产构建 |

关闭预览后可在 `D:\school\前端2\web` 重新执行 `npm.cmd run preview -- --outDir ../tmp/lod1-release-r2 --port 5268 --strictPort`。静态站点部署时可复制同一构建目录。将地图的所有同源资源置于站点根路径下，并在托管端配置版本缓存与瓦片 MIME。
