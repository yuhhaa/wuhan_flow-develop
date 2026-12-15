# 算法与数据清单 · 修改前

核查对象为本地 Web、Python 适配器和已登记原型源码。工作区无 Git 元数据，修改前文件哈希见 evidence/before.csv。N 为点/记录，E 为有向边，T 为允许的边间转移，P 为边界线段，K 为候选路线数，D 为出发时刻数，L 为路线边数。复杂度是从循环和数据结构得到的上界或主导项，不代表实测耗时。

|入口及实现|输入 → 输出、来源和坐标时间|算法、约束及缺失处理|时间 / 空间|已有或新增复验、风险与文献|
|---|---|---|---|---|
|数据配置、tools/competition/gps.py read_import、run_experiment、原型 input_data.prepare|声明 WGS84 经纬度、匿名标识、UTC 秒/毫秒/微秒、速度 → 规范微秒、投影米、隔离与重复统计|同车同片段，布尔速度有效标记、字段映射；声明坐标系不足以核实设备偏移|排序 O(N log N)，内存 O(N)|test_gps；高，DOC_LIMITATION，坐标和实车真值未核。Newson–Krumm|
|research.py extract_pairs、pipeline、semantics.extract|邻接低速候选与运动状态 → 候选 OD|空间离散或截断拒绝，中间须有移动，不能跳过不合格停留连成长行程|片段分组排序及线性扫描，O(N) 存储|test_review、合成恢复对照；高，DOC_LIMITATION，低速原因与货运订单未知。Lou|
|tools/competition/match.ts run；web/src/od/router.ts createCandidateRouter|相邻观测或候选两端 → 临时路段关联或路网推演|地面层、方向、距离、歧义及连接拒判；OD 吸附地面节点再按有向边求路，无中间真实路径证明|空间索引按触及网格及候选数量，最坏每点 O(E log E)；路径另计|od-route 系列；高，DOC_LIMITATION，registered/controlled 与 synthetic 必须分离。Newson、Lou|
|gps.py load_runtime/query_existing，外部 codec.encode/decode、query.query|B0/B2/B3/B4 编码文件、合同、时间范围 → 独立恢复表 / 候选计数|固定原型与配置，支持索引查询；恢复误差相对于规范点，独立参考轨迹缺失|编解码遍历点、索引额外开销；适配层持有原始/恢复帧 O(N)，索引查询依谓词和读取行数|test_gps、合成实验；中，DOC_LIMITATION。PRESS 是文献参照，格式不同|
|DemoOdSchedule.buildGraph、Graph.allowed|登记 OSM way/node/relations → 有向弧、前序转向表|节点 ID 建连；禁止虚构掉头；仅解析支持的 via-node 转向；不支持的关系保守排除涉及道路|弧和关系构建，邻接数组复制随度数；存储 O(E+关系数)|competition-planner、custom-policy；高，DOC_LIMITATION，未采集的关系及高宽限重未知。Delling|
|customPolicy.compilePolicy、policy.interiorIntervals|经纬研究面/孔/多部件、方向或登记道路 → 弧内比例区间|先包围盒，再真实边界切割及中点测试；面规则排除桥隧非地面层，道路规则按登记方向；图层高度不是连接证据|每规则扫描 E；每弧切点排序并判内，最坏 O(P²+P log P)，存储命中区间|custom-policy、policy-boundaries；中，DOC_LIMITATION，几何为研究假设。Orda–Rom|
|policy.deniedAt、policyViolation、validateJourney|弧使用区间、上条弧、车辆、上海本地日 → 拒绝时刻或通过|时段起含末不含；索引规则跨午夜取开窗日；进入和占用分别检测；非索引面分支曾读取上一弧起点|每条路 O(L × 规则 × 跨日切换/区间)，区域缓存按规则和边|新增 algorithm-audit.test；高，CONFIRMED_IN_CODE，见 02 的连续入区反例|
|DemoOdSchedule.searchGraph、competition/planner.shortest|有向图、起终点、度量 → 静态候选路径|二叉堆，前序有向边为状态；静态非负权重。时变附加候选仍每入边只留一个最早标签|静态 O((E+T) log T)，堆最坏 O(T)；时变禁等的可行性不由此证明|新增穷举、OSM 归档；高，DOC_LIMITATION，不能声称一般时变最优。Orda–Rom、Batz、Gong|
|planner.planScenarios、candidateCatalog、evaluate；planner.worker|合成 OD/车型/能源、固定道路速度和政策 → 三组结果|S0 去掉本次政策，S1 固定发车，S2 原有五分钟网格及末端；起点假设场站等待，期限自计划发车计；无排队/真实分时速度标签|静态至多六次求路，加时变候选搜索及 O(DKL) 校验；catalog 每图至多 64 项|custom-policy、algorithm-audit；高，CONFIRMED_IN_CODE，网格漏短窗；Franceschetti|
|planner.energyUse/evaluate，simulation/daily.dailyMetrics，competition/customBatch.paired|路段米、参考用量、速度、等待 → L 或 kWh，转换 kg CO₂；全天另用分能源车型 km 系数|规划器按道路均速修正，场站用量另计；全天缺因子公里排除。两次模型不能互套|单路线 O(L)，全天遍历活动/时段 O(N)（24 小时常数），配对 O(任务数)|terminology、competition-planner；高，DOC_LIMITATION，无车队、电网标定与车重坡度。Bektaş、Rakha、Fan|
|simulation/tripComparison.compareTrips，competition/assessment、customBatch.summarize|行程 ID、两侧完成状态、能源 → 成对差额及分母|全天先按计划出发时段，再按政策路径经过区域；失败无路线时无法归区；批量按同任务成对|O(N) 时间/空间|terminology、自定义实验往返；高，CONFIRMED_IN_CODE，因子可用分母与共同完成分母不同|
|simulation/daily.generateDailyPair、DemoOdSchedule.seeded、traffic/zoomTraffic|合成需求、日期/seed/车队，路网 → 去返程、停留、道路活动；视野 → 显示单元|代表车按道路/方向及属性分组并稳定抽样；车次、瞬时符号和权重分开；共享 OD 与路网，未证统计独立|生成取决于路由次数；帧内分组排序最坏 O(A log A)，空间 O(A)|daily、citywide 与浏览器统计；中，DOC_LIMITATION，无真实交通流标签。Li、Lopez|
|simulation/prebuiltReplay、prebuiltCodec，stores/app.queryPair、planner.worker|manifest、小时切片、整日统计索引 → 回放与配对查询|按需基准，版本/摘要核对、异步修订和旧查询隔离；全日索引解码仍占堆，不能从单次下降断言无泄漏|读解索引 O(字节数+记录数)，窗口另计；缓存有界不代表 JS 堆立即回收|prebuilt 系列、10分钟采样；中，HYPOTHESIS_NEEDS_TEST，长期泄漏需分配跟踪。加速文献不直接解决浏览器 GC|
|datasets/configuration、tabular、providers/OdRoutePreviewProvider|本地登记文件、合成/受控来源 → 授权配置和聚合 DTO|字段检查、单位约束与发布门槛；原始身份不出受控域。按来源区分观测、恢复、推演、合成|解析通常 O(N)，排序或匹配依插件；浏览器整文件有大小限制|datasets / privacy 测试、公开文件激活；高，DOC_LIMITATION，不接受任意输入直接替代生产观测|
