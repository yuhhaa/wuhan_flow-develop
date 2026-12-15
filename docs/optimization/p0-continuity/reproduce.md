# 复现与回滚

在工程的 `web` 目录运行以下 PowerShell 命令，使用已有依赖及本机 Edge。

```powershell
npm.cmd run dev -- --port 5323 --strictPort
```

另开终端进入 `web`，执行下列操作。原版采证脚本使用 5336 端口，以只读方式从备份替换模块；现版使用 5323。两个录屏均捕捉 Edge 合成器画面。全天脚本临时使用 5335，两次依次运行。各次原始记录写入本报告的 evidence，重跑前可复制该目录以保留旧测量。

```powershell
node scripts/p0-edge.mjs before
node scripts/p0-edge.mjs after
node scripts/p0-controls.mjs
node scripts/p0-replay-day.mjs
node scripts/p0-replay-day.mjs --visibility
$env:D4_URL='http://127.0.0.1:5323'
$env:D4_OUTPUT='../docs/optimization/p0-continuity/evidence'
node scripts/d4-late-result.mjs
node scripts/d4-route-handoff.mjs
node scripts/phase4-routing-browser.mjs
$env:P0_EVIDENCE='1'
npx.cmd vitest run --reporter=dot --maxWorkers=3
npm.cmd run typecheck
npm.cmd run lint
npm.cmd run build -- --outDir ../tmp/p0-continuity
```

从工程根目录运行 `python tools/competition/p0_verify.py` 与 `python tools/competition/p0_replay_metrics.py`。前者独立读取原始路网、参考面、冻结记录与 Edge 实际下载的 JSON。后者汇总实际显示位置和可见性，区分场站停留及视口预算。

## 回滚

根目录没有 Git 元数据。下列脚本默认预检清单中的工程文件与原始备份的 SHA-256，显式加 `-Apply` 才执行。请先关闭 P0 预览及开发服务器；存在后续修改时脚本停止，须按差异人工合并。回滚复制 8 个原始源码，将本轮新增的运行模块、测试及核验脚本移入报告目录的 rollback-added，历史证据保留。完成后从 web 重新构建。现有用户会话可重新选择单笔路线并叠加到工作台。

```powershell
& ./docs/optimization/p0-continuity/rollback.ps1
& ./docs/optimization/p0-continuity/rollback.ps1 -Apply
```
