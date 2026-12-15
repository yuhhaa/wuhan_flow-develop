# 同一工作台中的武汉三维沙盘

13 区截图总览（本地留存 `evidence/districts.png`） · 本地可点击图库（本地留存 `evidence/districts.html`） · [逐机位记录](evidence/city.json) · [资源失败测试](evidence/fallback.json)

## 资源接入与细节层次

web/scripts/platform/index.mjs 使用原 Vite 配置叠加本地开关。assets.mjs 挂载 cityServer 的资产处理函数，不启用其网页或监听端口。地图加载 /trial-config.js 的建筑元数据，按视口请求 /geo/city-v1 下的 land、road、real、sim 矢量瓦片和 /geo/nature 下的自然地理资源。D3 的 DEM、地表和道路断面来自 tmp/terrain-d3-assets-v2，使用历史索引，覆盖外空片与索引内缺失文件区别处理。

| 观察尺度 | 路径与实际内容 |
|---|---|
| 城市鸟瞰（本地留存 `evidence/city-overview.png`） | web/src/map/nature/CityBlocks.tsx 负责城市场地、道路、真实轮廓挤出、程序化体块。按视口加载 MVT，主瓦片等级 8–14。全域缩放不强制装载地形高程 |
| 汉口滨江（本地留存 `evidence/hankou-3d.png`） | map/sandbox/lod1.ts、nature/blockMaterials.ts 和 CityBlocks.tsx 管理建筑筛选、细化外墙和屋盖。原程序化 LOD1/LOD2、真实 OSM 和重点建筑分层保留 |
| 近景街区（本地留存 `evidence/close-3d.png`） · 沌口厂房（本地留存 `evidence/dunkou.png`） | map/sandbox/cityLayer.ts 读取街区屋面、立面、工厂、地标及桥梁 GLB。Three.js 与 MapLibre 共用 WebGL 上下文。材质、纹理和几何按需管理 |
| 东湖磨山（本地留存 `evidence/east-lake.png`） · 木兰山（本地留存 `evidence/mulan.png`） · 两江桥头（本地留存 `evidence/rivers.png`） | nature/layers.ts、terrainD3.ts、roadSurfaceD3.ts。地形按缩放和起伏阈值预热交接，沿用 DEM、自然水系、湿地边缘、林地、公园与交通的原数据边界 |
| 规划叠加（本地留存 `evidence/routing-3d.png`） | OD0021 研究路线与车流同图，视口命中路线 229、道路 2,254、水面 129、公园 84、林地 40 和绿地 66 个渲染要素。逐边控件验证环湖路 way/795695385 桥梁层 1、海口二路 way/795695362 隧道层 -1。路线是地理叠加线，未新增地下剖面建模 |

浏览器收到 tower.glb、customs.glb、bridge.glb、bridge-detail.glb、woodland.glb、factories.glb 及街区细节资源。东湖、木兰山和两江视角均切入 terrain-d3-dem。地形高度用于显示，不将程序化立面、示意高度或道路显示层当成测绘证据。河湖和城区取景验证检查图层和渲染，未逐栋或逐水体验证空间精度。

## 13 区实测

每次从“武汉十三城区”下拉框选择，等待三维层、真实与程序化建筑、道路和自然矢量源就绪。断言目标区名称在建筑要素的 d 字段中出现，程序化图层非空且首个 MapLibre 实例仍在。以下为目标机位的渲染要素数，可能含相邻区、遮挡或瓦片重复，单个视口的 0 无法推断全区缺失。

| 取景原图 | 程序化 | OSM 轮廓 |
|---|---:|---:|
| 江岸区（本地留存 `evidence/district-01.png`） | 716 | 0 |
| 江汉区（本地留存 `evidence/district-02.png`） | 935 | 0 |
| 硚口区（本地留存 `evidence/district-03.png`） | 922 | 0 |
| 汉阳区（本地留存 `evidence/district-04.png`） | 495 | 0 |
| 武昌区（本地留存 `evidence/district-05.png`） | 277 | 0 |
| 洪山区（本地留存 `evidence/district-06.png`） | 208 | 8 |
| 青山区（本地留存 `evidence/district-07.png`） | 228 | 0 |
| 东西湖区（本地留存 `evidence/district-08.png`） | 353 | 71 |
| 汉南区（本地留存 `evidence/district-09.png`） | 85 | 139 |
| 蔡甸区（本地留存 `evidence/district-10.png`） | 667 | 884 |
| 新洲区（本地留存 `evidence/district-11.png`） | 701 | 0 |
| 江夏区（本地留存 `evidence/district-12.png`） | 287 | 0 |
| 黄陂区（本地留存 `evidence/district-13.png`） | 362 | 168 |

## 资源释放与回退

- 延用原来源的瓦片缓存、可见模型列表与释放流程。D3 路面断面在缩放 12 以上且地形生效时读取，最多 3 个在途请求，16 MiB 数据上限。退出视口撤销无用请求。
- 硬件并发数不超过 4 的设备关闭抗锯齿。低核或偏好减少运动时限制像素比为 1、瓦片缓存上限为 64。仅作降级策略，本轮没有在真实低端设备上测量帧率。
- WebGL 初始化失败显示 SVG 行政区参考图，保留重试和经纬度输入，二维参考图不具备交互式地图的全部能力。Edge 禁用 WebGL 的测试通过。
- 对程序化建筑源模拟 HTTP 503 时回到二维，移除地形、地标及程序化建筑源，取消模拟错误后再进三维成功。历史独立候选无变更。

