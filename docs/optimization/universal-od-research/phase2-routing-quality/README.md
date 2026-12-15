# 武汉全域道路权限与路径质量 · 阶段 2 候选

**冻结的 1,188 组 OD 全部能在两端找到道路，双端同时具备严格货车准入依据的为 0 组。** 新工作台在选点时显示证据缺口。能确认道路的局部样区已打通政策搜索、独立复核、逐边绘图和证据导出。当前适合负责人验收这套机制，全域货车规划仍受准入数据限制。[原始 OD 结果](od-validation-results.csv) · [13 区统计](district-results.csv)

## 打开试点

- [路径规划候选](http://127.0.0.1:5392/routing)。保留“武昌 · 平行通道对照”，查看每端的道路方向和准入依据，分别点“确认起点方向”“确认终点方向”，再点“计算并独立复核”。
- 点 S0、S1、S2 或已核验候选下拉框比较。在地图点青色路线，或点下方逐边记录，可查原始 way、方向、上海时刻、距离和政策判定。“导出本次核验证据”保存全部三方案的同一结果对象。[实路证书示例](real-road-witnesses.json)
- [道路覆盖工作台](http://127.0.0.1:5392/workspace)。按区查看原始、已接入、严格准入、权限未知及原始道路空白格。放大看实际道路。切换到“新洲 · 权限待核”，可复现道路可见但无法出具合规证书的情况。[新洲截图](route-comparison-gallery/xinzhou.png)
- 武昌同机位对照中，S0 行驶 190.13 m，S1 绕行至 285.34 m，S2 在起点等 72 s 后走 190.13 m。紫色窗口是验收用假设政策。长短两条通道都有实际 OSM 段序。[S0](route-comparison-gallery/S0.png) · [S1](route-comparison-gallery/S1.png) · [S2](route-comparison-gallery/S2.png)

## 验收结果

| 项目 | 结果 |
|---|---|
| 原 OD 权限门 | 13 区、2,376 次端点，18 次有严格候选，0/1,188 双端严格，1,188 次返回权限待核，均未开始路线搜索 |
| 实路见证 | 武昌三方案给出 5 条已复核候选；分区、桥隧、匝道及单向等独立控制再产生 39 条。共 44/44 通过，仅代表这些样例 |
| 空间与时间 | 19 个手算边界通过；对短通道逐秒枚举、重叠政策、豁免、断链、篡改、单行逆选与裁判失败的反例均按预期处理 |
| 小中图质量 | 独立完整路径枚举，小图 8 条，中图 4,096 条，三方案最优值与前三个候选目标值一致 |
| 生产回归 | 归档与显式 v3 各 192 个冻结请求，1,152 条场景无差异；typecheck、lint、完整测试及候选构建通过 |
| 实际浏览器与性能 | Edge 158、1440×900，完成三方案、逐边选择、权限拦截、证据下载及迟回应答检查。性能报告区分新进程、常驻进程和页面交互时延 |

[准入与地图](access-ui-design.md) · [政策几何与时间](policy-geometry-audit.md) · [绕行与最优性边界](route-quality-analysis.md) · [独立验收](independent-verification.md) · [性能与原始样本](performance.md) · [修改文件与 SHA-256](changes.csv)

## 启动与复验

在工程根目录打开两个 PowerShell 终端。第一行启动只读 API 和计算进程，第二组启动候选前端。两者仅绑定本机回环地址，前端通过同源代理访问研究接口。

```powershell
python -B docs/optimization/universal-od-research/phase2-routing-quality/preview.py
```

```powershell
Set-Location web
npm.cmd run dev -- --mode routing-quality --config vite.routing-quality.config.ts
```

在阶段 2 报告目录可以分别运行下列命令。验证程序会重写该目录的派生测量记录；如需逐字节保留这份交付，应在工程副本中复算。Python 使用工程已有的 Python 3.11、pyproj 和阶段 1 的 Shapely 依赖。数据库以 SQLite 的只读 URI 打开。工作台运行不需要重新提取 OSM 或启动生产规划服务。

```powershell
python -B validate.py
python -B road_controls.py
node frozen-check.cjs
node browser-check.cjs
python -B benchmark.py
```

前端构建命令为 `npm.cmd exec -- vite build --mode routing-quality --config vite.routing-quality.config.ts`，在 web 目录执行，产物写入 `tmp/phase2-routing-quality-build`。候选预览复用本机精确版本的静态库和 SQLite 服务，独立构建目录单独复制到静态托管不能提供规划计算。停止 5391 和 5392 两个候选进程即可退出本轮。普通 Vite 模式继续加载原生产工作台及路网；本次变更清单列出研究目录以外的两个接入文件。[变更清单](changes.csv)

## 验收边界

严格道路为三个厢式货车类别均有准入证据的保守子集。阶段 1 的 1,647 段中，55 段因建筑或水域交叉证据而待核，本轮剩余 1,592 段、约 96.59 km。城市级 OD 的最优性证明率为 0/1,188。原样本没有进入搜索，不能估算武汉跨江行程的绕行质量或规划耗时分布。条件关系、尺寸许可、建筑解码缺口及真实政策的权威来源仍需复核。[逐段空间冲突](conflicts.json) · [原始来源及许可](../phase1-road-network/road-source-audit.md)

版本为 `phase2-quality-20261201-v1`，数据来源为 © OpenStreetMap contributors，ODbL。阶段 2 使用独立显示与计算入口。工程根目录没有 Git 元数据，本次以文件清单和 SHA-256 封存候选。在本目录运行 `python -B release_check.py` 可只读核验交付完整性。生产图、归档轨、event-label-v3、D4/D5 冻结材料的边界按原交付保留。[冻结双轨复验](frozen-check.json) · [清单摘要](changes.sha256)
