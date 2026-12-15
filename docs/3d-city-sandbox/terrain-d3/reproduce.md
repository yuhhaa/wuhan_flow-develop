# D3 启动、数据重建和回退

在项目根目录执行以下命令。预览服务默认仅监听本机 5315，工作目录必须为 `web`。已有候选构建和瓦片可以直接用于预览。

```powershell
Set-Location 'D:\school\前端2\web'
node scripts/terrain-d3/serve.mjs
```

[进入 D3 三维工作台](http://127.0.0.1:5315/workspace#city) · [从原二维布局进入](http://127.0.0.1:5315/workspace)

打开「自然地理与业务图层」，用「山水取景」切换五个机位。「全域实体地形」关闭时使用 D2 的地表和两个局部地形适用区。「显示示意建筑」独立控制已有示意街坊。「演示布局」可收起两侧面板；旋转、缩放及底部时间轴仍在同一地图上工作。

## 离线重建

```powershell
Set-Location 'D:\school\前端2'
python web/scripts/terrain-d3/generate.py
python web/scripts/terrain-d3/align.py
python web/scripts/terrain-d3/roads.py
python web/scripts/terrain-d3/quality.py
python web/scripts/terrain-d3/water-check.py
Set-Location web
node scripts/terrain-d3/build.mjs
node scripts/terrain-d3/serve.mjs
```

生成器使用 Python、NumPy、SciPy、Pillow、Shapely 和 pyosmium，剖面图使用 Matplotlib。依赖沿用项目现有 GIS 环境。制作输入包括五幅 GLO-90、13 区边界、冻结水绿面，以及湖北 OSM 快照、建成用地和原有道路网络。每幅高程文件在拼接前核对 SHA-256、坐标原点和源格距。

|用途|本地路径|
|---|---|
|高程源、行政区及水绿矢量|`tmp/terrain-water-audit/{dem,districts.json,osm.geojson.gz}`|
|农田来源|`tmp/citywide-lod1-audit/ranges/hubei-261201.osm.pbf`|
|建成用地与冻结路网|`tmp/city-procedural-assets/land.ndjson`、`web/public/geo/citywide-network.json`|
|D3 运行资产|`tmp/terrain-d3-assets-v2/{keys.json,joined,surface,roads,flat.png,empty.png}`|
|离线中间件|`tmp/terrain-d3-assets-v2/{dem,fields.npz}`|
|D3 应用与索引（发布文件见构建目录的 `runtime-files.json`）|`tmp/terrain-d3-build`、`web/scripts/terrain-d3/{relief-index,roads-index,sites}.json`|

服务在进程内复用 D2 已有静态资源处理器，读取相同工作区内的冻结资源。迁移预览须保留既有 D2、2A、地标、自然地理、回放及相应历史构建目录的结构。复用只读数据文件，无须同时运行 D2 服务。此交付没有复制真实 GPS 或私有配置。

本版在线读取的 830 张地形 PNG 共 15,461,346 字节，247 张晕渲 PNG 共 3,743,785 字节，35 个道路 JSON 共 3,924,474 字节。此处统计磁盘有效负载，单个视口按需加载。道路并发上限为 3，原始分块字节缓存上限为 16 MiB，解码对象和空间索引另占内存。原生 DEM 和晕渲各限定两张退场缓存，视野内瓦片和渲染目标的实际占用另见浏览器测量。

## 浏览器复测

```powershell
Set-Location 'D:\school\前端2\web'
node scripts/terrain-d3/verify.mjs entry gallery video field-check continuity:D2 continuity:D3 picking paired endurance:acceptance-endurance.json
python scripts/terrain-d3/report.py
python scripts/terrain-d3/manifest.py
npm run typecheck
npm run lint
npx vitest run --maxWorkers 4
```

配对脚本读取 `production-pairs.json` 跳过已有组。重新独立测量前，将现有测量文件另存归档。不要同时运行多个 Edge 性能场次。暂时关闭网络底图的 DNS 访问，保留本地业务、统计、真实轮廓和示意建筑；只有明确标为关闭示意的诊断组切换该开关。进程数据采用 Windows `PrivateMemorySize64`，报告中的 MiB 按 1,048,576 字节换算。

## 回退

当前页面可关闭「全域实体地形」即时对照。退出 D3 服务时，在启动它的终端按 Ctrl+C。独立启动已冻结的 D2 使用以下命令，然后访问 [D2 原工作台](http://127.0.0.1:5314/workspace#city)。

```powershell
Set-Location 'D:\school\前端2\web'
node scripts/city-procedural/serve.mjs
```

既有文件的改前副本在 `tmp/terrain-d3-before/`，按项目相对路径存放。源码回退时先比对 `changes.csv` 当前哈希和备份哈希，再恢复相应文件；有后续编辑的文件应逐段合并。普通构建默认关闭 D3。
