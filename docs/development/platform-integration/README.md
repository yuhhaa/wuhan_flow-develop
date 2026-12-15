# WUHAN FLOW · 阶段 2.5 统一平台

> **团队克隆请先读 [环境与资源说明](team-environment-requirements.md)**。下文记录负责人本机 A/B 验收，5257 为并排测试端口。单独启动使用 5256。截图、完整封存和输入数据仅在验收机。changes.csv 和 SHA256SUMS.txt 指向原始 77 项本机范围，团队检出请运行 python -B web/scripts/platform/team_check.py。

**验收请打开 [统一工作台](http://127.0.0.1:5257/workspace)。** 同一站点顶部可进入城市总览、地图工作台、运输规划、协同调度、节能减排、对比分析、数据管理和 AI 助手。仅为本机 A/B 对照保留 [原平台](http://127.0.0.1:5256/workspace)。普通使用不需启动历史研究网页、D3 或自然地理服务。

原程序、2.4 与 D3 候选均保留。整合版复用原 React 应用及品牌，开关由新启动器提供。原生产搜索仍用于任务和批量实验，2.4 走同源研究接口。研究模拟的 S1 和 S2 各 865 / 1,188，严格模式 0。**研究模拟含权限待核路段和研究门禁例外，实际货车许可未知，不可直接用作导航。**

## 本机使用

PowerShell 进入项目 web 目录。使用现有 Node、npm 依赖与 Python 环境。单独运行时可省略端口变量，默认使用 5256。若原站仍在 5256，使用以下并排验收配置。

~~~powershell
Set-Location web
$env:WF_PLATFORM_PORT='5257'
npm run platform
~~~

若另行安装 web 依赖，按 package-lock.json 使用 npm ci。Node 22.12+，实测 Node 24.16.0。Python 需满足原 2.4 环境，必要时指定 WF_PYTHON。原两版路网、阶段 2.3 和 2.4、本地三维资源及其索引必须就位，详见 [工程盘点](existing-platform-architecture.md) 与 [部署依赖](api-integration.md)。本地未跟踪的候选目录和 tmp 资产不保证随 Git 克隆到另一台机器。没有将原始 PBF、真实 GPS 或密钥打进网站。

用 npm run platform:build 在 tmp/wf-platform-25 构建。停止同端口开发服务后运行 npm run platform:preview 启动打包预览。研究计算与瓦片依赖本地中间件，不能只分发静态 HTML。回退时停止整合进程并使用原 npm run dev -- --port 5256 --strictPort。原启动方式不启用整合开关，无需重置 Git 或替换路网。

## 从这里验收

| 内容 | 文件 |
|---|---|
| 真实入口、端口、调用关系 | [整合前工程审查](existing-platform-architecture.md) |
| 导航、业务入口与复核步骤 | [功能映射](feature-entry-mapping.md) |
| 搜索器、双版本与逐边复核 | [路由引擎](route-engine-integration.md) |
| 三维资产、13 区图层与回退 | [三维整合](3d-map-integration.md) · 13 区取景图（本地留存 `evidence/districts.png`） |
| 相机、车辆、路线与时间轴 | [状态管理](unified-state-management.md) |
| 本地服务、代理和输入 | [API](api-integration.md) |
| 同机交错测试与资源释放 | [性能验收](performance-acceptance.md) |
| 测试方法、原始证据与限制 | [回归报告](regression-report.md) |
| 变更与复核 | [逐文件清单](changes.csv) · [SHA-256](SHA256SUMS.txt) |

导航（本地留存 `evidence/navigation.png`） · 二维回放（本地留存 `evidence/traffic-2d.png`） · 三维沙盘（本地留存 `evidence/hankou-3d.png`） · 全城鸟瞰（本地留存 `evidence/city-overview.png`） · 路线对比（本地留存 `evidence/routing.png`） · 三维运输规划（本地留存 `evidence/routing-3d.png`） · 逐段证据（本地留存 `evidence/edge.png`）

## 如何复现

从 web 目录执行。回归与图库脚本按上述端口配置，性能测试另需在 5256 启动原站。smoke.mjs 自行使用临时 5258，结束即关闭。先核对交付摘要，浏览器和测试脚本复跑会更新本轮证据。

~~~powershell
python -B -X utf8 scripts/platform/inventory.py
python -B -X utf8 scripts/platform/history.py
node scripts/platform/frozen.cjs
npm run typecheck
npm run lint
npm test -- --config scripts/platform/vitest.config.mjs
npm run platform:build
node scripts/platform/smoke.mjs
python -B -X utf8 scripts/platform/replay.py --fresh
node scripts/platform/flow.mjs
node scripts/platform/city.mjs
node scripts/platform/gallery.mjs
node scripts/platform/fallback.mjs
node scripts/platform/performance.mjs
~~~

replay.py 的 --fresh 选项以新文件完整重算，不加该选项时校验已完成行并补跑缺项。changes.csv 使用仓库根相对路径，记录原文件及新增项，排除两张清单自身、另行复跑的带时间戳 CSV、依赖缓存及可再生成的打包目录。SHA256SUMS.txt 也以仓库根为基准，额外覆盖 changes.csv。inventory.py 默认只校验，--generate 仅用于发布新一轮本地证据时更新本目录清单。

当前候选尚未提交、推送或合并。优先验收上方统一入口，旧服务只用于需要比较或回退时。
