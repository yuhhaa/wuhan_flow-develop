# 道路来源、许可与准入依据

| 输入 | 实际用途与版本 | 完整性核查 |
|---|---|---|
| Geofabrik 湖北 OSM 完整区域提取 | 本地 `tmp/citywide-lod1-audit/ranges/hubei-261201.osm.pbf`，56,728,714 字节；PBF 头复制时间为 2026-12-01 20:58:13 UTC，生成器 osmium/1.16.0 | 对整文件计算 SHA-256，结果 `af20476662a63add65717b8dd39faf2c8c721eb8e77ac80410130ef34de531b8`，与此前独立来源台账一致。逐对象解析 way、node、relation 及位置，没有拿建筑 MVT、路网示意线或中断下载文件填补 |
| 武汉 13 区 OSM 行政面 | 同一湖北提取派生的 WGS84 MultiPolygon；江岸至新洲共 13 个键，保留孔洞和多面，使用 `tmp/terrain-water-audit/districts.json` | SHA-256 `93e982b45145864c18dcc663bfac7d221544ee476d9b22d95b390079cf31c8fe`。裁切/统计采用此工程行政边界；区划测绘法定精度未获独立认证 |
| 原生产路网及政策 | 仅用于冻结实验与回查旧 way、方向、层级 | 完整压缩副本、可执行求解器和归档任务保存在 [双轨清单](baseline-v1/manifest.json)。归档轨沿用历史测试的 dailyRules 与 defaultDailyInput |
| 1,188 组原始点击 | 同一组正反向 OD；部分来自另一份 OSM 研究图，部分来自原生产点及政策面顶点 | 输入 SHA-256 `254e5fbd795d68e599fbe7d34b47c2ebe74e4cdc2fcdda178632f61454f02bc2`。研究图只供定位，不向新路网导入边 |
| 汉江、长江轴线 | `tmp/terrain-water-audit/osm.geojson.gz` 的实际 river 线，汉江以来源名称“汉水”收录 | 用已有水系独立图层检验有向边序所经桥/隧是否与相应河道相交。道路和河道均来自 OSM，尚缺独立测绘真值 |

路网数据库、覆盖图与台账标注 **© OpenStreetMap contributors，ODbL 1.0**。SQLite 属于 OSM 派生数据库，外发时须保留归属、许可和适用的同许可提供义务。Geofabrik 为数据提取服务。各对象含 OSM ID、way 版本和原始标签，数据快照时间不等于道路实测日期。[湖北原始提取](https://download.geofabrik.de/asia/china/hubei/hubei-261201.osm.pbf) · [OSM 版权与许可](https://www.openstreetmap.org/copyright) · [既有行政边界来源](../../../3d-city-sandbox/terrain-water-audit/source-ledger.csv)

## 权限分母

与市界相交的 72,455 个 highway way 均有真实 OSM 源标识（100% 可追溯）。其中 72,454 个在界内有正长度；一个只接触边界，仍保留在台账。13,655 个 way 属步行等非候选等级或面，台账保留面积道路的边界线，原始线长不能直接作为机动车道里程。

| way 级分类 | 数量 | 段级处理 |
|---|---:|---|
| allowed | 158 | 候选等级且有明确一般机动车准入正标签；沿途遇有障碍/节点限制等会进一步降级。157 个 way 至少有一个严格可接入段 |
| denied | 330 | 有明确禁止、私有或仅特定非普通运输用途的通行限制 |
| conditional | 251 | 条件准入、车型专用、方向/尺寸、例外、未解析取值、成对冲突或转向关系待核。详细原因在 ledger |
| unknown | 58,025 | 缺少明确准入标签，占全部 way 的 80.08%，占扣除上述非机动车候选/面之后 58,800 个 way 的 98.68% |
| missing | 36 | 道路类型未明确到足以判定的程度；源码同样会隔离不能解释的 oneway |
| excluded | 13,655 | 超出本次机动车线状道路范围 |

真实 OSM 几何与权限未知可以同时成立。验证集只有 light/medium/heavy、能源类型和演示政策等字段，没有登记总质量、轴荷、车身尺寸或通行码。严格集合使用三类普通厢式货车共用的保守配置，仅在 access、vehicle 或 motor_vehicle 有明确正证据且未发现本版无法解释的相关限制时纳入。只写 hgv 的道路保留车辆定义匹配条件，按 motor_vehicle、vehicle、access 的优先顺序读取一般准入，再分别应用 hgv、goods 的更具体取值。两类结果都明确为正才进入共同严格集合；单独的 motorroad 或收费属性不能证明准入。[OSM 准入层级](https://wiki.openstreetmap.org/wiki/Key:access)OSM 正标签用于测试路网接入，不构成法定行车许可。

逐 way 保存 highway、access、vehicle、motor_vehicle、hgv、oneway、maxweight、maxheight、maxwidth、maxaxleload、bridge、tunnel、layer、junction、转向 relation ID、可用方向掩码、段数、严格段数、区属和原始标签 JSON。空值保留为缺标。在 72,455 个 way 中，原始 maxweight/maxheight/maxwidth/maxaxleload 分别有 6/38/0/2 条。节点障碍和节点限值在段级额外筛查。研究入口仍需真实车辆参数才可解释尺寸、轴荷与凭证条件。[逐道路台账](road-inclusion-ledger.csv)

**新洲进一步核验的现实依据。** 武公交规〔2025〕46号列明邾城片区围合道路、除外边界道路、07:00–22:00，以及中型及以上载货汽车、车长宽高、新能源和特定任务的例外。这解释了为何“在新洲找到道路”不足以认定某辆车此时可行。该公告提供局部规则，未提供可直接导入的全域逐段允许清单。本轮将其作为后续核验来源，没有更动已冻结的演示政策。[武汉市人民政府原文](https://www.wuhan.gov.cn/gwfbpt/sbm/sgaj_79493/sgajgj_79493/202511/t20251116_2678476.shtml)
