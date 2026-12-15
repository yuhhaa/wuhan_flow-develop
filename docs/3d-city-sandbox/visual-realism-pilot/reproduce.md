# 查看、复测与恢复

1. 打开本机 [汉阳视觉试点](http://127.0.0.1:5297/workspace)，进入三维并选择「汉阳桥头」。也可展开「自然地理与业务图层」，使用「定位汉阳四块试点」。
2. 在同一面板的「视觉方案对比」选择 A、B 或 C。选择方案只更换外观。定位按钮单独移动相机。比较建筑和车辆时可先暂停，固定 08:00:00。
3. 选择「A 当前版」即可恢复。当相机离开试点、退出三维或切换自然面板的图层开关，也会恢复 A。完整的原 M2 可通过 [历史候选入口](http://127.0.0.1:5296/workspace) 打开。

## 本机重建

在项目的 `web` 目录，以本机安装的 Node、Edge、PowerShell 和 Python（需 Pillow）运行。依赖和本地数据沿用项目现有版本。预览服务绑定 127.0.0.1。保留 `tmp/nature-p1-r1`、2A T、P1.1 构建及本地公共资源。

```powershell
node scripts/visual-pilot/build.mjs
node scripts/visual-pilot/serve.mjs
```

构建仅写入 `tmp/visual-realism-pilot-build`。退出预览可停止这个服务。全站与历史候选的启动脚本依旧使用原有入口。若需撤回源码接入，两个文件的原内容在 `tmp/visual-realism-before/web/src/map/`，请先按 `changes.csv` 比对当前哈希，避免覆盖后续个人编辑。

## 复测

```powershell
npm run typecheck
npm run lint
npm test
node scripts/visual-pilot/photograph.mjs --gallery
node scripts/visual-pilot/continuity.mjs
node scripts/visual-pilot/performance.mjs
python scripts/visual-pilot/verify.py
python scripts/visual-pilot/protection.py
python scripts/visual-pilot/manifest.py
```

性能跑具自行绑定临时本机端口，串行启动九个全新 Edge 进程。运行期间避免其他浏览器跑具和构建任务。冻结 M2 照片在修改前取得，摄影脚本在已有 `frozen.json` 时拒绝重写原始对照。常规复测会更新当前候选的输出，保留历史记录时请先备份本交付目录。

## 计量口径

- Edge Chromium，1440×900 CSS 像素，DPR 1，关闭服务工作线程，使用本机资产，屏蔽外部地图服务。首个时点从导航开始到可用的播放键和地图画布同时出现。三版共用默认二维入口，首次交互反映相同启动链的波动。另记 `readyMs`，截至满载统计就绪、进入指定三维机位且方案切换完成，含自动化显式等待。
- 顶视、45°、反向 45° 共用中心 [114.27754, 30.55687]。缩放分别为 16.67、17.2、17.2，方位 20°、20°、−160°。同一会话依次 A → B → C → A，游标暂停于 28,800 秒。全图 1440×900，拼图使用相同像素裁切，无调色。
- 性能固定正向 45°，每次从 08:00:00 开播约 6.5 秒，采集相邻 MapLibre render 事件的单调时间间隔。固定 2,000 车全天输入，各时刻实际活动及可见数量由回放决定。三轮依次为 ABC、BCA、CAB。每次都记录完整间隔数组，帧 P95 取最近秩。
- 采帧结束后以浏览器 CDP 枚举该次独立 Edge 的 Renderer 和 GPU PID，对同一类型求和 Windows PrivateMemorySize64 字节并除以 1,048,576。这是播放中的定点取样；显卡专用 VRAM、进程峰值及长时泄漏需要各自独立测量。
- 每轮 B/C 各与同轮 A 比较首交互时间增幅、Renderer/GPU 私有内存增量。帧间隔按绝对目标判定。三轮 P95 对应最大观测值，小样本不足以给出长期性能排序。截图中的单画布、Three.js 场景 UUID、可见要素与回放位置摘要保存在 `gallery.json`。
