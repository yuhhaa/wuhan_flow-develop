# 独立回放窗口先激活、完整统计索引后台加载

本记录补充 `citywide-traffic-basemap-performance-fix.md`。所有数据仍为登记的合成演示活动，不是武汉真实观测。未修改真实数据发布边界或导入白名单。

## 本次解决的问题

此前虽然按小时加载车辆阶段，窗口中的道路几何仍依赖完整日索引。默认 `paired:false` 只减少基准索引，却仍要先读取、解析政策日索引才可回放。该实现不符合“首窗可独立启动”的要求。

新资源在不可变的 `independent-windows-v1` 路径下，为每个窗口带入所需共享几何/速度配置及片段。路径、车辆标识、阶段和相对秒保持原值，不重新求路，不改变需求。窗口内 `daily.demands/trips` 刻意为空，`activity.scope` 标识窗口范围，因此不得作为全天业务统计。

## 加载与真实性约束

1. 默认启动及延期配对模式下的日期切换，只等待清单和当前独立窗口，建立同一个受信配置对象。首窗可以开始连续回放。
2. 初始 `activityIndexReady=false`、`config.segments=[]`。Provider 返回 `partial`、`index_loading`；车辆、行程、片段、通过量和速度全部为 `null/loading`。不能根据首窗推断全天无覆盖、零记录或车辆总数。右侧结构图及时间轴通过趋势在此阶段不展示假零值。
3. 让出约200毫秒绘制机会后后台读取完整政策索引。该延迟不是性能成绩，也不保证外部底图在此时已就绪。
4. 完整索引通过登记资源SHA、版本、输入和时间原点验证后，在原配置上赋值完整 `segments`、设置 `activityIndexReady=true`。保留发布认证 WeakSet 中的对象身份，不复制配置。
5. App按配置对象身份订阅 `useDemoIndex`，强制重查世界和所选区域统计，更新真正的完整活动范围，不重新激活数据、不改播放时刻或相机版本。世界查询缓存含索引状态，不能继续复用初始partial快照。
6. 旧日期索引任务可填充自身缓存，但不能发布到新配置上下文。显式请求基准/政策配对时，仍等待真实完整索引，不能使用窗口元数据计算配对结果。
7. 完整统计索引失败时，当前窗口继续可用，指标保留缺失和失败原因，右侧可以重试。没有假造服务器成功响应。

App同时去掉了重复读取 `citywide-roads.geojson` 的启动请求。默认回放使用已登记的路径；专题道路使用单独的离线结构资产。自定义生成任务仍由有限Worker自行读取其所需真实路网，日期切换与情景执行不依赖主线程先下载全部路网。

## 修改模块

- `web/src/simulation/prebuiltReplay.ts`：独立窗口解码、完整索引后台任务、身份隔离的索引状态和重试。
- `web/src/datasets/configuration.ts`：统计未就绪契约及可选能源范围，不把首窗当全天。
- `web/src/contracts/index.ts`：明确索引加载/失败状态。
- `web/src/stores/app.ts`：允许已认证独立首窗激活，缓存区分pending与完整索引。
- `web/src/app/App.tsx`：索引事件重查完整统计，不改时钟和相机；删除重复大路网请求。
- `web/src/demo/DemoTripStatsAdapter.ts`：不把pending指标重新算成零。
- `web/src/analytics/Analysis.tsx`、`web/src/timeline/Timeline.tsx`：未就绪状态及失败重试，不绘制假零值业务分布。
- `web/src/simulation/store.ts`：Worker自加载路网时，仍可执行现有情景。
- `web/tests/prebuilt-replay.test.ts`：首窗独立、索引失败重试、旧日期迟到结果、完整统计恢复且不重置时钟等测试。
- 独立窗口格式、转换脚本和冻结资源由全局活动模块记录在 `citywide-simulation-assets.md`。

## 实际验证

命令在 `web` 目录执行：

```text
npm run typecheck
npm run lint
npx vitest run tests/prebuilt-replay.test.ts tests/prebuilt-codec.test.ts tests/replay-date.test.ts
npm test
node scripts/independent-window-check.mjs
```

类型检查、lint通过；上述三组共21项通过；当次全量29文件155项通过。最终构建及整站性能成绩另见主报告，不能以本记录代替。

浏览器：Edge 155、headless、D3D11、1440×900；本机 `http://127.0.0.1:5196`，384辆、seed20261018、2026-10-18，阻断HMR以固定当次代码。使用真实路由拦截，保持政策完整日索引请求不返回；没有把索引请求直接改写成假成功。

已执行：

- 日索引尚未返回，首窗已实际激活、时间轴可用；业务指标为null/loading，完整活动片段尚未发布。
- 保持日索引请求阻断，拖到08:01并主动10×播放，连续取得08:01:00.167、08:01:30.002、08:02:00.004三个时刻截图，每帧实际绘制60个头部。两端共有59个稳定代表，22个实际位移超过0.1像素，最大约57.0像素；停车对象允许保持不动。
- 初始独立窗口仅有3385个阶段片段且完整活动未发布。解除阻断后完整统计索引发布159738个片段、384辆；Map和可信配置对象相同，播放游标、暂停状态与相机版本不变。
- 实际切2026-10-19、2026-10-24、2026-10-18；各日窗口、完整索引、manifest及Asia/Shanghai午夜原点一致。
- 当次没有页面异常，也没有请求基准活动资源。失败重试及旧任务迟到覆盖由独立单元测试覆盖，未假称浏览器中执行了这些失败注入。

证据：

- [完整浏览器记录及逐ID位移](screenshots/citywide-traffic/independent-window-384/browser-report.json)
- [索引阻断期间连续时刻1](screenshots/citywide-traffic/independent-window-384/index-blocked-play-0.png)
- [连续时刻2](screenshots/citywide-traffic/independent-window-384/index-blocked-play-1.png)
- [连续时刻3](screenshots/citywide-traffic/independent-window-384/index-blocked-play-2.png)
- [完整索引恢复后的统计](screenshots/citywide-traffic/independent-window-384/full-index-ready.png)

## 限制

这组阻断实验用于证明架构与数据契约，不用于冷启动耗时/FPS比较。完整日索引仍较大，后台下载、JSON解析、解码和完整统计会消耗CPU与内存；本次没有把它们报告为零成本。2000辆资源已独立转换，但本记录不声称其浏览器性能或长期稳定性已通过，具体以根任务实际复测为准。

## 最新代码普通十分钟回放与切页

```text
node scripts/citywide-stability-check.mjs --retained-workspace --label=independent-latest
node scripts/summarize-citywide-stability.mjs ../docs/screenshots/citywide-traffic/stability-independent-latest/stability-report.json
```

仍使用384辆、Edge155、1440×900，按单一应用时钟300×/900×推进，抵达日末后明确重演。期间九次进入对比分析再返回地图；没有调用显式GC，也没有清空浏览器存储。末尾在隐藏地图时改1366×768再返回。

实测600.005秒、41次采样、0页面错误、0窗口失败。所有采样都是同一Map、1个canvas、7个source、27个layer；启动过渡时3个时钟监听，稳态4个，未持续增加。九次隐藏状态均暂停应用时钟RAF、保留地图backing尺寸；末尾返回后容器与backing均1366宽且仍为同一Map。

资源缓存一直在10条/64MiB、2份完整解码索引、3份解码窗口的上限内；末值3条原始资源约65.63MB、1份完整索引、3窗。普通原始JS heap初始54.68MB是在完整索引尚未就绪阶段，不能与日索引加载后直接作同状态比较；峰值715.21MB，过程自然回收，末值238.97MB。未控制同机其他测试的资源竞争，本记录不使用其FPS作为隔离性能成绩，也不将普通原始heap值冒充GC后保留内存。

证据为[十分钟完整记录](screenshots/citywide-traffic/stability-independent-latest/stability-report.json)、[开始画面](screenshots/citywide-traffic/stability-independent-latest/stability-start.png)、[结束画面](screenshots/citywide-traffic/stability-independent-latest/stability-final.png)、[隐藏改尺寸后返回](screenshots/citywide-traffic/stability-independent-latest/retained-map-after-hidden-resize.png)。这些是最新独立窗口架构的普通运行记录，与旧架构十分钟记录和180秒显式GC诊断分别保存。
