# 武汉全域自然地理候选工作台 · 20261210-r1

打开独立候选工作台，点击右侧 **2D** 进入三维，再展开地图标题下方的 **自然地理与业务图层**。可直接取景武汉全市、木兰山或其余验收区域，也可拖动、旋转和缩放。水系、林地与低植被、公园边界、晕渲与木兰山高程、地标、建筑、道路、车流均有开关。二维环境图层需要主动开启。[本机工作台](http://127.0.0.1:5282/workspace) · [样区截图与可见要素](samples.md)

**本版保留在独立候选入口。木兰山实体地形的 GPU 私有内存超出准入预算。** 16 个工作台样区、全市鸟瞰和木兰山树冠近景均已在 Edge 中实际取景。地形 HTTP 503 故障注入时水绿与道路保留；修复了首次测试中图例挡住重试按钮的问题，最终通过页面按钮恢复高程。[性能与测试](performance.md) · [原始浏览器记录](evidence/gallery.json)

## 实际接入范围

|图层|已接入候选工作台|来源和边界|
|---|---|---|
|地形背景|13 区连续晕渲，z7–12 共 243 张 PNG。市界内 1,162,715 个源格点全部有效|5 幅 Copernicus GLO-90 DSM，原始 3 角秒，EGM2008 米。亮度来自地表坡度。城区沿用平面业务标高|
|实体山地|木兰山局部，27 张 z10–12 Terrarium，在三维近域自动载入并使用真实高程 ×1|相机回到城区或切回二维即撤除。源数据含树冠及构筑物。蛇山、龟山走廊继续沿用既有相对示意模型|
|水系|13 区均有 OSM 来源记录。19,469 个水面及池盆、1,694 条河道与沟渠。水面及池盆并集 1,207.61 km²|保留环、岛和源 ID。地表河渠使用线，暗渠不在地表描绘，季节水体及池盆采用虚线边界|
|植被及公园|2,040 个林地、1,903 个低植被地物，另有 921 个公园或花园管理范围。林地与低植被并集 423.24 km²|林地与草地、灌丛分色，公园以管理边界描线。OSM 未记录的植被、树种及季节覆盖仍未知|
|近景树冠|114,536 个可复现的**示意**树冠，按 543 个 z14 分块保存，只在三维 z15 及以上视域请求。森林范围内密度随分片与种子变化|位置由登记林地约束，避开已知道路、建筑及水面；木兰山采用已载入地形高程。株位、冠幅、树高均无逐株调查依据|
|建筑、道路及业务|沿用 2A T 版联合建筑、汉阳桥头和 Three.js 地标。在原工作台复用相机、交通时钟、车流和结果面板|2A 的制作范围仍有限，单个镜头可见建筑数为零是允许的；木兰山样区即为一例|

地形、水系、植被的统计分母各自独立。5 km 网格中，青山 16 个区内网格片有 14 个未命中显式植被，汉南为 30/40，新洲为 68/87。缺图斑区域仍显示地形和可用底图。更高分辨率的 DEM、裸地 DTM、当期水位、土地覆盖和实树资料均需另行核实。[逐区统计](../terrain-water-audit/districts.csv) · [网格缺口](../terrain-water-audit/grid-gaps.csv) · [空间复核及 37 个建筑待核验项](spatial-quality.md)

## 渲染和资源

一个 MapLibre 矢量源负责五种源图层，静态 MVT z7–14 共 2,755 张。晕渲为独立栅格源。按当前视域申请瓦片，MapLibre 原生瓦片管理器承担活跃、缓存、过期请求及 LRU 淘汰。关闭最后一个使用组才移除共享源。缓存 URL 带不可变版本号。已知空白单元返回合法的空 MVT、透明 PNG 或空点集，资源清单中有记录却丢失的文件返回 HTTP 404。纹理、DEM 或矢量故障各自降级；普通工作台和规划接口不依赖环境服务。

实例在既有 Three.js 城市场景内绘制，每个可见树片最多一个 InstancedMesh，共享树冠几何及材质。离开视域中止过期 fetch 并处置实例，退出三维撤下相应模型。不创建第二张地图或单独的动画时钟。来源、样区、MVT 编解码和实际建筑水面交叠均可复查。[来源及许可](source-ledger.csv) · [完整署名](../terrain-water-audit/notice.txt) · [空间核验](spatial-quality.md)

## 使用、复现与回滚

已有候选资源时，从项目根目录运行以下命令。服务仅监听本机。停止服务可使用 Ctrl+C。

```powershell
Set-Location web
node scripts/nature/build.mjs
node scripts/nature/server.mjs
```

数据归档内含版本化的 geo/nature/20261210-r1 路径。需要恢复暂存目录时，解压到项目的 tmp/nature-p1-r1。服务还使用原 2A T 的建筑数据和 R2 共用静态资源。静态服务器应沿用 server.mjs 的扩展名映射，对 .pbf 按 application/vnd.mapbox-vector-tile 和 Content-Encoding gzip 返回预压缩内容，保留 notice.txt。对已登记但损坏或缺失的瓦片返回真实错误。[候选资源包](wuhan-nature-20261210-r1.zip) · [逐文件资产 SHA-256](asset-sha256.csv)

从原始资产复现以下过程。Python 使用此前核验环境中的 pyosmium、Shapely、pyproj、SciPy、NumPy 和 Pillow；Node 使用项目锁定的依赖。

```powershell
$env:PYTHONPATH='tmp/citywide-lod1-audit/pylib'
python -X utf8 web/scripts/nature/surface.py
python -X utf8 web/scripts/nature/spatial.py
Set-Location web
node scripts/nature/vector.mjs
node scripts/nature/lakes.mjs
node scripts/nature/build.mjs
npm run typecheck
npm run lint
npm test
node scripts/nature/acceptance.mjs N --gallery
node scripts/nature/paired.mjs
node scripts/nature/acceptance.mjs N --tag=continuity --continuity --endurance
node scripts/nature/acceptance.mjs T --entry-only --tag=entry
node scripts/nature/acceptance.mjs N --entry-only --tag=entry
node scripts/nature/acceptance.mjs N --entry-city --entry-only --tag=city-entry
node scripts/nature/acceptance.mjs N --entry-mountain --entry-only --tag=mountain-entry
node scripts/nature/acceptance.mjs N --entry-only --faults --tag=fault-check
Set-Location ..
python -X utf8 web/scripts/nature/report.py
python -X utf8 web/scripts/nature/package.py
```

**回滚**只需停止 5282 候选入口，使用原 P1 工作台或原 2A T 构建。正式静态根、首批和 2A 瓦片目录均保留；独立构建脚本仅为候选进程开启 VITE_NATURE_P1。共享服务函数新增的 UI 目录参数为可选，旧测试命令仍选原目录。

|变更位置（相对项目根）|用途|
|---|---|
|web/src/map/TrafficMap.tsx，web/src/map/nature/|候选入口、原地图内图层控制、样区取景与独立生命周期|
|web/src/map/sandbox/cityLayer.ts，detailAssets.ts|共用渲染环境、地标/树冠可见性及实例释放|
|web/scripts/lod1/batch2-server.mjs|复用原 2A 资源时可选择候选 UI 根|
|web/scripts/nature/，web/tests/nature-layers.test.ts|瓦片制备、空间复核、构建、预览、单元和浏览器验证、打包|
|tmp/nature-p1-r1/，tmp/nature-p1-build/|独立的资源及 UI 构建产物|
|docs/3d-city-sandbox/nature-p1/|本次交付、截图、逐项测试和指纹|

[修改文件、最终 UI 和交付物 SHA-256](delivery-sha256.csv)
