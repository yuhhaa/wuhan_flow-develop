# 本机复现与撤回

使用现有项目依赖，Windows、Edge、Node、Python 3.11，在项目根目录执行以下命令。Python GIS 库沿用已存的 shapely、pyproj、SciPy、NumPy、Pillow 及 Matplotlib。输出目录独立于正式版和所有旧候选。

```powershell
$env:PYTHONPATH='tmp/citywide-lod1-audit/pylib'
python -X utf8 web/scripts/landform/terrain.py
python -X utf8 web/scripts/landform/details.py
python -X utf8 web/scripts/landform/coverage.py
python -X utf8 web/scripts/landform/spatial.py
cd web
node scripts/landform/lake-check.mjs
npm run typecheck
npm run lint
npm test
node scripts/landform/build.mjs
node scripts/landform/serve.mjs
```

打开 [独立候选工作台](http://127.0.0.1:5301/workspace)，启用三维，展开「自然地理与业务图层」后选择「三地貌联合试点」。取景框用于定位，全市浏览仍共用工作台相机。汉口与沌口近模按可见范围和缩放级别加载。既有木兰山与新磨山激活窗直接切换时，先解除原高程源再装载下一源。任意地点可切回二维。正常默认的公开演示只载入合成业务数据；真实 GPS 按原项目的授权本地测试入口验收。

在另一个终端的 `web` 目录运行验收。性能期间顺序执行，避开并发构建与其他浏览器试验。

```powershell
node scripts/landform/edge.mjs baseline gallery
node scripts/landform/edge.mjs trial gallery
node scripts/landform/continuity.mjs
node scripts/landform/paired.mjs
node scripts/landform/heads-check.mjs
python -X utf8 scripts/landform/report.py
python -X utf8 scripts/landform/manifest.py
python -X utf8 scripts/landform/verify-delivery.py
```

预览服务监听 127.0.0.1。停止 5301 服务即可撤回，正式入口、历史 M2 和汉阳 A/B/C 独立构建仍可照原方式启动。若需撤回开发源改动，先对照 `changes.csv` 的当前哈希与 `tmp/landform-before/web/src/map/` 的改前文件，保留任何后续编辑。新构建输出到 `tmp/landform-build`，派生资产位于 `tmp/landform-assets`。本机项目根目录没有 Git 元数据，备份与历史构建校验使用文件 SHA-256。完整来源及下游署名见 [来源清单](sources.csv) 和 [许可声明](NOTICE.txt)。
