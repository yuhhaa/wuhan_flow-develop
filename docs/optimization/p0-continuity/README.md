# WUHAN FLOW 路径合规与车流连续性

18:45 发车的中型柴油车执行 S1 时，19:03:32.702 首次进入 LT-01，晚于 19:00 放行。保留原路线，在规划图旁显示首次入区时间与判定。回放存在可复现的整层清空问题，修复前延迟窗口使 317 个已绘制符号同时消失，修复后同机位、同一秒的 317 个符号均保留。[逐边复算](routing.md) · [回放核验](traffic.md)

## 查看修复

1. 打开[路径规划](http://127.0.0.1:5324/routing)，保持「三环线至龟山南路」、18:45、中型柴油、距离最短，选择 S1。地图下方可查看首次入区时刻，展开「实验技术信息与溯源」下载三方案完整 JSON。
2. 打开[地图工作台](http://127.0.0.1:5324/workspace)，在 08:59 附近播放并跨过 09:00。可以暂停、拖动、改变倍速、切换车型和能源。窗口读取失败时可在地图状态提示中重试。
3. 修复范围为普通工程源码，生产验证包位于 `tmp/p0-continuity`。在 `web` 下运行 `npm.cmd run build -- --outDir ../tmp/p0-continuity`，再运行 `npm.cmd run preview -- --port 5324 --strictPort --outDir ../tmp/p0-continuity` 即可恢复本地预览。D3、D4、D5 及其历史交付目录保留原版本。

## 实拍与结果

|对照|修复前|修复后|
|---|---|---|
|18:45 规划|[原图](evidence/before-route.png)|[新增入区读数](evidence/after-route.png)|
|09:00 窗口延迟 2.5 秒|[原图](evidence/before-boundary.png) · [Edge 录屏](evidence/before-boundary.webm)|[修复图](evidence/after-boundary.png) · [Edge 录屏](evidence/after-boundary.webm)|

|验收项|本次运行|
|---|---|
|静态与构建检查|[TypeScript](evidence/typecheck.log)、[ESLint](evidence/lint.log)、[独立生产构建](evidence/build.log)通过|
|完整测试|62 个文件，291 项通过，包括 192 项冻结请求、D4/D5 及本地观测隔离用例。[日志](evidence/tests.log)|
|单笔和批量|跨江自选点单笔与批量指纹、指标、恢复请求一致；无连通路线保持失败状态。[生产包 Edge 操作](evidence/production/routing-browser.json)|
|过期结果|实际 Worker 迟到回包及取消均通过；修改政策后旧的工作台叠加路线清除。[迟到响应](evidence/late-result.json) · [政策与地图核对](evidence/controls.json)|
|全天回放|2,000 辆合成车、24 个窗口，连续 621.963 秒，时钟推进帧间隔 P95 为 12.6 ms。[原始采样](evidence/day.json)|
|首次可用|独立生产包两次观察，冷开与重复进入的播放按钮可操作时间分别约 2.25、1.16 秒，实际点击后时钟开始前进约 2.12、0.24 秒。这两次观测用于记录本次环境。[启动记录](evidence/production/map-startup.json)|

修改清单和源码备份见 [changes.csv](changes.csv) 与 [original](original)。回滚前先校验目标文件。[回滚与复现](reproduce.md)
