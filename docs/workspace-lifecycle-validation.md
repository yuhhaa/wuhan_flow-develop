# 工作台常驻与切页内存复核

日期：2026-10-19。此记录补充 `citywide-traffic-basemap-performance-fix.md` 的地图生命周期验收。

## 原因与修改

原先 `/workspace` 直接挂在路由元素下。离开页面时卸载整张地图，回来时重新建立 MapLibre、deck 叠加层和城市道路对象。原有清理已调用 `o.finalize()`、`m.remove()`，时钟监听数也没有持续增加，但受控 GC 对照显示：保留对象增长与切页重建路径相关；仅连续跨窗口播放没有同样的增长。本次没有据此猜测某个第三方库内部对象的具体泄漏位置。

- `web/src/app/App.tsx`：首次访问地图后保留同一个 Workspace；直接访问其他页面不会预先创建隐藏地图；兼容 `/workspace/`。
- `web/src/app/pages/Workspace.tsx`：非地图页隐藏工作台并停止回放时钟。恢复页面后启动同一个时钟 RAF，保持暂停；数据集自动导航和旧 URL 清理仅在地图页执行。
- `web/src/map/TrafficMap.tsx`：保留原相机和地图实例。ResizeObserver 忽略隐藏后的零尺寸、合并为一个 resize RAF、卸载时取消；关闭重复的内置 `trackResize`，加载和 resize 回调均确认尺寸有效。

未修改需求、车辆速度、政策规则、统计口径或实际路网范围。

## 同条件复核

Windows 本机 Edge 155.0.4283.62，headless / D3D11，`http://127.0.0.1:5196`，1440×900，384 辆，seed 20261018，模拟日 2026-10-18，`daily-v2.0.2-citywide-independent-demand`，只加载 policy 索引，全部能源、车型与运行模式，300×播放。每分钟进入对比页并返回。

下表是**显式 GC 后的保留堆诊断值，单位 MB（10⁶字节）**，不是普通使用内存或帧率成绩。

| 时刻 | 修改前切页 | 不切页对照 | 修改后切页 |
| --- | ---: | ---: | ---: |
| 起点 | 205.8 | 201.2 | 184.3 |
| 约61秒 | 198.5 | 198.6 | 196.6 |
| 约120秒 | 248.6 | 206.2 | 206.6 |
| 180秒 | 296.7 | 199.9 | 201.8 |

修改后 180 秒回收后堆比原切页路径少约 95.0 MB，与不切页对照接近。61秒至180秒的增长由约98.2 MB降为约5.2 MB。初始点存在加载和预取时序差异，因此不把初始点直接当稳态基线。

修改后13次采样均保持同一 Map 对象，1个 canvas、7个 source、27个 layer；初始化完成后4个时钟监听；无页面错误、窗口失败或缓存超限。离开地图后：`playing=false`、时钟 RAF 关闭、容器宽度为0，但地图 backing 保留1440宽。隐藏时将窗口改为1366×768，再返回后，容器与地图 backing 均为1366，Map对象不变。

## 路由与相机回归

实际浏览器操作验证：

1. 直接访问 `/scenarios`，环境页面正常显示，没有初始化隐藏地图，也没有被工作台导航抢回。
2. 直接访问 `/workspace/?dataset=demo_wuhan_daily_v1` 正常。
3. 依次进入数据配置、对比分析、环境与情景，Map对象保持不变，时钟停止，当前页面没有被重定向。
4. 隐藏时改为1366×768后回到地图，相机仍为中心 `[114.3, 30.6]`、zoom 14.5、pitch 35、bearing 25，地图 backing 正确恢复。

## 命令与结果

- `npm run typecheck`：通过。
- `npm run lint`：通过。
- `npm test`：29个文件、151个测试通过。
- `node scripts/citywide-stability-check.mjs --gc-diagnostic --retained-workspace`：180.004秒，13次采样完成，无错误。
- `node scripts/workspace-lifecycle-check.mjs`：路由、暂停、Map身份、相机及隐藏尺寸恢复全部通过。

本轮子任务未单独重跑构建，最终构建由总体验收执行。

## 证据与限制

- 修改前正常使用十分钟记录：`screenshots/citywide-traffic/stability/stability-report.json`。该记录在旧卸载重建架构下产生，原始堆峰值1.61 GB，**不是修复后的内存通过记录**。
- 修改前显式GC切页：`screenshots/citywide-traffic/stability-gc-diagnostic/stability-report.json`。
- 不切页对照：`screenshots/citywide-traffic/stability-gc-no-navigation/stability-report.json`。
- 修改后切页：`screenshots/citywide-traffic/stability-gc-retained-workspace/stability-report.json`。
- 路由与相机：`screenshots/citywide-traffic/workspace-lifecycle/browser-report.json`、`lifecycle.png`。
- 修改后隐藏尺寸截图：`screenshots/citywide-traffic/stability-gc-retained-workspace/retained-map-after-hidden-resize.png`。

最初一轮诊断脚本误读未公开的 `map.transform.width`，已经改为公开 canvas backing 尺寸，并重跑完整180秒；原脚本失败记录保留为 `script-probe-before.json`，不计入通过结果。

上述受控对照完成时仅验证384辆、180秒。随后独立窗口加载接线后，已补跑最新代码384辆普通十分钟：600.005秒、41采样、九次切页、0错误，始终同一Map/1canvas/7sources/27layers，资源缓存均在上限内，末尾隐藏改1366×768后返回也通过。普通原始heap峰值715.21MB、末值238.97MB，自然GC中多次回落；没有将启动前索引未就绪的初始堆当稳态比较基线。

新证据为 `screenshots/citywide-traffic/stability-independent-latest/stability-report.json`，详见[独立窗口与最新十分钟记录](independent-window-replay-validation.md)。2000辆长时内存仍未在本子任务执行；显式GC数据仍不能替代普通使用的内存峰值、GPU内存或隔离的实际呈现帧率验证。
