# WUHAN FLOW 第二轮全屏点云开屏

[新版工作台](http://127.0.0.1:5321/workspace) · [新版实录](evidence/startup.mp4) · [旧版实录](../evidence/startup.mp4) · [性能与验收](performance.md) · [逐轮原始结果](evidence/edge-results.json)

新会话首次进入时，粒子沿四束有纵深的弧形流线进入画面。轮廓、轮组、驾驶室和货厢分时聚拢，车灯在行驶段点亮。车轮转动后，整车的同一批粒子回收成三层标识与品牌字样。被动观看的时间轴为 3.75 秒，末尾淡出约 0.15 秒。

| 流场 | 聚拢途中 | 成车 |
|---|---|---|
| ![初始流场](evidence/flow.jpg) | ![驾驶室与轮组聚拢](evidence/assembling.jpg) | ![半挂车点云](evidence/truck.jpg) |

[轮廓初现](evidence/contour.jpg) · [行驶与车灯](evidence/drive.jpg) · [粒子回流](evidence/return.jpg) · [品牌落版](evidence/brand.jpg) · [390px 竖屏](evidence/width-390.png) · [768px 竖屏](evidence/width-768.png) · [旧版录像截帧](evidence/old-film.jpg)

本次可读取的视觉对照为工程内的[旧版桌面截图](../evidence/truck.jpg)、[旧版手机截图](../evidence/width-390.png)及 startup.mp4。TouchDesigner 风格依据本轮文字要求实现。

## 模型与渲染

工程中未找到带来源记录、适合本开屏采样的货车 GLB。本轮用原创米制简化半挂车作采样源。侧围、导流罩、倾斜前挡、侧窗、后视镜、格栅、踏步、灯带、底盘和五个可见轮组分别建模。面板三角形按面积加权、用重心坐标采样，轮胎和轮毂按圆环面积采样。窄边和灯具提高采样密度，帮助小屏辨认。实际车辆画面只绘制粒子。

点云目标与运动状态使用固定容量 TypedArray。各粒子保留三维位置、速度、成形延迟、生命期系数、尺寸、透明度和流场相位。临界阻尼弹簧平滑跟随流场、车辆及品牌目标。地区和路线业务数据没有参与绘图。品牌环节采样本工程的 favicon 与已有 WUHAN FLOW 字标文字。所有素材在本机生成或从工程读取。

低配与手机的上限为 4,200 点，中等宽度 7,400 点，桌面 12,500 点。初始化期间先绘制 1,000 点，工作台就绪或到达货厢填充阶段后分批扩充。DPR 上限为 1.5，低配为 1。竖屏采用较大的车头朝向角和俯角，按视窗宽高重新计算取景。页面隐藏时暂停时间累积；减少动态效果使用静态品牌。

## 遮罩与业务

普通入口的内联引导在外部动效脚本下载前同步打开原生模态 dialog。它位于浏览器顶层，占满 100vw × 100dvh。底层工作台持续初始化。遮罩期间保持键盘焦点、屏蔽底层输入，回放就绪只记录状态。完整观看时，在影片结束且真实控件可用后才开始淡出。

右上角「跳过」、Enter、Space 或 Escape 可以结束动效。过早跳过会显示静态等待画面，回放就绪后立即进入。读取失败时交还原有重试入口，长时间收不到就绪信号时 9 秒后解除遮罩。站内导航与同标签刷新遵循会话策略。复看可以使用新的独立标签会话，或在新版预览控制台执行以下两行。

```js
sessionStorage.removeItem('wf.freight-intro.v2')
location.reload()
```

## 复现与回滚

在 `web` 目录执行以下命令。默认普通构建使用新版开屏。历史 D3、D4、D5 预览沿用原有构建目录。

```powershell
npm run build -- --outDir ../tmp/startup-v2
npm run preview -- --outDir ../tmp/startup-v2 --host 127.0.0.1 --port 5321 --strictPort
```

Edge 验收复用上一轮的测试脚本，使用 `--v2` 选择旧版 `tmp/startup-after` 和新版 `tmp/startup-v2`。它会新建临时浏览器上下文和本机端口，重新生成本目录下的 evidence。

```powershell
node scripts/startup-edge.mjs --v2
```

直接打开 [5319 旧版预览](http://127.0.0.1:5319/workspace) 可回看上一轮。源码回滚时，将 `web/vite.config.ts` 中的开屏引导恢复为[上一轮副本](original/vite.config.ts.before)中的 `freightIntro()` 并重新构建。保留其余配置中的后续编辑。旧版动效脚本、构建和录像均已保留。[变更与 SHA-256](changes.csv)
