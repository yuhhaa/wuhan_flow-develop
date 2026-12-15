# 路由引擎与证据边界

| 操作 | 实现 | 数据与证据 |
|---|---|---|
| 生产任务、批量实验、旧链接 | web/src/competition/PlannerPage.tsx → planner.worker.ts → planner.ts | event-label-v3 及历史归档合同，继续使用原生产图、能耗与限制定义 |
| 自由选点与研究规划 | web/src/platform/PlanDesk.tsx → engine.ts → /api/routing/v24 → web/scripts/platform/routing.mjs → route_bridge.py | 只读加载 phase2-4/serve24.py 的接口函数，不启动其 HTTP 主程序 |
| 搜索与回放 | phase2-4/candidate.py、bounded.py、replay24.py | v2 视图，源节点与有向切段，带最后入弧的多标签搜索、逆向可采纳势、里程和时间资源、合法环路与整数等待区间 |
| 独立验证 | phase2-4/referee.py → phase2-3/od-comparison/verify_witnesses.py | 重读原始段、方向、节点、准入、转向及独立 LT-01 精确区间。执行逐边检查后才返回。历史对照保留其原核验口径 |
| 历史 2.2 | serve24.archived_comparison → phase2-2-routing-quality/evidence/witnesses | 检查原点击、已选方向、请求与规则完全一致，不合条件显示无匹配，不在 v2 上解释旧 sid |

原始 2.4 入口具有自行建图的 view.js 和独立 UI。整合版只使用其 Python 求解与读库函数，在 React 中呈现候选道路、方向、标签、三个情景、逐段时刻、政策冲突、等待与证据。默认严格模式，显式切换研究模拟时撤销方向确认。研究模式显示待核里程、研究门禁和实际许可未知。已选端点改动会使旧结果失效。默认的示例编号可换成任意原 OD，自动映射没有充分证据时保持空选项。

S0 保留反事实冲突，S1 固定发车，S2 按估算 CO₂ 排序，等待只发生在起点。原样本 5,400 秒期限、1,800 秒等待上限、60% 绕行上限、LT-01 禁占用及研究例外不变。界只对首选的主目标、当前方向和模型成立。图上红线由 S0 的实际冲突时间插值获得，点选青线可查看有向边贡献。2.2 对照首切按两版路径共同包围盒取景，后续切换维持机位。

[同源双模式回放](evidence/route-replay.csv)按请求记录两个模式各 1,188 行，每行包含三种状态、请求摘要、模型摘要、返回路线和边次数。测试脚本对每条返回见证重算规范化 JSON 的 SHA-256，并对照历史逐边审核表，检查首选目标、里程、排放、时刻与证明标记。8 组未确认仍按历史 endpoint_reconfirmation 统计。其余请求保留首阻断状态。Node 中继保留 Python 原始数字表示，浏览器导出使用接收到的原始响应，避免数值重新编码造成证据摘要变化。
