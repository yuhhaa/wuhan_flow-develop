# 候选OD输入与数据质量审计

本报告由受控离线工具生成，只含汇总、不含原始VIN、POI、源数据库行号、精确OD点和车辆时间链。状态：completed。审计版本：candidate-od-audit-v1.0.0。不连接数据库、不执行研究SQL，不将ZIP成员解压到public。

## 实际访问与文件范围

输入可访问：True。实际文件为工作区根目录return_small.zip；用户最初给出的其他目录未找到同名包，按精确文件名在工作区找到后读取。输入文件SHA-256：726a588c0f3aa831f93a6a89376b50ef93c7fbd64c9f22a00b6e0db2dadc7cb7；658885字节。实际读取候选明细800行；这不等于源提取汇总里的全部候选。详细机器汇总见od-import-audit-summary.json。

ZIP结构：{"zipMembers": 21, "previewGzipMembers": 4, "vehicleCoverageCsvMembersNotCandidates": 4, "sourceInventoryJsonMembers": 4, "fullCandidateDetailFilesPresent": false, "unhandledOtherTabularMembers": 0}。vehicle_coverage.csv是车辆覆盖汇总，未作为OD明细。source_inventory中的日期跨度是源表清单范围，不等于已取得每一天完整OD。

|批次|实际预览行|预览独立车辆组数|源报直线距离<100m|暂定门槛通过|源清单日期范围|预览出发日期目录|
|---|---:|---:|---:|---:|---|---|
|Jan_2025|200|5|172|22|2025-01-06—2025-01-12|2025-01-06, 2025-01-07, 2025-01-08, 2025-01-09, 2025-01-10, 2025-01-11, 2025-01-12|
|Apr_2025|200|3|163|29|2025-04-07—2025-04-13|2025-04-07, 2025-04-08, 2025-04-09, 2025-04-10, 2025-04-11, 2025-04-12, 2025-04-13|
|July_2025|200|9|73|94|2025-07-07—2025-07-13|2025-07-07, 2025-07-08, 2025-07-09|
|Oct_2025|200|6|109|74|2025-10-06—2025-10-12|2025-10-06, 2025-10-07, 2025-10-08, 2025-10-10, 2025-10-11, 2025-10-12|

每批为原始顺序预览，少数车辆占比明显，不能视为全车队随机代表样本。四个批次也不能称为四个完整自然月。本包没有完整候选OD逐条导出；源manifest“提取完成”等声明只是源程序汇总状态，不会扩写为百万条前端行程。

## 候选定义与质量门槛

候选定义为相邻停车候选点配对，活动目的未知，不能解释为已确认货运订单。原始中间轨迹检查字段统计：{"false": 800}。该字段保留原语义；基础连接判断为True不会跳过本工具质量门槛，也不会把结果改为observed_track。

本次暂定配置：最小位移300m、最短间隔60s、最长间隔86400s、直线距离/候选间隔所要求最低速度上限110km/h。这些是可配置的工程筛选参数，不是已验证科学阈值。时刻显式按+08:00处理；无时区源值只在明确Shanghai假设下解析并记录警告。

有效坐标800行，正序候选时间800行；源报距离<100m为517行，重新计算球面距离<100m为517行；暂定门槛通过219行、筛除581行。

|筛除原因（可重叠）|行数|
|---|---:|
|below_trial_minimum_distance|573|
|below_trial_minimum_duration|381|
|outside_loaded_network_extent|14|

下列敏感性只改变最小位移与时长，其余门槛、来源判断与路网粗范围保持一致，不能据通过数选择结论：

|暂定最小距离与间隔|通过数|
|---|---:|
|distance_100m_duration_0s|275|
|distance_100m_duration_300s|185|
|distance_100m_duration_60s|268|
|distance_300m_duration_0s|219|
|distance_300m_duration_300s|181|
|distance_300m_duration_60s|219|
|distance_500m_duration_0s|205|
|distance_500m_duration_300s|177|
|distance_500m_duration_60s|205|

## 路网覆盖和路由边界

本工具仅使用已加载有向路网几何的外接范围做粗检查；路网版本为osm-acquired-city-network-20261019-v1。落在bbox内的786行不等于路段接入成功；道路层级、单行、桥隧、转向及连通性由独立路由阶段检查。此审计没有执行道路求路，路由成功/不可达数不预填，见od-route-integration.md及其受控路由汇总。

没有道路几何或匹配失败时不画OD直线，不平移其他区域轨迹。候选停车间隔与推演行驶时间分别保存；没有中间GPS、地图匹配及已核验历史政策，不把任何路线写成真实历史轨迹。

## 数据安全与恢复

默认仅汇总。显式--private-candidates才生成private/od_candidates/candidates.jsonl，包含供路由用的坐标与候选时刻，仍是敏感内部文件，严禁进入public、网络、日志、Git、截图或软著材料。VIN、POI、源SQL ID及原pair_id不复制。内部候选ID和按批次车辆分组采用本机密钥HMAC；HMAC不是匿名化证明，车辆分组只能用于离线最小群组检查，不能成为客户vehicle_token。

按源批次保存检查点，缓存键包括包哈希、门槛、路网哈希和审计版本。--cancel-file触发取消后保留已完成批次，--resume复用相同版本的完成批次，未完成批次从头重读；不声称已完成百万条生产任务。实际本次审计耗时0.4745秒；缓存复用批次数0。

复现：在工程根目录用Python运行tools/od_candidates/audit.py return_small.zip --network web/public/geo/citywide-network.json --summary-out docs/od-import-audit-summary.json --report docs/od-import-data-audit.md。需要受控路由时额外传--private-candidates；原始ZIP及private目录必须由版本忽略和前端文件访问限制保护。以实际数据清单日期选择候选日；不平移到2026全天演示。

仍需：完整授权候选OD明细、代表性抽样说明、经核验车辆属性、有效路网接入证据、原始中间GPS、可核对历史政策版本和聚合发布审核。未经审核不生成真实候选public数据包；安全浏览器测试应使用明确合成的测试候选与道路推演。
