"""Render competition reports from saved numeric evidence; no observed tracks exported."""
import json
import hashlib
from pathlib import Path

ROOT=Path(__file__).resolve().parents[2]
DOC=ROOT/"docs/competition-upgrade"
def read(p):
    return json.loads(p.read_text(encoding="utf-8-sig"))
def write(name,text):
    (DOC/name).write_text(text.strip()+"\n",encoding="utf8")
def table(headers,rows):
    return "\n".join("| "+" | ".join(map(str,line))+" |" for line in [headers,["---"]*len(headers),*rows])
gps=read(ROOT/"web/public/competition/gps-synthetic.json")
real=next(r for f in sorted((ROOT/"private/competition").glob("gps-*/summary.json"),key=lambda f:f.stat().st_mtime,reverse=True) if (r:=read(f))["source"]=="registered_private_sample")
experiment=read(DOC/"routing-experiment.json")
graph=experiment["graph"]
browser=read(DOC/"browser.json")
base=read(DOC/"baseline-browser.json")
after=read(DOC/"after-browser.json")
scan=read(DOC/"privacy-scan.json")
soak=read(DOC/"soak.json")
checks=read(DOC/"checks/results.json")
def fingerprint(f):
    return hashlib.sha256(f.read_bytes()).hexdigest()
files=[*sorted((ROOT/"web/src/competition").glob("*")),*sorted((ROOT/"tools/competition").glob("*.py")),
       *(ROOT/f for f in ("web/src/app/App.tsx","web/src/app/pages/Datasets.tsx","web/src/app/pages/Compare.tsx","web/src/app/pages/Scenarios.tsx","web/src/map/TrafficMap.tsx","web/src/simulation/policy.ts","web/src/demo/DemoOdSchedule.ts","web/tests/competition-planner.test.ts","web/scripts/gps-local.mjs","web/vite.config.ts","web/package-lock.json","web/public/geo/citywide-network.json","web/public/geo/regions.geojson","web/public/geo/citywide-roads.geojson","web/public/competition/gps-synthetic.json"))]
(DOC/"fingerprints.json").write_text(json.dumps({str(f.relative_to(ROOT)):fingerprint(f) for f in files},indent=2,ensure_ascii=False),encoding="utf8")
write("00_工程与数据审计.md",f"""# 工程与数据审计

2026-11-19 在现有 Windows 工作区核对，无 Git 元数据，未找到适用 AGENTS.md。读取 README、package.json、npm 锁、四个页面及 Provider、统一回放时钟、OD 筛选与路由、政策校验、已有测试。关键代码、资产与锁文件散列见 [fingerprints.json](fingerprints.json)。

| 已有资产 | 本轮使用范围 |
| --- | --- |
| WUHAN FLOW 原四项导航、全天合成 Provider、候选 OD 聚合 Provider | 保留，新增数据配置入口、对比/情景入口、独立按需加载的 /routing |
| OSM 路网 {graph['version']} | {graph['ways']:,} 条来源道路，{graph['nodes']:,} 个唯一节点，{graph['directedEdges']:,} 条有向边，{graph['turnRelations']} 条输入转向关系。只采用已有拓扑和已解析限制 |
| A 版合订预览稿 | 已读取 DOCX 正文并比对原型的模块、合同及既有实验。未打包文稿 |
| 本地 research_patent_gps_joint_encoding | 实际调用 encode、decode、query 及上游 normalize。仅将运行必需模块暂存于受控运行目录，各次记录 SHA256 |
| 原型 evidence/input.json | 按其授权行数、来源路径与 SHA256 复核原小样本，用于本地复测 |
| return_small.zip | 在论文目录重新定位并核验 SHA256 为 726a588c0f3aa831f93a6a89376b50ef93c7fbd64c9f22a00b6e0db2dadc7cb7，沿用已审计 OD 流程 |
| 既有演示政策 | LT-01 工程参考几何与 demo-green-access，实际时刻占用检查 |

本次软件验证使用本机 Edge、Node/Vite、Python 3.12、pandas/numpy 与原型随附 DuckDB。启动与重跑步骤见 [复现说明](README.md)。无生产库访问或公网部署。""")
def codec_table(r):
    return table(["方法","完整包 B","相对 B0","编码 ms","解码 ms","位置 P95 投影米","速度 MAE km/h","解码 Python 峰值 MiB","低速查 ms","低速缺失/新增"],
      [[m["method"],m["bytes"],f"{m['bytes']/r['methods'][0]['bytes']:.1%}",f"{m['encodeMs']:.1f}",f"{m['decodeMs']:.1f}",f"{m['p95ProjectedM']:.3f}",f"{m['speedMaeKmh']:.3f}",f"{m['decodePythonPeakBytes']/1048576:.2f}",f"{m['candidates']['low']['queryMs']:.2f}",f"{m['candidates']['low']['decodedMissing']} / {m['candidates']['low']['decodedExtra']}"] for m in r["methods"]])
def agreement(r):
    return table(["B4 候选","源项","恢复缺失/新增","查询缺失/新增"],[[k,v["expected"],f"{v['decodedMissing']} / {v['decodedExtra']}",f"{v['indexMissing']} / {v['indexExtra']}"] for k,v in r["methods"][3]["candidates"].items()])
write("01_GPS压缩恢复与候选查询对照.md",f"""# GPS 导入、恢复与候选查询

控制面支持原生选文件与操作员预登记文件，仅向本机网页回传私有导入质量计数。CLI 支持 CSV、CSV.GZ、Parquet、字段映射、UTC epoch 秒/毫秒/微秒与速度 m/s、km/h。自定义输入须确认 WGS84。规范帧合并精确重复、隔离同车同刻冲突/错误经纬度与时间，按来源片段及间隔断开。未知速度有独立有效掩码。异常源速度单列审计。原型登记样本的来源坐标对齐仍待独立核验。

## 固定合成输入

seed 20261119，8 辆。{gps['audit']['input_rows']:,} 行中去重 {gps['audit']['duplicate_rows_removed']}、隔离 {gps['audit']['quarantined_rows']}（同刻冲突双方和一个越界点），保留 {gps['audit']['accepted_unique_observations']:,} 点、{gps['audit']['fragments']} 段，未知速度 {gps['audit']['unknown_speed']} 点。

{codec_table(gps)}

同一规范帧的无压缩 Parquet 实写 {gps['canonical']['parquetUncompressedBytes']:,} 字节，写入 {gps['canonical']['writeMs']:.1f} ms，回读逐字段一致。该数只含规范数据文件；上表的字节数统计整个编码包。

{agreement(gps)}

## 原型登记样本的本机重跑

{real['audit']['vehicles']} 辆、{real['audit']['accepted_unique_observations']:,} 个有效观测、{real['audit']['unknown_speed']} 个未知速度点。此表来自本轮对清单指纹相符的样本重新编码、独立读取编码包和重查规则。B0 使用规范化字段的 Parquet+ZSTD 完整包，与原始来源文件的大小口径不同。

{codec_table(real)}

{agreement(real)}

B2 为无损差分，B3 为普通量化后建索引，B4 调用已找到的研究原型。完整包包括实际产生的主体、辅助表、索引和合同。误差以原型投影坐标记米，速度仅对有效观测计算。耗时为该次运行，Python 分配峰值不包括全部本机原生内存。样例恢复查看使用一个完整片段中的连续观测，保留原始间隔顺序。时间窗口查询按事件与窗口重叠计数，各窗结果不能直接相加。真实原始行、索引、轨迹和编码包仅在 private/competition。""")
write("02_候选OD与路径来源边界.md","""# 候选 OD 与路径来源边界

| 来源 | 系统行为 | 允许解释 |
| --- | --- | --- |
| 受控 GPS 观测及压缩恢复 | 原型清洗、分段、独立解码，保留时刻与速度有效掩码。网页只回传授权文件质量计数；可回放的两组曲线来自内置合成样例 | 对应观测及其有损恢复 |
| 停留等候选索引 | 按登记规则与合同查询，低速、格网转换和转向分别统计 | 候选事件，不能推定装卸目的、任意 LEZ 穿越或真实运输任务 |
| 以往候选 OD 预览 | 800 条，既有审计通过 219，14 条可接入基准路网。不同贡献车辆 k=5 后可公开实际组为 0 | 沿用既有质量及发布限制。完整 OD 未取得 |
| 已有 OD 路径推演模式 | 24 个固定合成验证 OD，可在原工作台看分桶方向流 | 未验证的道路推演 |
| 新规划页 | 四组公开节点组合构成合成任务，可比较车型、出发时刻与政策，并按边回放 | 假设运输任务的路由决策 |

原型目录内发现候选抽取及独立研究代码。当前工作台复用 OD 导入与分桶发布管道，新增规划器只接收声明过的合成节点组合。没有用同一辆真实车的中间 GPS 校验历史路线，未实现 HMM 匹配或把上述两套输入强配对。原工作台的全路网车流与分析选区继续独立。""")
write("03_政策路网与路由算法验收.md",f"""# 政策路网与路由算法

沿用 buildGraph 和边状态优先队列，单向、已知禁转/限转与源节点 ID 决定连通性。支持 Dijkstra 与 A* 的最短距离、最短驾驶时间；A* 分别使用球面直线距离及以 45 km/h 为上限的时间下界。能耗下界来自非负惩罚与单位路程参考消耗。缺少完整现实准入条件时只给标明假设的实验结果。

S0 使用加载的基础拓扑。S1 与 S2 复用 LT-01 演示占用规则，检查每条边与面内实际交叠区间及通过时刻。S1 在原发车时刻比较同一目标；S2 在相同准入与用户约束下比较候选路径和发车时刻。路径库为全路网与避开政策面两种搜索空间，各求距离、时间和能耗路线，按完整有向边序列去重。所有选入结果均经 validateJourney 检查连续性、已载入转向及模拟时刻合法性。无可行候选、超时限与缺属性分别反馈。合法仅指本次建模范围。

搜索未把到达代价当作时变 Dijkstra 的唯一标签。枚举空间有限，不保证任意非 FIFO 网络的全局最优。延迟仅发生在假设的场站发车前；没有路边等待或修改目的地。每日规则只覆盖请求指定日期，跨午夜是否继续生效受有效日期与窗口同时约束。

手算小图、武汉路网 A*/Dijkstra 同代价、断连、车型范围、面内目的地、跨午夜及无可行窗口见 web/tests/competition-planner.test.ts。既有 OD 与政策测试同时覆盖接入点歧义、层级、单向和边界区间。完整输入、各边时刻、几何及版本见 [实验 JSON](routing-experiment.json)。""")
rows=[]
for i,r in enumerate(experiment["results"]):
 for item in r["outcomes"]:
    p=item["plan"]
    rows.append([i+1,item["name"],r["request"]["vehicleClass"],r["request"]["energy"],r["request"]["algorithm"],"1/1" if p else "0/1",*( [f"{p['distanceKm']:.3f}",f"{p['driveS']/60:.2f}",f"{p['waitS']/60:.1f}",f"{p['energy']:.3f}",f"{p['kg']:.3f}",f"{p['kg']/p['distanceKm']:.3f}"] if p else ["—"]*6),f"{r['searchMs']:.1f}"])
r=experiment["results"][0]
p0,p1,p2=[i["plan"] for i in r["outcomes"]]
write("04_S0_S1_S2能耗减排可复现实验.md",f"""# 同需求情景实验

每组三行各为一单，OD、日期、用户输入与路网均固定。第 1 组是默认 18:45 发车；其余依次为日间、稍早晚间、重型返向、纯电短途、禁止延迟、Dijkstra 同输入对照。算法运行时间为该组三情景整体值。每行一次完成率的分母为 1。纯电能耗单位 kWh，燃油为 L。每单 kg CO₂ 即行内 CO₂ 值。

{table(["组","情景","车型","能源","算法","完成","公里","驾驶 min","等待 min","能耗","kg CO₂","kg/km","求解 ms"],rows)}

默认例中政策引起的排放变化 S1−S0 为 {p1['kg']-p0['kg']:+.3f} kg CO₂；同政策条件下规划的变化 S2−S1 为 {p2['kg']-p1['kg']:+.3f} kg CO₂。S2 延迟 {p2['waitS']/60:.0f} 分钟。场站熄火等待的零能耗、最长绕行、最晚完成与每 5 分钟发车网格均为实验假设。

逐边用量 = 边长 km × 参考用量/100 × [1 + 0.00065 × (估计速度 km/h − 35)²]。CO₂ 为用量乘用户输入因子。默认中型柴油场景取 24 L/100 km 和 2.65 kg CO₂/L；纯电场景可设置 kWh/100 km 与 kg CO₂/kWh。页面提供因子 ±20% 的情景区间，不赋予置信水平。真实油耗、电耗、载荷与电网碳强度均未标定。能耗比较与压缩字节收益分别报告。

GB/T 46531-2025 的官方目录载明 2025-10-31 发布、2026-05-01 实施，题名为《公路水路营业性运输工具碳排放核算方法》。核查到全文入口，本轮未取得可核验的正文条款或系数，上述模型未作按该标准核算的声明。[国家标准全文公开系统](https://openstd.samr.gov.cn/bzgk/std/newGbInfo?hcno=7093CEE934235210CA5AB7C69CD1EBDB)""")
samples=soak["samples"]
write("05_性能安全与最终页面截图.md",f"""# 运行、性能与截图

浏览器 {browser['browser']}，本机 Vite。默认 2,000 辆合成演示，同一相机、浏览器与工作台入口，从导航到回放控件的单次耗时在升级前为 {base['controlsMs']/1000:.2f} 秒，升级后为 {after['controlsMs']/1000:.2f} 秒，两次均实测时钟推进。Vite 依赖预热、外部网络和 OS 缓存未控制，不能归因为升级加速。[升级前记录](baseline-browser.json) · [升级后记录](after-browser.json)。新增路由页直接访问无需初始化全天数据；Worker 按需加载，8 项会话缓存，卸载/取消时终止。规划页本地 OSM 底图支持缩放、地图拖动、沿边回放与切方案。

本轮浏览器完成 {len(browser['checks'])} 个操作检查，结果 {'通过' if browser.get('pass') else '见失败记录'}。界面从发起计算到结果可见的耗时（ms）为 {', '.join(f'{v:.1f}' for v in browser['routeTimings'])}。工作台原始基线和新增规划任务工作负载不同，不报告虚构的加速比。[浏览器操作与异常记录](browser.json)

{chr(10).join('- '+s for s in browser['checks'])}

长时采样使用 384 辆合成车，实测 {samples[-1]['seconds']:.1f} 秒。地图数 {min(s['maps'] for s in samples)}–{max(s['maps'] for s in samples)}，Dedicated Worker 数 {min(s['workers'] for s in samples)}–{max(s['workers'] for s in samples)}；JS 堆观测在 {min(s['heap'] for s in samples)/1048576:.1f}–{max(s['heap'] for s in samples)/1048576:.1f} MiB。未直接测 GPU 内存、硬件耗电或所有 RAF 回调。此测试不能证明全部配置长期无泄漏。[逐分钟记录](soak.json)

{table(["工程命令","退出码","秒"],[[c['command'],c['exitCode'],round(c['milliseconds']/1000,2)] for c in checks['checks']])}

Python 测试覆盖隐私出口、映射/单位/速度掩码、独立恢复、合同变化拒绝及真实索引查询。并发构建与浏览器负载下旧测试曾超时，保留 first-parallel-test.log；当前结果以上表为准。首次浏览器脚本曾在控件更新前取值，现等待实际游标变化。截图取自可操作界面，页面不包含真实定位或 VIN。

发布目录文字扫描 {scan['checkedTextFiles']} 个文件、{scan['checkedBytes']:,} 字节，与源 OD 包 VIN、POI、带引号的源行标识精确匹配命中 {len(scan['potentialMatchedFiles'])} 个文件。未扫描图片文字或对旧演示压缩包逐条重审，此检查不构成匿名性证明。最终构建仍提示原地图主包体积较大。[扫描记录](privacy-scan.json)

{chr(10).join('!['+name+'](screenshots/'+name+'.png)' for name in browser['screens'])}""")
write("06_待补资料与风险清单.md","""# 待补资料及限制

- 已找到并实际运行匹配 A 版的 Python 原型。项目可联调本机副本；其他机器需自行配置相同来源、依赖与使用授权。专利申请状态、竞赛披露/论文/开源许可由权利人确认。
- 真实 OD 仅有 800 条预览，缺少完整有权明细与相应中间 GPS、车辆类别、能源、载荷和准入资格。原型样本不能自动与这批 OD 配对。
- 既有武汉路网有向但覆盖有限，转向、限重限高、实时施工、历史政策有效版本、桥隧准入及坐标对齐仍待补证。演示规则可调整，不据此给现实车辆通行承诺。
- 本版本优化范围是有界候选路径与离散发车窗口；没有推定实时拥堵、货运订单到达约束、连续时间全球最优或未观测运输需求。
- 位置误差采用原型投影米。候选一致性仅覆盖登记规则。完整 ZIP、GCJ02 自动转换、任意坐标系推断和真实货运识别未实现。
- 官方标准全文条款、区域/年份电网因子、工况油耗/电耗、载荷及怠速参数未独立核定。没有功率仪实测，不能报告压缩节电量或武汉实际减排量。
- 已验证 Win/Edge 本机与登记路径导入；系统原生文件选择对话框的人工交互和其他机器环境需现场确认。默认展示摘要使用固定合成输入，仅本机服务可重新启动原型或导入文件。真实路线发布仍沿用既有去识别复核。
- 浏览器测试、定点内存采样和发布文件文字扫描只能覆盖各自检测范围。外部在线底图可用性、电池功耗、长期多浏览器性能与法律匿名性未由本轮证明。""")
