# 应用快照与修改文件

两份清单逐路径比较。最终恢复目录与当前工作区的 405 个纳入文件均逐字节核对了 SHA-256。

| 快照 | 文件数 | ZIP 字节 | 文件清单 SHA-256 |
|---|---:|---:|---|
| before | 391 | 706,327,190 | `7e806b390895149e67a3a56adf8cb76e3b98aa43832a1eb9740426dd06d1f222` |
| after | 405 | 706,351,848 | `20cbf4343469d2a068cfba46c5969239ce01b8196a68bbf90b769e0bcfbc5192` |

| 变更 | 文件 |
|---|---|
| 修改 | `README.md` |
| 新增 | `tools/competition/cohort_report.py` |
| 修改 | `tools/competition/gps.py` |
| 新增 | `tools/competition/match.ts` |
| 新增 | `tools/competition/replay.py` |
| 新增 | `tools/competition/research.py` |
| 新增 | `tools/competition/test_review.py` |
| 新增 | `web/public/competition/cohort-summary.json` |
| 修改 | `web/scripts/competition-acceptance.mjs` |
| 修改 | `web/scripts/competition-baseline.mjs` |
| 新增 | `web/scripts/competition-cohort.mjs` |
| 新增 | `web/scripts/competition-cohort.ts` |
| 新增 | `web/scripts/competition-decode-benchmark.mjs` |
| 新增 | `web/scripts/competition-performance-r2.mjs` |
| 修改 | `web/scripts/competition-soak.mjs` |
| 新增 | `web/scripts/competition-static-check.mjs` |
| 修改 | `web/scripts/gps-local.mjs` |
| 修改 | `web/scripts/od-checks.mjs` |
| 新增 | `web/scripts/private-gps-match.mjs` |
| 新增 | `web/src/competition/CohortResults.tsx` |
| 修改 | `web/src/competition/GpsLab.tsx` |
| 修改 | `web/src/competition/PlannerPage.tsx` |
| 修改 | `web/src/competition/planner.ts` |
| 修改 | `web/src/simulation/prebuiltCodec.ts` |
| 修改 | `web/src/simulation/resourceCache.ts` |
| 新增 | `web/tests/competition-accounting.test.ts` |
| 修改 | `web/tests/demo-resource-cache.test.ts` |
| 修改 | `web/vite.config.ts` |

快照工具 `tools/competition/snapshot.py` 在封存基线前建立，因此在两版中相同。另更新 `docs/competition-upgrade/README.md`，第二轮报告、截图、原始计时和逐任务实验结果位于本目录。验收文档与本机研究数据单独保存。

应用包覆盖前端源码、测试、脚本、锁文件、配置、公开运行资产及本工程研究适配代码。外部原型、授权原始数据、私有运行产物、依赖安装目录、浏览器和构建产物均需按其各自的授权与安装方式取得。
