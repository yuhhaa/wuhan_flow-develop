# 武汉十三城区程序化沙盘 · 首版候选

[打开本机三维预览](http://127.0.0.1:5314/workspace#city) · [普通二维起点](http://127.0.0.1:5314/workspace) · [浏览实拍与同机位对照](gallery.html) · [街区漫游](武汉街区漫游.mp4)

进入工作台后，右键拖动可旋转和俯仰，滚轮缩放。「自然地理与业务图层」提供十三城区取景和「显示示意建筑」开关。点击楼体可查 ID 和高度依据。右上角「演示布局」可收起两侧面板。底部原时间轴可继续播放 2,000 辆合成车。

## 已接入的场景

|建筑来源|规范主体|画面含义|
|---|---:|---|
|冻结首批和 2A|37,285|沿用原瓦片、已配准地标、汉阳及沌口近模和既有待核验标记|
|快照中新增入瓦的真实轮廓|19,921|归属来自修正后的规范 ID 表。保留内环和多面，使用项目已有分类及标高函数；拾取显示 OSM 高度、楼层换算或分类示意|
|新生成的整栋示意建筑|42,664|住宅组团 24,953 栋、外围院落 9,181 栋、工业厂房 5,169 栋、沿街商住 3,245 栋、商务塔裙 116 栋。全部使用独立 sim-v1 ID|

[各区数量](districts.csv) · [各区取景坐标](sites.json) · [未补建地块位置与面积](unfilled.csv) · [瓦片体量](tiles.json)

土地来自 8,020 个纳入绘制的 OSM 建成用地面。另有 1,622 个由道路围合推断的街坊，须邻近已登记建成用地，且周边至少有四个已识别的建筑轮廓。9,642 个地块记录之间可有空间包含关系。3,305 个地块分面在当前尺度、排除区和退距规则下没有新增示意楼，台账给出中心、土地来源 ID 和分面面积。快照未标用地且没有充分道路围合证据的地段仍保留原地表。无权威建成区分母，无法给出武汉现实建筑完整率。

## 场景与边界

按建筑内部代表点重新核对所有 9,642 个地块记录，有 1,305 个同时缺少真实和示意建筑代表点。洪山 272 个、新洲 225 个、黄陂 207 个。地块可能嵌套，部分与活动场地或其他禁建面重合，不能把这些数量换算为现实缺楼数。[分区核对](parcel-presence.csv) · [空白地块完整边界](urban-parcels-without-centres.geojson.gz)

- 街坊在 UTM 50N 中离线生成，布局依土地边界或附近道路切向定向。宽度、长短边、退距、楼层范围与外墙色系取自五类模板。普通建筑允许简化，商务体量为塔楼加裙房，住宅为有退层的板楼，厂房使用宽屋面。近景共用五种可重复立面纹理。窗口、板缝、庭院留白和推算高度均属示意。
- 独立 XYZ 瓦片覆盖 z8–14，近景复用最高级瓦片的网络字节。示意建筑源在继续放大时重新解析缩放相关的材质层，确保屋顶下的墙体可见。建筑主体先生成再裁瓦。缩放到 16.25 开启共享立面材质，退出三维或关闭示意层时移除对应 source、layer 和材质图像。四组新增 MVT 共 6,752 个 gzip 文件，合计约 22.21 MiB。进入二维时无需请求这些瓦片。
- 71,596 段本地道路地表几何补足离线场景，路幅随等级和缩放变化。现有车流、实际规划路径和区划使用原数据源。示意建筑及附属几何只进入 MapLibre 的渲染层。既有 Three.js 地标、树冠和 deck.gl 车流继续共用工作台相机。
- 地标和既有水绿沿用来源。全域地形背景沿用 GLO-90 DSM 晕渲；木兰山、磨山沿用当前候选的局部三维地形。普通城区继续用平面业务标高。近景窗格和材质不能当作实景查证，未采集楼高也不能用于尺寸量算。
- 在最终生产过程中，50 个历史库独有、现况未决的轮廓清退了 3 个原拟补建对象。最终整栋示意建筑间相交、穿已知道路中心线、与已列水绿及既有建筑排除面相交均为零。这个结果针对本地输入，不能排除实地漏绘道路或新增建筑。[几何检查](geometry-check.json) · [旧轮廓复核](archive-check.json) · [跨瓦逐 ID 核对](decoded-tiles.json)

## 数据与生成

- 湖北快照锁定 2026-12-01，SHA-256 为 `af20476662a63add65717b8dd39faf2c8c721eb8e77ac80410130ef34de531b8`。行政界、建筑、道路、地类及水绿衍生自 © OpenStreetMap contributors，采用 ODbL 1.0。几何输出为 WGS84，MVT 按 Web Mercator 裁片。[快照](https://download.geofabrik.de/asia/china/hubei-261201.osm.pbf) · [OSM 许可](https://www.openstreetmap.org/copyright)
- 坡度禁建筛选读取五幅 Copernicus GLO-90 DSM，阈值为坡度比 0.24，使用邻域最大掩膜预留一个格点，遇到无效高程即留白。沌口局部复用已有登记的 Sentinel-2 场地色调，其他街区均为程序化材质。[地形与水绿来源](../nature-p1/source-ledger.csv) · [厂区来源](../industrial-d2/sources.json)
- 生成程序、街区模板、材质、服务及浏览器测试在 `web/scripts/city-procedural/` 和 `web/src/map/nature/`。按 ID、输入几何和规则版本确定布局，新增真实建筑进入排除索引后，重跑会清退冲突示意楼。程序生成的建筑不并入真实建筑库存。

## 复现与回滚

最终状态为本机预览候选。汉口中景三轮移动播放最差 P95 为 25.1 ms。全域鸟瞰两轮 GPU 进程私有内存分别比 M2 高 74.47、74.74 MiB，超过 64 MiB 门槛。鸟瞰第一轮 Renderer 增量 217.98 MiB，街道近景第一轮增量 333.98 MiB，同样超出 128 MiB 门槛。测量可确定超额所在机位，尚不能单凭进程数值归因于某一张纹理。

Edge 实际拾取区分了真实 OSM 轮廓和整栋示意，筛选与示意图层开关联动。S0、S1、S2 的 283、365、275 个路线坐标在图层切换前后逐点一致。注入示意瓦片 HTTP 503 时，原有建筑层、单画布、08:00 游标和 2,000 辆车统计仍可用，重新开启后恢复近景墙体。近景材质层曾因最高级瓦片继续放大而缺墙，本轮已修复并在相同机位复核。[修复前](before-overscale/near.png) · [修复后](screenshots/近景立面.png) · [业务检查](business.json)

从项目根目录执行前三行，再从 web 目录构建和启动。正常使用预览无需重新生成。

```powershell
python web/scripts/city-procedural/extract.py
python web/scripts/city-procedural/generate.py
python web/scripts/city-procedural/check.py
Set-Location web
node --max-old-space-size=6144 scripts/city-procedural/tiles.mjs
node scripts/city-procedural/verify-tiles.mjs
node scripts/city-procedural/build.mjs
node scripts/city-procedural/serve.mjs
```

独立生产包在 `tmp/city-procedural-build/`，数据与可重制中间件在 `tmp/city-procedural-assets/`。本机服务还读取原有 T、自然地理、三地貌和厂区候选资源。退出预览可直接返回原工作台；项目普通构建未启用 `VITE_CITY_BLOCKS`。仅需退回真实轮廓时关闭「显示示意建筑」。公共文件的修改前快照在 `tmp/city-procedural-before/`，按差异恢复该改动即可，保留后续个人修改。[文件与哈希清单](changes.csv)

[直接进入与刷新复测](entry.json) · [录屏与解码记录](video.json) · [性能与验收](performance.md) · [同机原始测量](paired-performance.json) · [业务验证](business.json) · [实拍记录](gallery.json) · [现有测试](unit-tests.txt)
