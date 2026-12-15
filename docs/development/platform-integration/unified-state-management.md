# 共享状态与生命周期

## 一张业务地图

web/src/app/App.tsx 的 ProductionApp 把 Workspace 放在页面路由出口之外。首次访问地图或新版运输规划才挂载。后续在 /workspace 和 /routing 间切换时改变布局与控件，不重建 TrafficMap。地图容器通过 ResizeObserver 处理侧栏和底部表格尺寸变化。旧任务编辑器按原逻辑临时使用自己的二维预览，退出即卸载，不创建第二个常驻 Three.js。

| 状态 | 所有者 | 跨页语义 |
|---|---|---|
| 中心、缩放、倾角、方位 | TrafficMap 内的 MapLibre 实例 | 初次显示规划表单只读取示例，不移动镜头。用户指定重放、计算、定位路线、车辆或冲突后才按需取景 |
| 城市维度、建筑筛选、山水及图层开关 | useCitySandbox、TrafficMap 的 nature 与原场景设置 | 规划仍属于可见地图页。其他业务页停止三维内容挂载，保留用户选择 |
| 选区、车辆类别、能源、运营、活动数据 | stores/app.ts 的 useApp | 沿用原数据集与筛选。取点时不触发区域选择。调度仅查合成车，不产生 GPS 身份副本 |
| 时间轴和播放 | timeline/clock.ts 的 clock | 运输页隐藏原时间轴，车流时钟持续前进。非地图页停动画，浏览器切后台暂停。研究路线有单独的秒数游标，不把车流时间冒充货车发车时刻 |
| 合成车辆 | platform/engine.ts 的 useJourney.vehicle 和 locate | 用户从调度发起定位时才移镜。stateAt 随回放更新橙色标记，最多每 100 ms 更新一次。无可见位置则隐藏。活动配置标识变化时清除选择 |
| 选点、确认、防止旧请求回写 | PlanDesk 的请求草稿和 AbortController | 切换车型、质量或模式重新查询候选，撤销两端确认。自由选点一律从未选择开始。离页取消取点，卸载中止请求 |
| 当前路线、备选、历史、逐边选择与禁行面 | useJourney 的 live、archive、past、plan、rank、edge、show 等 | 两页共享同一份证据。请求改动清空旧结果，对照只接纳同一请求的归档响应，回放离页暂停，不保存真实位置到浏览器存储 |
| 业务绘制 | PlatformMap.tsx、drawing.ts | wf-network 仅近景读库。wf-zones、base、current、hits、picked、stops、moving、vehicle 使用独立 GeoJSON 源。更新数据不修改道路几何。研究叠加与原 WorkspaceRoute 分属不同模型 |

## 复测

[三维切页记录](evidence/city.json)中 running、routeMap、back 共用首个地图对象，中心依次均为 114.4116°E、30.5531°N，缩放 14.68，俯仰 58°。车流时钟依次为 32411.33、32420.59、32427.42 秒。地图初始化后的切页检查发现过预填 OD 抢占镜头的问题，已将自动取景改为显式操作并增加坐标及缩放断言。

[交互记录](evidence/flow.json)核对从调度定位车辆、选择方向、地图点击路段、询问本地摘要以及返回工作台时的地图标识。刷新后研究表单与当前路线重置。合成车流与 v2 研究路网共用地理坐标，内部道路编号不跨版本联接。
