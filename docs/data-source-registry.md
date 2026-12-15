# 数据来源与证据登记

登记日期：2026-09-22。证据阶段、开发状态、请求状态、发布权限分别保存。以下数据库事实来自 V0.2 和本轮用户明确提供的结构说明，**未直连数据库，未执行原 SQL，未重新扫描真实样本**。

## 实际取得资料

- 用户提供的《武汉低排放区车流可视化Web_开发方案_V0.2.md》已读取，业务范围与发布安全基线按 V0.2；不复制其中的生产样值。
- 《相关政策及思考.docx》读取了正文政策与区域整理；文档不是最新政策效力核验。没有复制内嵌截图或身份。
- GitHub 指定仓库 `code/README.md`、`code/sql/docs/zones.geojson` 实际下载。保存文件哈希于地图来源说明。GitHub 树 API 限流；未克隆、运行或修改研究 SQL/Python。
- deck.gl 官方 MapLibre 集成文档实际读取，落地使用统一版本 9.4.0 的 MapLibreOverlay；MapLibre 6.10.0 类型与 Worker 导出同时核对。
- 未取得 `codex_phase1_wuhan_flow_v02.md`、用户视觉参考图、独立已脱敏结构文件、`gps_data_review_20260521.md`、`gps_sample_audit_20260521.json`。V0.2 提及的质量结果仅为二手资料，未写成当前批次质量验收。
- V0.2 的 DOCX 未重复提取（同内容 Markdown 已取得）。其他论文不作为本轮已核验材料。

## 候选目录与字段

| 对象 | 证据与用途 | 缺失 / 启用条件 |
|---|---|---|
| GPSData_WuHan.Apr_2025_Speed | 已见结构及资料样本描述；LegacySegmentAdapter 优先基础段 | 两点与时间是候选段，不是道路匹配；需时空质量、来源算法、发布核验 |
| Apr_2025_OpSegment | 已见结构，无经纬度；可选状态补充 | 车辆＋起点＋终点为候选键；重复与0/1/多匹配、匹配行空值分开 |
| DID_VehType_Apr | 统计日期、小时、车型、Treat、Post、车次 | 无车辆键，不给单车赋车型；Treat/Post 待确认 |
| VIN_DATA | 仅见表名 | 不编造字段；结构、有效期、覆盖率未核验 |
| DieselVehicles | 已见9列；属性候选 | 字符串柴油判定尚未成为能源真值；非柴油不等于新能源 |
| 新 CSV 20260521 | 19列顺序候选，NewGpsCsvAdapter | 未读取真实样本；列序、坐标、时间、属性和发布均待核验 |
| GPS_Wuhan_new.ods_syg_veh_gps_info_20251015 | 新SQL副本，NewGpsSqlServerAdapter | 与20260521 CSV独立批次，不能混成同日期；只见部分结构 |
| July_2025 / Jul_2025_* | 原始与派生月表的实际名称 | 仅4月结构已见，其他月份逐表配置核对 |
| EmissionFactors / 其他DID、LTC等 | 仅见表名 | 字段、单位、范围、缩写与模型未知，不自动计算 |

Speed：ID、车架号、起点时间、终点时间、起点经度、起点纬度、终点经度、终点纬度、距离_公里、时间差_秒、速度_公里每小时。速度和距离保留派生来源，不称逐秒传感器数据。

OpSegment：车架号、起点时间、终点时间、速度_公里每小时、速度_米每秒、加速度_米每平方秒、运行模式。基础 Speed 未匹配不删除；多匹配不复制、不任取第一行。`matched / unmatched / ambiguous / not_checked` 与 mode raw null 分开，null 加速度不补0。

DieselVehicles：唯一车架号、企业ID、企业名称、车型、车型类别、最大质量_kg、整备质量_kg、输出功率、柴油判定。“唯一车架号”不是唯一约束证明。未匹配能源为 unknown；反事实柴油不能覆盖历史属性。

CSV 候选列：`dt,gps_time,plateNo,plateColor,id,alarmState,altitude,direction,latitude,longitude,new_latitude,new_longitude,posTime,recSpeed,vehicleState,create_time,data_from,load_date,source_code`。SQL 副本独立采用 `plate_no / plate_color / pos_time / rec_speed` 映射，其他未核对列不猜测。定位采用 posTime/gps_time，不用入库时间。两套坐标相同不是已纠偏、已贴路的证据。CRS为unknown；93/94、4、vehicleState不擅自解释；零速保留，区外只标记而不直接删除。ID全程字符串且不当车辆键。

## 第一阶段 Provider

唯一 ready 的数据 Provider 是 `demo_wuhan_v1`，固定 seed 20260922，2400 合成车辆、18000 片段（含独立合成 Idle），企业标签在合成生成器中创建，未向界面返回成员企业资料。来源 `synthetic`，发布 `public_demo`，时间原点 `2026-09-22T08:00:00+08:00`，覆盖 `[0,3600)` 秒，时区 Asia/Shanghai。道路通过事件采用移动段中点时刻，每移动段一个事件，**不是区域进入事件**。Idle 没有通过事件；速度为合成设定。

查询：片段 start < query_end 且 end > query_start；维度间交集，维度内并集；没有选中的分类值意味着空。区域匹配基于实际几何相交，集合子对象保留父编码。当前UI提供单区选择及折叠的多区域联合选择，契约支持区域数组；地图平移缩放不进入查询。

聚合：先筛选片段与落于 `[start,end)` 的通过事件，再按有向路段、5分钟桶、能源、车型聚合；运行模式不作为永久车辆属性。每桶按确定中点释放规则让粒子通过路段中点；权重之和等于原事件数，余量保留；改变比例不改变 stats。聚合没有模式 / 速度真值，UI仅允许能源着色；轨迹可按能源、模式或合成速度着色。

后续抽取必须另获授权、核对索引和小时间窗。未运行全表JOIN、GROUP BY、COUNT、排序、DDL；TOP既不是资源上限，也不是代表性保证。

