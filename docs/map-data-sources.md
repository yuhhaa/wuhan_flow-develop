# 地图数据来源与复现

取得日期：2026-09-22。底图不是截图；地表 / 水系 / 道路 / 建筑 / 区域是独立 GeoJSON 源，地图支持平移、缩放、二维/三维、定位、选区与图层控制。本轮增加 OpenFreeMap 按视野请求的在线矢量底图；没有批量缓存公共栅格瓦片。

## OSM 地理素材

- 片区请求：<https://api.openstreetmap.org/api/0.6/map?bbox=114.282,30.574,114.312,30.598>。覆盖汉口江汉路—沿江大道附近，约3×3公里量级；OSM API 为保持完整 way 会返回一些延伸至框外的节点。
- 长江水面关系：<https://api.openstreetmap.org/api/0.6/relation/14069780/full>。保留实际成员，端点精确拼接为1个外环、2个内环，共670顶点；不臆造岸线或缺口闭合。
- 署名：© OpenStreetMap contributors；许可：[ODbL 1.0](https://www.openstreetmap.org/copyright)。本地派生数据保持来源与数据库许可；后续外部分发也需保留署名和适用的共享要求。
- 来源为 OpenStreetMap 协作地图，不代表测绘精度、道路完整覆盖或政策通行许可。使用道路原有 oneway，缺单行标签按双向示意；不构成交通法规判断。

实际生成：419条可供展示道路、3142个道路顶点、548个建筑轮廓、4个水面 Feature（包含长江关系）；研究区域来自独立来源。道路排除 footway / path / steps / cycleway / pedestrian / construction / proposed / platform、明确 private 或 motor_vehicle=no。合成路径仅使用80—2200m的独立way，不跨way拼接；桥隧保留地理中心线，未做立交与层级道路建模。

建筑高度：6个 OSM height；13个 OSM building:levels × 3m；529个无高度采用18m示意，均保存 height_source。缺轮廓不生成建筑。GPS altitude未参与。建筑层可调整透明度；轨迹坐标为道路地面坐标，车流与文字采用深度覆盖显示以保持可辨识，不代表建筑上空轨迹。

区域选择只依据参考几何相交，不作车辆违法判断。OSM道路许可与研究边界许可是不同事项，不能互相代替。

原始 OSM XML（含编辑元数据）和中间文件保留在 `tools/geo-source/`，不进入客户 public/dist。发布素材仅保留地图所需几何、道路名/类别/方向和建筑高度来源等允许字段。

## 研究参考区域

来源：<https://raw.githubusercontent.com/Sunset-0316/wuhan-lez-traffic-analysis/main/code/sql/docs/zones.geojson>。取自用户指定仓库main的实际响应，不声称已取得最新commit ID。GitHub树API当时限流，原文件SHA256用于本轮版本定位。

实际计算为14个父区域（并非自行确认“官方总数”）。GeometryCollection展开后40个几何Feature，保留父code、原名、别名、type、source_version、verification=pending。支持Polygon、MultiPolygon、LineString、Point与集合，线和点不作面填充。研究边界统一标“研究参考边界，待核验”。政策资料8/9差异留待项目核验，不把仓库概述当现行法定口径。

用户授权在当前项目读取使用该仓库；未找到明确仓库许可证明，当前仅本地研究参考与演示，外部分发研究边界前需项目方确认许可与政策版本。此次未公网发布。

## 来源校验和

| 文件 | SHA-256 |
|---|---|
| zones-source.geojson | EF84C9AAF35162B4D7415D0E75F91B624CC6DB8CAC5F354923B9F2C2FD27DB19 |
| osm-source.osm | BD97A5954D3B75A7FD4F9C65CEB7873E626A753B5A86439F76A66D4C80816877 |
| river.osm | 570171DBE2F7DBE2539F79EBCA5130F1CCC98075EDA17C963B7D9DDF5BB49D46 |

已有中间JSON可在 `web/` 运行以下命令重复生成同一派生素材，不再请求外部服务：

```powershell
node scripts/prepare-geo.mjs
node scripts/prepare-river.mjs
```

## 渲染与降级

MapLibre GL JS 6.10.0、deck.gl 9.4.0，使用 `@deck.gl/maplibre` 的 `MapLibreOverlay({interleaved:true})`。官方说明：<https://deck.gl/docs/developer-guide/base-maps/using-with-maplibre>。已取得的参考网页保存在docs，仅技术参考。Vite用 `?worker&url` 编译MapLibre的ES模块Worker及依赖，不能只复制入口脚本。

本地专题层启动不依赖Overpass/OSM API；在线底图请求 OpenFreeMap TileJSON 与可视范围矢量瓦片。首次取得素材时，Overpass主端点406、备用超时，最终通过官方小范围Map API与水面关系API成功；运行期不重试这些远端查询。

资源未加载、查询空、数据源blocked和WebGL错误分别显示。可重试地图，保留已经取得的地理数据。没有有效道路时生成器返回空，不虚构路网。本轮取消误导性的城区视角，改用与已取得资产一致的片区总览/街区细览；在线周边/城区底图已补充，离线全城包仍未建设。参考边界默认关闭，选区始终独立高亮。资源请求失败的提示不会再被后来的地图 load 事件清除。

## 2026-09-22 纠错新增：OpenFreeMap 在线矢量底图

- 服务与使用说明：<https://openfreemap.org/>；公开实例无需账户、API Key，未启用收费服务。
- 实际 TileJSON：<https://tiles.openfreemap.org/planet>。按当前视野与缩放获取矢量瓦片，不下载全武汉、不将公共栅格瓦片做离线包。
- 数据格式采用 OpenMapTiles schema；渲染 `landuse/landcover/park/water/waterway/building/transportation` 图层。颜色与层级在 `web/src/map/style.ts` 定义；没有远程 symbol 图层，地名仍受本地分级策略控制。
- 来源署名：OpenFreeMap、© OpenMapTiles、© OpenStreetMap contributors / ODbL。依服务公开使用条件和数据许可保留署名；未作服务可用性承诺，未公网部署。
- 本地实际建筑轮廓仍负责片区拉伸，远处底图建筑为二维轮廓。在线道路只用于地理背景，绝不向当前 Provider 注入全城车流。
- 本次先尝试 CARTO 无密钥旧端点：HTTP 200 实际为 API KEY REQUIRED 占位图，截图检查后弃用。最终代码无 CARTO 请求，不通过购买 Key 或绕过服务限制解决。
- 矢量底图完整空闲渲染后才标正常；错误/超时后移除该源及其图层，保留本地素材，显示简化降级，不无限重试。
- 参考样式取得文件 `tools/geo-source/openfreemap-dark-reference.json` 仅用于核对 source-layer，未直接作为客户样式打包。
