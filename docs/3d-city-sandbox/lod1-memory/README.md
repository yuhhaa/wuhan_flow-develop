# 武汉首批 LOD1 内存复测与第二批制作交接

**独立优化版 F 在正常观看汉阳近景的三轮配对测试中同时达到 +128 / +64 MiB 目标。鸟瞰和中心城区中景仍超预算，保留现有发布入口。** 八个镜头中，F 和冻结首批版的可见建筑 UID 集合完全相同。第二批仅生成规划台账，详见[13 区制作与部署方案](batch2.md)。

## 最终优化版 F

A 为原 P1，B 为冻结首批 R2，C 仅调整视口外缓存。E 对缩放中的重复细化做了处理。在相同几何与所有权等级内，完整父瓦或完整子瓦已加载时，让原生 MapLibre 继续展示已有几何，等待缩放结束或最多 650 ms 再细化。有缺口的区域及原生重载直接请求。E 的汉阳 GPU 三轮增量均在 53 MiB 内，但带全图查询的两轮渲染私有增量仍达 144.2 / 160.0 MiB。[E 的原始镜头与状态](zoom-1/workspace-E.json)

F 继续加入两个源专属措施。离线逐瓦解码 2,623 个 PBF，生成 1,545 字节的非空索引，仅跳过已经证实为空的 1,890 个地址。非空请求继续走原生加载和错误回退。最后一个数据级 z15 以上没有符号或新布局，放大时允许复用同一份建筑网格。瓦片、着色、建筑高度、可点击属性和现有地标资产沿用 R2。[空瓦校验器](../../../web/scripts/lod1/occupancy.mjs) · [独立优化构建](../../../tmp/lod1-memory-sparse/) · [资产哈希](rollback.json)

**正常观看组**的 A、B、F 使用相同相机、回放时钟和地图探针。三版都关闭自动化专用的屏幕像素回读、整图建筑查询及截图。原验收组为了证明可见性，在有建筑层的版本中会调用 readPixels，还会枚举全部可查询建筑，因此单列两组数据。两组都实际绘制建筑和车辆，均未强制 GC。表内是同轮 F 减 A，阈值按原始字节判定。

|正常观看配对顺序|P1 渲染 / GPU MiB|R2 渲染 / GPU MiB|F 渲染 / GPU MiB|F 相对 P1 增量 MiB|
|---|---:|---:|---:|---:|
|A/B/F|2357.29 / 301.36|2479.83 / 498.48|2450.17 / 360.75|+92.88 / +59.39|
|F/B/A|2372.98 / 319.73|2467.34 / 492.70|2455.14 / 363.55|+82.16 / +43.82|
|A/B/F|2372.48 / 300.97|2495.27 / 490.39|2500.16 / 354.94|+127.68 / +53.97|

**沿用原截图及整图查询口径，汉阳三轮有两轮同时通过。** 三次 F 减 P1 的渲染 / GPU 增量分别为 +122.62 / +51.68、+131.85 / +54.43、+16.82 / +59.25 MiB。第二轮渲染超限 3.85 MiB，GPU 三轮均通过。保留这一轮作为正式扩区前的回归样本。[三轮逐镜头差额](paired-stages.csv)

第一轮近景 B→F，视口外瓦片 60→0，GL Buffer 1,607→1,210，Texture 780→666。Worker 堆 1,083.8→1,082.6 MiB，后备存储 460.2→415.3 MiB，WDDM 专用 / 共享从 197.7 / 105.0 降到 166.6 / 77.0 MiB。正常观看的第二轮 B、F 渲染私有相近，第三轮 F 高于 B 4.9 MiB。稳定收益主要体现在 GPU 和缓存释放。第一轮带截图的 B 在汉阳视口外挤出网格和绘制属性的逻辑缓冲分别达 24,646,078 和 20,471,008 字节，F 这两项均为零。[逐阶段配对与阈值](paired-stages.csv) · [详细资源采样](stage-observations.csv)

**范围限制。** 正常观看三轮中，F 鸟瞰相对 P1 增量为渲染 +219.3～245.0 MiB、GPU +83.2～96.2 MiB。中心中景分别为 +168.6～301.4 MiB、+81.2～86.3 MiB。当前镜头需要绘制的城市几何超过 P1，清除视口外瓦片只能消除其中一部分。下一轮宜在独立试切中分别预算可见网格、每顶点属性和缩放瞬时驻留，保留 UID、内院、可视投影面积与原有筛选进行逐镜头对照。汉阳第三轮渲染余量只有 0.32 MiB，正式扩区仍需复测。

F 八镜头累计 PBF 请求从 275 降至 180，实际包体从 8.64 降至 8.61 MiB，主要省去了空瓦请求。首个可见建筑像素 R2/F 分别为 604.5/601.4 ms（各一次）。汉阳镜头帧间隔 P50/P95 为 8.3/10.8 ms。F 完成十轮切换、四次切页、属性查询和筛选。十轮切换后和四次切页返回再回二维，建筑源均已卸载，Three 均为 0/0，地图 GL Buffer/Texture 均为 313/238，GPU 进程私有分别为 336.1、440.5 MiB。GL 对象稳定可以证明这一层释放，不能单独证明驱动没有内存增长。[八镜头 UID 指纹与性能](visible-buildings.csv) · [完整操作记录](sparse-full/workspace-F.json) · [鸟瞰](sparse-full/F-overview.png) · [汉阳](sparse-full/F-hanyang.png)

**十分钟连续播放。** F 在原验收固定视口、保持三维与 2,000 辆车显示时连续运行 600.86 秒，记录 71,886 个 render 帧间隔，P50/P95 为 8.3/9.1 ms，其中 6 个超过 50 ms。十个逐分钟游标连续推进至 8,142。逐分钟样本中渲染私有最大 1,575.8 MiB，GPU 私有最大 295.5 MiB。导航初始二维单独采得渲染 2,174.0 MiB。长播采用固定视口，不代替鸟瞰转近景测量。对照用 C 也完成 600.86 秒，P50/P95 为 8.3/9.3 ms。[F 长播原始数据](sparse-long/playback-F.json) · [C 长播原始数据](cache-long/playback-C.json)

## 缓存定位试验的同机对照

Edge 158.0.4370.61，1440 × 900、DPR 1，每次新开浏览器进程。固定日期 2026-10-18，从同一游标开始播放，同一路线依次从鸟瞰、中景到汉阳近景（z17.8、俯角 55°）。每次镜头运动 2 秒，瓦片就绪后等待 300 ms，查询可见建筑、截图，然后采样。各构建沿用同一探针。建筑查询会产生临时对象。关闭外网以保持同源资产可复现。进程差额按同一轮原始字节计算后换算 MiB。

|轮次与顺序|A 渲染 / GPU 私有 MiB|B 渲染 / GPU 私有 MiB|C 渲染 / GPU 私有 MiB|C 相对 A 增量 MiB|
|---|---:|---:|---:|---:|
|1 · A/B/C|2300.50 / 327.40|2505.80 / 510.67|2403.66 / 391.49|+103.16 / +64.09|
|2 · C/B/A|2396.4 / 330.8|2503.9 / 510.2|2399.4 / 419.7|+3.09 / +88.98|
|3 · A/B/C|2381.0 / 330.5|2487.8 / 509.5|2469.7 / 389.9|+88.70 / +59.48|

C 的渲染进程三轮均通过 +128 MiB。GPU 严格按 +64 MiB 判断，三轮仅一轮通过。第一轮多出 0.09 MiB，不能取整后判为通过。首批此前的单次差额为 +137.5 / +175.4 MiB，本轮保留逐次读数，未用历史观测替换当前配对值。[第一次 P1](baseline-1/workspace-A.json) · [第一次 R2](baseline-1/workspace-B.json) · [第一次 C](trial-1/workspace-C.json) · [第二轮](repeat-2/) · [第三轮](repeat-3/) · [各阶段原始指标汇总](stage-observations.csv)

## 汉阳近景的内存来自哪里

|第一轮近景|A 原 P1|B 首批|C 仅限制建筑缓存|
|---|---:|---:|---:|
|页面 JS 堆 MiB|108.7|129.8|137.3|
|全部 Worker 已用堆 / 后备存储 MiB|1051.8 / 337.8|1101.8 / 415.5|962.9 / 339.5|
|WDDM 专用 / 共享 MiB|171.1 / 63.7|220.7 / 111.7|187.0 / 81.9|
|活跃建筑瓦片 / 视口外建筑瓦片|无该源|2 / 60|2 / 0|
|视口外原始 MVT 字节 / 绘制批次|0 / 0|3,081,224 / 92|0 / 0|
|地图 GL Buffer / Texture|1199 / 660|1622 / 788|1204 / 672|
|Three.js geometries / textures|35 / 0|35 / 0|35 / 0|

- **确认了跨级驻留。** B 在鸟瞰处已有 24 个视口外 z11–12 瓦片。进入中景后仍有 30 个 z10–13。到汉阳时有 z12 的 16 个、z13 的 14 个、z14 的 10 个、z15 的 20 个。当前仅剩两个 z15 瓦片、10,084 字节。近景阶段看到的内存差额受此前镜头影响。
- **原始属性、解码、渲染使用不同资源。** MapLibre 6.10 的 vector_tile_worker_source 会保留 Worker 端 vectorTile，并用 rawData.slice(0) 给主线程逐点查询。tile.latestRawTileData 与 latestFeatureIndex.rawTileData 指向同一份主线程数据，第一轮活动瓦片 2/2、缓存瓦片 60/60 验证了对象身份。渲染还使用挤出顶点、索引、按属性计算的高度与颜色及图集。应用只在点选时读取属性，没有发现一份常驻的全市建筑属性数组。原生 Worker 的细分瓦片还设有独立的有界缓存。其上限不能作为实占量。
- **修复局限于建筑源。** MapLibre 根据视口设置 TileManager 的 LRU，普通 R2 此机上限为 60。C 通过当前锁定版本的管理器将建筑源的视口外容量设为 0，复用原生 unloadTile 的 GL 销毁与 Worker 移除。保留可见瓦片、过渡所需父子瓦片以及浏览器对版本化静态文件的 HTTP 缓存。恢复瓦片时可能重新解码。基础地图和交通源仍使用各自的缓存。[接入代码](../../../web/src/map/sandbox/lod1.ts)
- **仍有进程级差额。** 第一轮 B→C，GL Buffer 少 418 个，Texture 少 116 个，GPU 私有少 119.18 MiB。C 与 A 的 GL 对象数已接近，GPU 私有仍相差 64.09 MiB。进程提交、驱动分配和跨帧缓冲的剩余份额无法仅由 GL 数量精确分摊。CDP Worker 堆、JS 后备存储、WDDM 用量和 OS 私有字节是不同口径，不能相加。此表为阶段观测，未声称捕获毫秒级峰值。

## 工作台回归

GL 计数采用 WebGL2 create/delete 配对，包含底图、交通和地标共用上下文中的对象。Three 取 renderer.info.memory。Worker 堆按 CDP worker target 汇总，并在原始 JSON 中逐个保留。渲染与 GPU 私有内存取本次 Edge 进程树的 Windows PrivateMemorySize64，WDDM 取 GPU 进程专用及共享用量。活跃与视口外缓存分别读取 TileManager 当前集合和原生 LRU。缓存为零仍会有可见对象和 HTTP 缓存。

C 走完八个镜头，鸟瞰 / 中景 / 汉阳 / 黄鹤楼 / 大桥 / 沌口 / 阳逻 / 纸坊的可查询唯一建筑分别为 **24,256 / 4,757 / 41 / 83 / 177 / 1,698 / 1,688 / 131**，与 R2 原验收一致。汉阳镜头 render 帧间隔 P95 为 11.5 ms。十轮切换后首批建筑源和 Three 图层逐次卸载，重复开启共新增 1 个 PBF HTTP 请求。四次往返数据配置页均恢复三维及 2,000 辆车。暂停游标与四项统计一致，点选返回 way/143496285、登记高度 5 m。切回二维和切页返回再切二维时，GL 计数均为 313 / 238，Three 均为 0 / 0，GPU 私有分别为 337.3 / 441.5 MiB。业务状态通过，进程内存未立即回落至启动值。[汉阳近景截图](trial-1/workspace-hanyang.png) · [鸟瞰截图](trial-1/workspace-overview.png) · [拾取截图](trial-1/workspace-inspect.png)

双槽队列试验 D 在筛选后定位的源就绪检查中超时，未进入发布选择。保留了失败现场。[D 实验记录](queue-1/outcome.md)

## 代码、复现与回滚

typecheck、lint 及独立生产 build 通过。将最终源码重建到另一个目录，入口 HTML 及分块资产共 32 个文件与已测 F 逐字节一致。完整 Vitest 回归 **52 个测试文件、257 项通过**，包括建筑空瓦、父子覆盖、停止缩放、超时细化、取消与卸载。另在生产浏览器注入一次 TileJSON HTTP 503，确认原建筑层和地标仍在、回放游标仍可推进。恢复资源、重新开启三维后本地建筑源正常就绪。路径规划与排放代码未改动。本轮浏览器使用合成回放，在线底图采用先前验收资料。[503 与恢复证据](format-fallback/workspace-F.json) · [先前在线底图接管验收](../lod1-release/evidence/online.json)

|用途|本轮文件|
|---|---|
|工作台可选建筑内存策略| `web/src/map/sandbox/lod1.ts`、`buildingZoom.ts`、`buildingOccupancy.ts`、`buildingOccupancy.json`（后三项在同目录）|
|调度与空瓦边界回归| `web/tests/buildingZoom.test.ts`、`buildingOccupancy.test.ts`|
|离线索引、生产浏览器、对照表与回滚校验| `web/scripts/lod1/{occupancy.mjs,workspace.mjs,memory-tables.py,check-memory-assets.py}`|
|GIS 复算、用地核查、选择条件与容量估算| `web/scripts/lod1/batch2-plan.py`，输出本目录 CSV、图和[第二批方案](batch2.md)|

原 P1 在 `web/dist`，首批生产构建在 `tmp/lod1-release-r2`。C、E、F 依次在 `tmp/lod1-memory-production`、`tmp/lod1-memory-coalesce`、`tmp/lod1-memory-sparse`。独立预览使用各自的生产 JS/CSS 和同一组已验哈希的资源。关闭试验预览即可返回原入口。默认环境不启用试验策略。实现前的源文件与原始探针另存在 `private/lod1-memory-before`。比对了 P1 备份中的 270 个文件，另有 133 个共用静态文件与 public 逐个核对。首批的 2,626 个建筑文件、2 个近景补丁和 237 个沙盘文件逐个对比。[回滚哈希](rollback.json)

在 `web` 目录执行以下命令可单独预览已测 F。

```powershell
npm.cmd run preview -- --outDir ../tmp/lod1-memory-sparse --port 5271 --strictPort
```

打开 `http://127.0.0.1:5271/workspace`，开启三维，通过“首批建筑 · 取景与筛选”选择各窗口。复现时先校验索引，再将构建输出到新的临时目录。下面的浏览器命令直接读取已测构建。同机对照须串行运行。使用新的 `--study` 名保留原始证据。

```powershell
node scripts/lod1/occupancy.mjs
$env:VITE_LOD1_MEMORY_TRIAL='sparse'
npm.cmd run build -- --outDir ../tmp/lod1-memory-rebuild
Remove-Item Env:VITE_LOD1_MEMORY_TRIAL
node scripts/lod1/workspace.mjs A --study=my-pair --profile --resident
node scripts/lod1/workspace.mjs B --study=my-pair --profile --resident
node scripts/lod1/workspace.mjs F --study=my-pair --profile --resident
node scripts/lod1/workspace.mjs F --study=my-visual
node scripts/lod1/workspace.mjs F --study=my-long --endurance
node scripts/lod1/workspace.mjs F --study=my-fallback --fail-once
python scripts/lod1/check-memory-assets.py
python scripts/lod1/memory-tables.py
```
