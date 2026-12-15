# 构建、复测与回滚

从项目根目录进入 `web`。P1、2A T 和自然候选 N 的生产构建、原始资源及数据快照须保持在本项目既有路径。M 单独输出至 `tmp/nature-p11-build`，其本地服务器从 N 的原始资源目录提供地理数据，沿用 T 版建筑服务器。默认工作台继续使用原有配置。

```powershell
Set-Location web
npm run typecheck
npm run lint
npm test
node scripts/nature/memory/build.mjs
node scripts/nature/memory/build.mjs --context
node scripts/nature/memory/preview.mjs --context
```

M2 单独输出至 `tmp/nature-p11-context-build`。带 `--context` 的预览服务默认监听 127.0.0.1:5296，省略该参数则为原 M 的 5295。可通过 `NATURE_PREVIEW_PORT` 指定空闲端口。用另一终端从 `web` 顺序执行下列命令。性能采样期间保持设备、窗口、车辆负载及其他浏览器负载相同，避免并发运行测试构建。脚本启动隔离的 Edge 实例。日常使用工作台无需 CDP。再次采集会更新专项证据文件，如需保留本轮原值请先复制本专项报告目录。

```powershell
node scripts/nature/memory/run.mjs attribution
node scripts/nature/acceptance.mjs M --p11 --group=G --tag=resource
node scripts/nature/memory/run.mjs acceptance
node scripts/nature/acceptance.mjs M --p11 --tag=mountain-switches --continuity --mountain-switches
node scripts/nature/acceptance.mjs M --p11 --tag=context-cache --retired-context-trial
node scripts/nature/acceptance.mjs M --p11 --entry-only --tag=faults --faults
node scripts/nature/memory/run.mjs context
node scripts/nature/memory/run.mjs heap
```

从项目根目录汇总数据。Python 需要 NumPy、Pillow、SciPy；可复用现有审查环境。指纹的 `check` 将各受保护目录中逐文件的路径及 SHA-256 按序汇总，并与开发前留存的清单逐字节比对。

```powershell
$env:PYTHONPATH='tmp/citywide-lod1-audit/pylib'
python -X utf8 web/scripts/nature/memory/compare.py attribution pairs gallery endurance
python -X utf8 web/scripts/nature/memory/compare.py pairs:M2 gallery:M2 endurance:M2 heap
python -X utf8 web/scripts/nature/memory/fingerprints.py check
python -X utf8 web/scripts/nature/memory/fingerprints.py delivery
```

**回滚。** 关闭 M 预览或将测试入口改回原 N 的 5282 工作台即可恢复原候选。三个独立构建各有自己的入口，可使用 `frozen-before.csv` 和 `frozen-after.csv` 验证。若需重新构建原逻辑，在不设置 `VITE_NATURE_MEMORY=1` 的环境中使用原自然环境构建配置。本轮无需切换生产路由、恢复地理文件或迁移业务数据。

**代码与证据。** 渲染适配在 `web/src/map/nature/memory.ts`，接入开关在同目录 `layers.ts`。专项图层与卸载测试在 `web/tests/nature-memory.test.ts`。本地入口与验收跑具分别由 `web/scripts/nature/server.mjs`、`acceptance.mjs` 扩展。独立构建、预览、A–G 归因、资源探针、报告汇总和文件指纹脚本在 `web/scripts/nature/memory/`。逐文件清单覆盖上述文件、独立构建及本目录的证据。[SHA-256 清单](sha256.csv)
