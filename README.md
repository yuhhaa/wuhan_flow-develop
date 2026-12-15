# WUHAN FLOW · 武汉低排放区车流可视化平台

阶段 2.5 将城市总览、地图工作台、运输规划、协同调度、节能减排、对比分析、数据管理和全站 AI 助手接入同一个 React 平台。车流演示使用合成车辆。调度当前可定位合成车，车队 CO₂e 归因、道路碳流和 Pareto 调度尚未实现。

**先看 [团队安装与资源清单](docs/development/platform-integration/team-environment-requirements.md)**。默认打开 [本机统一工作台](http://127.0.0.1:5256/workspace)，无需单独启动历史网页。需要本地研究路网和额外三维资源才能复现完整场景。严格核验不默认放行货车，模拟路线不可作为实际导航。[2.5 验收记录](docs/development/platform-integration/regression-report.md) · [架构](docs/development/platform-integration/existing-platform-architecture.md)

## 安装与启动

推荐 Windows x64、Node.js 24 LTS、npm、Python 3.11 x64、Git LFS 和支持 WebGL2 的 Edge。路由候选使用随仓库封存的 Windows DLL。前端使用 React、TypeScript、Vite、MapLibre GL、deck.gl、Three.js 和 Zustand。路由计算使用 Python、SQLite、投影与几何计算库和原生搜索器。

在 PowerShell 从仓库根目录执行。Git LFS 提供路网 SQLite 实体。

```powershell
git lfs install --local
git lfs pull
npm ci --prefix web
npm --prefix web run platform
```

打开 [本机工作台](http://127.0.0.1:5256/workspace)。首次进入有动态开屏，可点“跳过”。整合构建和预览使用 npm --prefix web run platform:build 和 npm --prefix web run platform:preview。原版仍可用 npm --prefix web run dev -- --port 5256 --strictPort 单独启动。下文独立候选与原版构建命令供对照和回滚。

## 启动独立路由候选

在另一个 PowerShell 窗口，从仓库根目录执行。将本地虚拟环境加到当前会话 PATH 后，启动脚本会使用该环境的 Python。

```powershell
python -m venv .venv
$env:Path = (Resolve-Path .venv/Scripts).Path + ";" + $env:Path
python -m pip install numpy scipy pyproj "shapely>=2.1" osmium
$phase = "docs/optimization/universal-od-research/phase2-2-routing-quality"
& "./$phase/start.ps1"
```

API 使用本机 5395，候选前端使用 5396。在“全市选点”中点选并确认两端道路与方向，再比较 S0、S1、S2。选“严格核验”可检查准入证据对结果的影响。结束时在同一窗口运行 `& "./$phase/stop.ps1"`。[自由选点](http://127.0.0.1:5396/routing) · [同机位对照](http://127.0.0.1:5396/phase22/gallery/compare.html) · [版本范围、算法和证书](docs/optimization/universal-od-research/phase2-2-routing-quality/README.md)

## 配置与资料

- **AI**　需要模型问答时，复制 `web/.env.example` 到 `web/.env.local`，填写兼容接口基址（以 `/v1` 结尾）、模型名和服务端密钥，重启 dev 或 preview。仅部署静态产物时，需要单独提供同源问答服务。[AI 配置](docs/ai-assistant/README.md)
- **GPS**　共享演示使用合成样本。真实观测、车辆标识、授权清单及可定位截图保存在本机受控目录。验收需要已授权样本和本机指纹清单。[本地导入验收说明](docs/real-gps-local-test/README.md)
- **地图与碳排放**　三维沙盘、空间来源与授权、估算因子和复算证据分别见专题目录。[三维沙盘](docs/3d-city-sandbox/) · [地图来源](docs/map-data-sources.md) · [D5 核算方法](docs/optimization/d5/methodology.md)
- **版本**　生产工作台和 event-label-v3 的冻结回归保存在当前工程中。阶段 2.1、2.2 的研究服务、原始 OD 与逐边证据位于原目录。数据与模型口径见 [路由研究索引](docs/optimization/universal-od-research/README.md)。

## 验证

从仓库根目录运行。完整前端测试含 D4/D5、政策和 GPS 隔离单测。

```powershell
npm --prefix web run typecheck
npm --prefix web run lint
npm --prefix web test
npm --prefix web run build
npm --prefix web run preview -- --port 5257 --strictPort
```

预览入口为 [本机生产工作台](http://127.0.0.1:5257/workspace)。以下两条只读核验已有封存及见证。

```powershell
python -B docs/optimization/universal-od-research/phase2-1-routing-simulation/release.py
python -B docs/optimization/universal-od-research/phase2-2-routing-quality/release.py
```

**全量重算请在独立验收副本中运行。** 副本需含锁定依赖、LFS 实体及受版本管理的 `tmp/` 输入。先在副本启动 2.2 的 5395/5396 服务，再运行以下命令。HTTP 回放核对 1,188 组 OD 的两种模式与三个情景；双轨重算核对每轨 192 项任务的三个情景。验收时检查生成的 `frozen-check.json` 中 `differences` 为空且 `solverBundleMatchesFrozen` 为真。保留原封存结果作对照。

```powershell
$phase = "docs/optimization/universal-od-research/phase2-2-routing-quality"
python -B "$phase/http_replay.py"
node "$phase/frozen-check.cjs"
python -B web/scripts/d4-reconcile.py
python -B web/scripts/d5-reconcile.py
```

## 五人协作

从 `develop` 建个人功能分支，提交 PR 到 `develop`，集成验收后由负责人发起到 `main` 的 PR。已有个人开发分支的成员使用对应分支。模块认领、接口变更和证据要求见 [团队协作规范](CONTRIBUTING.md)。
