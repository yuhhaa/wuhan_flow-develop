# 统一平台 2.5 团队环境与资源

团队以 develop 为基准，日常使用本地单站 http://127.0.0.1:5256/workspace 。5257 是负责人对照验收时设置的端口。不要从旧预览服务拼接页面。

## 最小环境

推荐 Windows x64、Node.js 24 LTS、npm、Git LFS、Edge WebGL2。使用 Python 3.11 x64 和原 Windows DLL 做研究计算。从仓库根目录以 PowerShell 执行。

~~~powershell
git lfs install --local
git lfs pull
git lfs fsck
npm ci --prefix web
python -m venv .venv
$env:Path = (Resolve-Path .venv/Scripts).Path + ";" + $env:Path
python -m pip install numpy==2.4.3 scipy==1.17.1 pyproj==3.7.2 shapely==2.2.0 osmium==4.3.2 Pillow
python -B web/scripts/platform/team_check.py
npm --prefix web run platform
~~~

版本取自验收机。若包源或历史快照不可用先联系负责人。可通过 WF_PYTHON 指定含依赖的解释器，WF_PLATFORM_PORT 选择空闲端口。默认仅监听 127.0.0.1。/api/platform/status 的 city 表示三维入口已装载，engines 是接口名称，不能代替路网就绪性检查。缺高级资产仍可使用二维、演示回放及原版任务。研究面板如提示服务未就绪，保留严格核验，勿以改模式绕开输入错误。

## 按来源恢复

| 类别 | 位置和取得方式 | 缺失影响 |
|---|---|---|
| A 已有代码和索引 | web/src、web/scripts/platform、web/scripts/terrain-d3/{roads-index,relief-index}.json、web/scripts/city-procedural/templates.json、docs/3d-city-sandbox/city-procedural/sites.json、web/public/geo 下现有 GLB、LOD1 和演示资源 | 基础页面、原有地图或地标不可用 |
| A 已有研究依赖 | docs/optimization/universal-od-research 下的 phase1-road-network/*.sqlite（Git LFS 实体）、phase2-1-routing-simulation/shortest.dll、phase2-2-routing-quality/phase22-search.dll、原 OD、旧见证、2.3 适配器、2.4 求解与复核代码、冻结请求及必要审计表 | 旧合同或研究接口不可用。SQLite 的 SHA-256 必须是 b7016aefc22a3bd950df9d8810a41e1f8c9c977df975e0b013eb69c2fee14d42 |
| A 既有受控输入 | tmp/terrain-water-audit/districts.json、osm.geojson.gz，以及历史 main 已存的 tmp/citywide-lod1-audit/ranges/hubei-261201.osm.pbf | 旧研究基准所需。本次未再上传或替换这些历史对象 |
| B 公开来源 | npm 锁文件、PyPI 环境、Geofabrik 湖北快照、Copernicus DEM GLO-90。快照见 phase2-3/road-network-v2/input-manifest.json，DEM URL 与摘要见 docs/3d-city-sandbox/terrain-water-audit/dem-files.json | 历史归档可能轮替，不能用 latest 代替。下载须核对来源及使用条款 |
| C 可重建 | web/node_modules、本地 .venv、tmp/wf-platform-25、下述 v2 SQLite 与水面索引 | 各成员本地生成，不能提交。构建预览仍需开发中间件与本地资源 |
| C/D 需要完整输入或单独授权 | tmp 下的 lod1-batch2-assets、city-procedural-assets、nature-p1-r1、landform-assets、industrial-d1-assets、industrial-d2-assets、terrain-d3-assets-v2 | 缺完整地形、建筑、纹理和厂区资产会关闭三维或出现局部回退，不能声称 13 区完整验收 |
| D 单独提供 | 无法按摘要重建的受控资源、原始测绘或第三方素材、完整的本机研究冻结归档 | 由负责人确认使用权后通过受控渠道提供，不能把整个 tmp、docs 或虚拟环境打包 |
| E 禁止加入 | 新 PBF、候选 SQLite、私有 GPS、真实车辆或订单、密钥、.env.local、个人研究原稿、缓存及未授权数据 | 不进入暂存区、PR 或前端 public。AI 未配置时可查看本地规则摘要，真实 GPS 仅按已有授权流程在本机验证 |

## 研究数据恢复

在已安装上述解释器依赖的仓库根执行。已有原文件先验摘要。缺文件才使用 --download，历史 URL 是否持续可用由供应商决定。

~~~powershell
python -B web/scripts/platform/team_check.py --download --build
python -B web/scripts/platform/team_check.py --download-dem
~~~

来源为 [Geofabrik 湖北](https://download.geofabrik.de/asia/china/hubei.html)，OSM 数据及随附派生路网、道路差异、政策区间和空间冲突索引注明 © OpenStreetMap contributors，[ODbL 1.0](https://www.openstreetmap.org/copyright)。新输入 hubei-261211.osm.pbf 的 SHA-256 为 c08e9ed7d42e62527a553c08945a8066031c86cbc166fd15e8377002014cf54d。下载失败可向负责人获取同摘要的许可副本，置于本机仓库根，再单独运行 --build。程序仅创建缺失项，任何摘要不符均停止，不修改既有路网。Python、SQLite、GEOS 或压缩库版本变化可能影响字节结果，不要跳过校验。

在 docs/optimization/universal-od-research/phase2-3/ 下核对以下本机文件。

| 相对路径 | SHA-256 |
|---|---|
| road-network-v2/candidate/wuhan-highway-20261212-phase2-3-v2.sqlite | c27585a9dcaa72b08792a92c1a16d54e970dd3b4c454e441361b6cafe53bed76 |
| od-comparison/adapter/waters.json.gz | 6bee95f50f86f505f933e510cfdb684292e1bd8ecab70b1cace59e5b0988db63 |

--download-dem 按冻结清单逐个校验高程文件。数据使用应参照 [Copernicus DEM](https://dataspace.copernicus.eu/explore-data/data-collections/copernicus-contributing-missions/collections-description/COP-DEM) 许可与署名要求。DEM 本身不足以还原全部三维资源。已有 web/scripts/lod1/batch2-package.py、city-procedural/{extract,generate}.py、nature/{spatial,surface,package}.py、landform/terrain.py、industrial-d2/bake.py、terrain-d3/{generate,roads}.py。它们还依赖旧加工输入及工具，有些会写归档或索引，只能在独立副本中按各阶段记录运行。一般开发优先使用经授权核对的成品目录。恢复资源后重启服务，打包版重新构建。

## 自检

~~~powershell
python -B web/scripts/platform/team_check.py --require-full
npm --prefix web run typecheck
npm --prefix web run lint
npm --prefix web test -- --config scripts/platform/vitest.config.mjs
npm --prefix web run platform:build
npm --prefix web run platform:preview
~~~

--require-full 检查库摘要、主要文件及目录存在性，不检查每片瓦片。预览需先停同端口开发进程。进入工作台播放、切三维、进入运输规划并检查原机位。确认 OD1167 严格默认、模拟需确认方向、S1 独立核验与 2.2 对照。严格模式不将未知权限当成合法许可。若要通过本地接口重算全部研究请求，设置 WF_PLATFORM_PORT 为实际端口后运行 python -B web/scripts/platform/replay.py --fresh。

## 证据范围

本目录 changes.csv 与 SHA256SUMS.txt 保留原验收机 77 项范围的清单，包含未发布的截图，不能对精简检出直接运行 inventory.py 或 history.py。完整归档由负责人保留，发布文档用文字列出离线图片路径。团队检出含回放 CSV、浏览器与性能 JSON、双轨合同结果和原独立复核表。test-schedule.json 属于测试运行时产物，复跑单独生成。原 OD 及冻结证据不得覆盖。遵守根目录 CONTRIBUTING.md，显式暂存本人改动后向 develop 提 PR。

