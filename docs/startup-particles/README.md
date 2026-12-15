# WUHAN FLOW 动态开屏

当前普通工程使用第二轮全屏货车点云开屏。[打开新版](http://127.0.0.1:5321/workspace) · [第二轮录屏、验收与回滚](v2/README.md)

## 第一轮归档

[打开工作台](http://127.0.0.1:5319/workspace) · [完整首播录屏](evidence/startup.mp4) · [Edge 原始测量](evidence/edge-results.json) · [测试与性能](performance.md) · [文件清单](changes.csv)

在新的 Edge 会话打开工作台，可以依次看到两江交汇形态的抽象路网、从路网汇聚的重型半挂车、沿运输通道行驶的车灯与拖尾，以及由粒子回收形成的三层标识和 WUHAN FLOW 字标。城市道路和车辆均为本地原创程序绘制。插画坐标仅用于开屏。

| 改前普通工作台 | 改后首播中的货车 | 改后进入工作台 |
|---|---|---|
| ![改前工作台](evidence/before-workspace.png) | ![改后卡车](evidence/truck.jpg) | ![改后工作台](evidence/after-workspace.png) |

[路网点亮](evidence/network.jpg) · [路线传播](evidence/route.jpg) · [品牌收束](evidence/brand.jpg) · [1280px](evidence/width-1280.png) · [768px](evidence/width-768.png) · [390px](evidence/width-390.png)

## 首次访问和返回

- 四幕时间轴为 2.65 秒，正常淡出约 0.15 秒。地图在同一页面并行初始化。回放按钮可用后先开放真实时间轴及其上方一部分地图。此时点击播放直接驱动原有回放，同时结束开屏。
- 点击右上角「跳过」或按 Enter、Space 可结束动效。如果应用还在准备，显示静态品牌，直到原有页面控件可用。启用系统减少动态效果时直接使用静态品牌。
- 普通首访按当前标签页的 sessionStorage 记录。站内导航、刷新以及同一会话返回均跳过动效脚本下载。浏览器禁止会话存储时，只能保证当前文档内播放一次。复看可打开新的独立会话，或在此预览的开发者工具运行下方两行。

```js
sessionStorage.removeItem('wf.freight-intro.v1')
location.reload()
```

- 浏览器隐藏时暂停动画。回放数据读取失败时立即露出工作台原有的错误与重试入口。就绪信号长时间未到时，9 秒后交还页面。此超时只退出开屏，原有数据请求可继续完成。

## 工程与复现

入口插入逻辑位于 `web/vite.config.ts`。普通生产和开发模式启用开屏。D5 命名构建及 D3 地形构建保留各自入口。工作台首访会提前请求现有工作台模块和行政区文件，由浏览器复用响应。直接进入其他业务页时不预取这两项。

动效实现在 `web/public/startup/freight-intro-v1.js`，使用 Canvas 2D 和本地字体。道路、货车几何、品牌目标点和独立粒子参数在开播前生成。手机和低性能设备采用 360 粒子，桌面上限 940 粒子，DPR 上限为 1.5，低配为 1。工作台就绪前，每帧最多绘制 480 个粒子，绘制间隔至少 32 毫秒。持续掉帧时可进一步降密度。减少动态效果模式无需创建 Canvas。

从 `web` 目录重新构建和启动普通预览。已运行的 5319 预览可以直接打开。

```powershell
npm run build -- --outDir ../tmp/startup-after
npm run preview -- --outDir ../tmp/startup-after --host 127.0.0.1 --port 5319 --strictPort
```

本轮保留了修改前的普通生产构建 `tmp/startup-before`。以下命令通过临时本机端口加载两份构建，运行同机对照、截图及屏幕录制，写入本目录的 evidence。测量使用 2,000 辆本地合成车、离线底图和实际回放控件。

```powershell
node scripts/startup-edge.mjs
```

## 回滚

要立即查看旧行为，可从 `web` 启动改前构建。5319 继续保留作为新版对照。

```powershell
npm run preview -- --outDir ../tmp/startup-before --host 127.0.0.1 --port 5320 --strictPort
```

源码级回滚只需在 `web/vite.config.ts` 的 plugins 列表移除 `freightIntro()` 并重新构建。若该配置文件没有后续修改，也可用 [改前副本](original/vite.config.ts.before) 恢复整个文件。无需修改地图、回放或数据资产。5316、5317、5318 的原有实例与本轮预览使用不同产物目录。
