# 武汉 13 区地形、水系与植被审查

**武汉已经有足以制作全市地形背景的数据。当前离线工作台的主要缺口是环境图层只发布了局部数据，以及城区模型尚未统一高程。** 本轮准备了全市 DSM、OSM 水系和植被，另建 16 个可切换样区。木兰山实载三维地形，其他样区先展示真实地形晕渲、水绿与现有建筑。正式工作台继续沿用原版本。[打开本机独立预览](http://127.0.0.1:5281/workspace) · [全域覆盖图](coverage-map.png) · [数据来源与许可](source-ledger.csv)

## 完成度与分母

| 主题 | 此前离线工作台 | 本轮准备到什么程度 | 尚缺的证据 |
|---|---|---|---|
| 地形 | 真实 DEM 覆盖 0 区，蛇山、龟山附近有示意起伏 | Copernicus GLO-90 覆盖 **13/13 区**，市界内 **1,162,715 / 1,162,715** 个格点有效；木兰山完成 z10–12 实际三维加载 | 90 m 级 DSM 难以分辨桥面、堤顶及楼下裸地。市内生产版真实地形仍为 0 区 |
| 水系 | 4 个水面，市内并集 **12.71 km²**，仅涉及江岸、江汉、汉阳、武昌 | 13/13 区有记录；水面及蓄水池并集 **1,207.61 km²**，占本次市界面积 **14.06%**；水路线去重 **2,419.64 km** | 小河、渠沟、季节水位、岸线精度未取得独立真值。原水面与快照水面的交集仅占后者 **1.01%** |
| 植被 | 28 个绿地面，市内并集 **1.26 km²**；另有 10 个公园面、局部林地模型 | 13/13 区有显式植被；林地与低植被并集 **423.24 km²**，占市界面积 **4.93%**；公园、花园管理范围另计 **97.72 km²** | 真实植被总量未知。农田、城市树冠、园内硬化和季节变化须用独立土地覆盖和影像复核 |

统计分母采用湖北快照中 13 条行政区 relation 的并集 **8,589.71 km²**。源几何以 WGS84 经纬度存储，面积和线长统一在 UTM 50N 米制坐标内计算。跨区对象按与区界的实际相交量分摊；全市统计先做几何并集，保留湖中岛和其他内环。14.06% 和 4.93% 都是相应地物占审查市界的面积比例。地物采集完整率仍缺独立分母。[逐区面、线实测](districts.csv) · [逐区 DEM 有效率](dem-districts.csv) · [原始资产范围](inventory.json)

![工作台现状与本轮源数据的地理覆盖](coverage-map.png)

另有按图层生成的高清图。旧水面位于约 114.276–114.342°E、30.546–30.626°N，普通绿地范围更小。八幅专题与道路、建筑位置、山峰点分别根据源文件绘制。[分层图件](maps/) · [已有道路、建筑、山峰与走廊示意范围](maps/context.png)

## 为什么会出现深色空白

- MapLibre 的 ground 是统一深色。在线 OpenFreeMap 提供 landuse、landcover、park、water、waterway 等矢量层。离线时本地替代物仅有上述几处水绿，既有工作台没有 raster-dem 地形源。本次实测阻断外部瓦片，在线服务的滚动覆盖情况未计入离线结果。[底图样式](../../../web/src/map/style.ts) · [在线恢复逻辑](../../../web/src/map/BasemapRecovery.ts)
- Three.js 地标与 deck.gl 回放共用现有工作台。地标定位使用 Mercator XY，垂直分量从相对零点开始；蛇山、龟山走廊的生成函数依据林地、峰点和道路距离制作相对起伏。在全市统一打开真实地形会引入资产基座、道路与车流的垂直配准问题。因此城区样区先验证平面叠加，黄陂单独验证高程。[地标定位](../../../web/src/map/sandbox/cityLayer.ts) · [原环境建模](../../../web/scripts/city-sandbox/landscape.mjs)
- 从原库到本轮准备数据，水体覆盖扩展最明显。植被的主要空格位于新洲、黄陂、汉南、江夏等地，青山显式低植被面为零。5 km 格与区界相交后，新洲 87 个格片中 68 个没有林地或低植被，黄陂 118 个中 69 个、江夏 111 个中 53 个。水面零命中格片较多的有黄陂 18 个、蔡甸 16 个、江夏 12 个。山脊、农田、工业区本来也可能无水面或无该类植被，后续逐格对照独立来源。[空格台账](grid-gaps.csv) · [水体身份与线面检查](water-plan.md)

## 16 个工作台鸟瞰窗口

打开预览，切到三维，从下方「环境审查样区」选择镜头并点击「查看样区」。蓝色为有依据的水体，林地与低植被分别着色，公园只画边界。底层晕渲来自 DSM 坡度。点击「恢复工作台」可移除专项图层。图中沿用同一建筑源、回放时钟、2,000 车工作台和路径规划代码。

| 区域与原图 | 审查重点 |
|---|---|
| [江岸 · 两江交汇](screenshots/jiangan.png)、[江汉 · 汉口中心](screenshots/jianghan.png)、[硚口 · 汉江北岸](screenshots/qiaokou.png) | 江岸水面与中心城区街墙，支线与公园边界 |
| [汉阳 · 龟山桥头](screenshots/hanyang.png)、[武昌 · 蛇山与沙湖](screenshots/wuchang.png) | 江面、桥梁和原有林地模型的平面关系；桥面实际高程待测 |
| [东湖](screenshots/eastlake.png)、[汤逊湖](screenshots/tangxun.png)、[洪山 · 光谷与南湖](screenshots/guanggu.png) | 湖中岛、湖汊、林地与已收录建筑群 |
| [青山](screenshots/qingshan.png)、[沌口](screenshots/dunkou.png)、[汉南 · 纱帽](screenshots/hannan.png) | 长江岸线、工业组团与绿地稀疏带 |
| [黄陂 · 木兰山](screenshots/huangpi.png)、[新洲 · 阳逻](screenshots/xinzhou.png) | 真实地表起伏与河港水岸；两类镜头使用不同的标高模式 |
| [江夏 · 纸坊](screenshots/jiangxia.png)、[蔡甸](screenshots/caidian.png)、[东西湖 · 金银湖](screenshots/dongxihu.png) | 外围组团、河湖与渠道；建筑稀少处保留自然图层 |

每张截图另有相机中心、归属行政区、俯仰角、可见要素数与地形状态。截图用于显示与叠加检查，覆盖统计直接读取源几何和栅格。木兰山采用有源 ID 的峰点定位，屏幕查询高程受源分辨率、瓦片采样与渲染 LOD 影响，不作为山峰标准高度。原始快照经面积组装器成功输出且符合分类的几何才进入统计；未成环、无标签、未被 OSM 收录的地物不在分母内。[16 张实景总览](screenshots/overview.jpg) · [浏览器取景与故障复测记录](screenshots/views.json)

## 下一步实施顺序

1. **先补全市二维与晕渲底层。** 将已核验水面、内环、河道、林地、低植被和公园管理边界分层制成稀疏 MVT；将全市 DSM 生成带有效域掩膜的远中景金字塔。先以同一组 16 镜头复核几何和加载失败回退，再提请接管现有底图。[水系方案](water-plan.md) · [植被方案](vegetation-plan.md)
2. **再处理城区真实地形。** 先复核湖面高程、桥面和两端道路纵剖、地标基座与车流垂直位置。按样区替换相对示意山体的显示权，所有 XY 与业务路线保持相同。缺少受控标高的区域使用晕渲平面模式。[地形方案](terrain-plan.md)
3. **补独立证据后决定推广。** 对青山、新洲、汉南等植被空格引入带版本的土地覆盖对照；用同机 2,000 车做 P1、2A 与环境候选配对，验收帧间隔、渲染及 GPU 私有内存和十次切换的资源释放。[性能预算](performance-budget.md)

## 复现与撤回

在项目根目录按顺序运行。全市原始 COG、裁切后保留 UID/版本/标签的压缩 GeoJSON、样区资源及 PNG 高程瓦片位于独立暂存目录。派生数据遵循对应数据源许可。[准备好的数据](../../../tmp/terrain-water-audit/) · [原始高程指纹](dem-files.json) · [署名与使用条款](notice.txt)

```powershell
$env:PYTHONPATH='tmp/citywide-lod1-audit/pylib'
$audit='docs/3d-city-sandbox/terrain-water-audit'
python -X utf8 "$audit/prepare.py"
python -X utf8 "$audit/fetch_dem.py"
python -X utf8 "$audit/quality.py"
python -X utf8 "$audit/prototype.py"
python -X utf8 "$audit/context_map.py"
python -X utf8 "$audit/budget.py"
cd web
node ../docs/3d-city-sandbox/terrain-water-audit/gallery.mjs
node ../docs/3d-city-sandbox/terrain-water-audit/mode-check.mjs
node ../docs/3d-city-sandbox/terrain-water-audit/server.mjs
```

预览只绑定本机 5281，复用已有 T 版构建和本机合成数据。停止该服务即可撤回。独立复测确认，从二维选择木兰山时俯仰角为 0°、无地形网格，切至三维后为 45°且加载 DSM，返回二维后恢复 0°，进入路径规划页时专项控件隐藏。冻结资源只读核验通过，包括 270 个 P1 备份文件、133 个共享静态文件及原瓦片和沙盘资产目录指纹。本轮未修改业务源码。[模式与切页检查记录](screenshots/mode-check.json)
