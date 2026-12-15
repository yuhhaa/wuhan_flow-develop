# 复现、数据来源与回滚

本机候选位于 [5312 工作台](http://127.0.0.1:5312/workspace)。单击「切换二维/三维」，展开「自然地理与业务图层」，选择「沌口三栋厂房」。勾选「工业 LOD2 示意构造」查看替换几何，取消则在同一相机和时钟下恢复原生 MVT 建筑。降低缩放或移出视口会自动归还原生所有权，重新靠近时按需加载。

## 可复现输入

湖北 2026-12-01 OSM 快照，SHA-256 为 af20476662a63add65717b8dd39faf2c8c721eb8e77ac80410130ef34de531b8。UID 615187815、615187816、615187822 均为 way v1、building=industrial，原始 height 分别为 5、6、10 米。轮廓读取首批完整 MultiPolygon，渲染来源读取首批 ID 台账；全部属于 tile owner。GLB 使用东、上、南局部米制轴，锚点 114.1802°E、30.4774°N，换算比例与 MapLibre MercatorCoordinate 一致。窗、门、设备、水位及室内结构无资料，本包只含外壳、示意板材和基座。© OpenStreetMap contributors，OSM 派生几何按 ODbL 1.0 署名；板带规则、有限色板图集均由项目生成。[许可](https://www.openstreetmap.org/copyright) · [同版输入核对](../realism-rebuild-audit/building-ids.csv)

在项目根目录运行下列命令，使用现有本地 Python GIS 库与前端依赖。

```powershell
$env:PYTHONPATH='tmp/citywide-lod1-audit/pylib'
python -B -X utf8 web/scripts/industrial/generate.py
python -B -X utf8 web/scripts/industrial/verify_geometry.py
python -B -X utf8 web/scripts/industrial/check_rebuild.py
cd web
npm run typecheck
node scripts/industrial/build.mjs
node scripts/industrial/serve.mjs
```

在另一终端的 web 目录顺序执行。性能测试使用本机构建和瓦片，单独打开 Edge 进程，避免同时执行构建和其他浏览器测试。

```powershell
node scripts/industrial/browser.mjs gallery
node scripts/industrial/detail-gallery.mjs
node scripts/industrial/draws.mjs
node scripts/industrial/performance.mjs pairs
node scripts/industrial/lifecycle.mjs
node scripts/industrial/timings.mjs --extended
node scripts/industrial/endurance.mjs
python -B -X utf8 scripts/industrial/report.py
python -B -X utf8 scripts/industrial/package.py
python -B -X utf8 scripts/industrial/manifest.py
python -B -X utf8 scripts/industrial/verify_delivery.py
```

归档原始证据后，复测可在项目副本中进行。配对与像素测试会跳过已有轮次，完整复测须在副本的 industrial-lod2 证据目录移开 pairs/ 和 timings.json。截图、功能和长播脚本会写入固定文件名。

## 恢复

- 本次独立构建启用 VITE_FACTORY_LOD2。正式入口与已冻结的 M2、三地貌预览各有独立构建；停止 5312 的服务即可撤下候选。
- 当前会话只恢复三栋原生壳时，使用面板复选框。用户筛选、二维、缺包、解码错误和过期请求都走原有 MVT 路径。辅助背景包保留旧 GLB 中其他 24 栋的原顶点记录，剔除这三栋旧顶面及饰带。
- 源码级回滚先比对本轮 changes.csv 的哈希，再从 tmp/industrial-before/ 中按相对路径恢复此前文件；若哈希已变化，先保留后续编辑。新增脚本、独立资源、构建和证据不影响其他入口。[修改清单](changes.csv) · [保护资源核对](protected.csv)
