# 地图、导航与分析范围弹层纠错验收

日期：2026-09-22。当前工作区 `D:/school/前端2`。本记录覆盖此前隐藏环境入口的旧要求。

## 工程与复现

- 检查 README、实际目录、package.json/锁文件、原页面和地图代码；未发现适用 AGENTS.md。当前目录没有 Git 仓库，无法提供 Git diff；没有回滚、提交或推送。保留现有研究资料和数据配置实现。
- 本次显式启动 `web/` 的 Vite：`npm run dev -- --port 5180 --strictPort`，验收只访问这个端口，没有使用旧 5173/4173 服务。浏览器加载的为当前 Vite TypeScript 源码；隔离测试上下文 Service Worker 注册数为 0，未要求清空用户浏览器数据。
- 用户两张最新截图的问题由真实浏览器再次复现，留存 [修复前总览](screenshots/map-nav-dropdown/before-overview.png)、[修复前弹层](screenshots/map-nav-dropdown/before-dropdown.png) 与 [原始矩形/相机记录](screenshots/map-nav-dropdown/before.json)。

## 1. 环境与情景

根因：`App.tsx` 导航数组已无此入口，组件 import 被去掉，`/scenarios` 被显式重定向到工作台。不是响应式 CSS 挤掉入口，也不是原页面被删除。

修复：恢复原 `Scenarios` 引用、第四个导航及路由，移除已过时的“暂未开放”重定向提示逻辑。原 `Scenarios.tsx` 表单、布局、两个 Tab、禁用计算按钮、接口说明和未计算结果均未重写。无模型时仍不产生结果。

浏览器实际验证：点击进入、直接输入 `/scenarios`、刷新均保持原页面；分别点击“环境分析”“交通情景”，核算/情景参数和结果占位切换正常；返回地图后只有一个地图画布。1440×900 与 1366×768 四项导航可见。

- [环境分析 1440](screenshots/map-nav-dropdown/environment-1440.png)
- [交通情景 1440](screenshots/map-nav-dropdown/scenarios-1440.png)
- [环境分析 1366](screenshots/map-nav-dropdown/environment-1366.png)
- [交通情景 1366](screenshots/map-nav-dropdown/scenarios-1366.png)

## 2. 地图资产与相机分别修复

### 真实根因

原样式只有 background 与本地 water/green/roads/buildings/regions GeoJSON，没有覆盖周边街区的底图服务；本地道路取得框为 `[114.282,30.574,114.312,30.598]`，完整 way 部分延伸出框。研究区域远大于素材范围。检查未发现本地路径、source-layer、CORS 或 setStyle 导致几何消失；原实现根本没有在线底图，也没有 setStyle 切换。

相机方面，canvas 铺满工作台底板，侧栏覆盖其上。原细览先 fitBounds 再 easeTo，留下 `{top:90,bottom:190,left:290,right:340}` transform padding；下一次总览又传入 `{top:130,bottom:225,left:290,right:340}`。安装版本 MapLibre 6.10.0 的 `camera_helper.ts` 会从可用宽高同时减去两组 padding。1440px 画布的剩余横向空间因此只剩 180px，这是缩成小线团的直接原因。不是 maxZoom 15.5 把本来较大的适配结果限制住；实际计算已掉到 12.04。修复前总览 bbox 仅是本地请求框，未包含全部有效道路延伸。

旧 localStorage 相机有潜在覆盖来源，但本次复现的决定性问题是保留的 transform padding；没有证据把问题归因于缓存。播放时没有逐帧 fitBounds。

### 实际修改

- 接入 OpenFreeMap 公开矢量 TileJSON，使用 OpenMapTiles 的真实水系、土地、建筑轮廓、交通道路层填充当前视野。来源/许可和取得过程见 [地图数据来源](map-data-sources.md)。不请求全武汉路网、不缓存栅格离线包、不需要收费 Key。
- 本地 548 个建筑轮廓继续作为拉伸专题层；合成车流仍只来自既有包和实际本地道路。在线底图不扩大数据覆盖，不生成车辆。
- 初次尝试 CARTO 旧公开端点虽然返回 HTTP 200，截图实际为 API KEY REQUIRED 占位瓦片，已弃用。最终代码不请求 CARTO。此次完成了实际截图发现问题、替换资源、再次检查的闭环。
- `focusCamera` 成为定位入口：停止旧动画、resize、清除 transform padding、测量实际侧栏/时间轴遮挡、计算一次相机并只发起一次过渡。总览 bbox 使用完整当前车流范围，排除大水面和无关研究边界；细览仍是有意的街区放大。
- 初次启用配置默认总览；初次聚焦由当前配置控制，不恢复旧的无版本远景相机覆盖它。没有清空筛选、样式或配置数据。二维/三维仍单独改变 pitch。
- ResizeObserver 只 resize，不重新 fitBounds；播放、统计、参考边界和演示布局切换不抢走视角。分级地名保留，本次底图不加载 symbol 标签，避免重复地名。
- 底图完成空闲渲染后标“在线地理底图”；失败/超时明确显示“简化降级”，移除失败在线源，保留本地交互层，不无限重试。署名常驻。诊断相机、bbox、容器、source/layer 只在开发环境记录，不增加客户诊断面板。

### 实测相机

padding 顺序均为 top/bottom/left/right，单位 CSS px。

| 情况 | 容器 | bbox | zoom | 持续 padding / 本次适配 padding |
|---|---|---|---:|---|
| 修复前细览→总览 | 1440×836 | 114.282,30.574,114.312,30.598 | 12.042600 | 90/190/290/340 再叠加 130/225/290/340 |
| 修复后默认总览 | 1440×836 | 114.272526,30.568633,114.3182385,30.608222 | 13.300757 | 0/0/0/0；适配一次 32/144/304/344 |
| 街区细览 | 1440×836 | 同上范围中心 | 15.900000 | 32/144/304/344 |
| 细览返回总览 | 1440×836 | 同上完整范围 | 13.300757 | 已清零；同一适配留白 |
| 旧 zoom=10 视角刷新 | 1440×836 | 同上完整范围 | 13.300757 | 旧视角未覆盖新定位 |
| 窄屏总览 | 1366×704 | 同上完整范围 | 12.978829 | 实测遮挡适配，不重复扣右栏 |

地图级限制为 zoom 10–19，范围适配 maxZoom 16.2。总览 pitch/bearing 为 0/0，细览为 52/−25。初次总览中心为 114.296776,30.585070。完整 source/layer、相机及矩形证据见 [after.json](screenshots/map-nav-dropdown/after.json)。

- [默认总览](screenshots/map-nav-dropdown/overview-1440.png)
- [街区细览及实际轮廓拉伸](screenshots/map-nav-dropdown/detail-1440.png)
- [切回总览](screenshots/map-nav-dropdown/overview-return-1440.png)
- [1366 总览](screenshots/map-nav-dropdown/overview-1366.png)
- [模拟在线底图失败](screenshots/map-nav-dropdown/basemap-failure.png)

## 3. 分析范围弹层

根因：旧弹层嵌在带 overflow 的侧栏滚动区内，搜索 label 底边 y=260，列表顶边也是 y=260，没有隔离间隙；输入焦点外描边向外延伸 5px，视觉上压住第一项。DOM 并非 absolute 搜索框叠在第一行上；单改 z-index 无法解决。

修复：使用 React 原生 Portal（没有新增 UI 库），固定定位并按锚点/可用视口限制高度，必要时上翻。内部搜索/列表/footer 三段 flex 布局；搜索和 footer 不收缩，只有列表滚动，搜索留出描边内边距与分隔线。名称与编码/覆盖状态分行，长名称允许换行，无 sticky 分组。局部 overscroll containment，滚动不穿透地图；Esc、方向键/Enter、外部点击、选择后焦点恢复均实测。空搜索结果有明确提示。

1440 实测：搜索 y=218–281，输入 y=232–266；列表 y=281–603，第一项 y=289–350；footer y=603–656。滚动 440px 后搜索、列表视口和 footer 矩形不变，只是列表内部选项移动。1366 实测亦不重叠。

125% 使用隔离 Edge 临时配置的原生页面 zoom（`log(1.25)/log(1.2)`），没有 CSS scale、没有用 deviceScaleFactor 冒充页面缩放。实际 outer window 1366×768，CSS viewport 1066×537，DPR=1.25；搜索 y≈224.2–287，列表 y=287–471.4，footer y≈471.4–524.2，弹层底部 525 < 537。亚像素浮点校验容差 0.02px。截图使用无 clip 的 CDP capture，避免 Playwright 对原生 zoom 的截图裁切。低高度工作台已取消强制 530px 最小高度，时间轴回到视口内。

- [展开](screenshots/map-nav-dropdown/dropdown-open-1440.png)、[滚动](screenshots/map-nav-dropdown/dropdown-scroll-1440.png)、[搜索](screenshots/map-nav-dropdown/dropdown-search-1440.png)、[空结果](screenshots/map-nav-dropdown/dropdown-empty.png)
- [1366 弹层](screenshots/map-nav-dropdown/dropdown-open-1366.png)
- [125% 展开](screenshots/map-nav-dropdown/dropdown-125percent.png)、[125% 滚动](screenshots/map-nav-dropdown/dropdown-125percent-scroll.png)、[125% 搜索](screenshots/map-nav-dropdown/dropdown-125percent-search.png)
- [原生缩放与矩形记录](screenshots/map-nav-dropdown/zoom125.json)

## 验证结果

Windows，本机 Edge 153.0.4234.48，无头 WebGL2 / ANGLE D3D11；Node 24.16.0。未取得可信 CPU/GPU 型号，不承诺特定帧率。

| 命令 | 结果 |
|---|---|
| `npm run typecheck` | 通过 |
| `npm run lint` | 通过 |
| `npm test` | 3 文件、29 测试通过，含新增重复定位 padding 回归 |
| `npm run build` | 成功；保留主包约 2.77MB 警告及第三方 zod 注释警告，未关闭检查 |
| `node scripts/check-dist.mjs` | 通过，Worker 已打包，受控诊断工具未进入客户构建；仅声明其实际扫描范围 |
| `node --test ../tools/csv-diagnostic.test.mjs` | 3 测试通过 |
| `node scripts/map-nav-dropdown-check.mjs` | 6 组浏览器检查通过，无页面异常；最终记录 90 个成功底图响应，截图另行检查实际地理内容 |
| `node scripts/dropdown-zoom-check.mjs` | 原生 125% 布局、搜索、滚动、Esc 通过 |
| `CHECK_URL=...5180 node scripts/config-acceptance.mjs` | 12 组回归通过，无页面/资源错误；更新过时的环境重定向断言为原页恢复验证 |
| `CHECK_URL=...5180 node scripts/region-config-acceptance.mjs` | 4 组属性、区域、配置持久化和旧校验响应回归通过 |

A/B 导入真实切换到 800 辆/不同覆盖时间与车型能源集合；播放移动、暂停像素冻结、拖动定位、60倍循环、能源/车型/模式交集筛选、代表比例不改统计、参考边界不改相机/统计、覆盖外不残留旧车流均由现有回归脚本实际执行。区域/属性版本激活继续工作。地图工作台仍只有概览/结构，没有恢复质量 Tab。旧脚本本次生成的回归截图与报告位于 `docs/screenshots/refinement/`，最新三项纠错截图独立存放于 `map-nav-dropdown/`。

## 修改文件与边界

- `web/src/app/App.tsx`：原环境导航/路由恢复。
- `web/src/map/TrafficMap.tsx`、`camera.ts`、`style.ts`：主底图、降级、统一定位及开发诊断；保留 deck 动画/原地理层。
- `web/src/stores/app.ts`：启用数据配置后首个定位意图改为总览。
- `web/src/filters/RegionSelector.tsx`、`web/src/styles/global.css`：Portal 与三段弹层、局部窄屏/低高度修正。
- `web/tests/camera.test.ts`、`web/scripts/*-check.mjs`、`reproduce-map-fix.mjs`、`config-acceptance.mjs`：回归与证据采集。复现脚本记录的是旧实现，最终状态不应用它覆盖 before 文件。
- README、`.env.example`、地图来源文档、历史验收注记及本记录。

依赖及锁文件未改，数据发布白名单未改，未读生产凭据、未直连数据库、未执行研究 SQL、未接入模型、未公网发布。只有合成数据用于测试和截图。在线底图仍依赖外网；没有离线全城区包或全城区高精度三维建筑。本轮三个问题已经完成实际浏览器视觉检查；没有把外部服务永久可用、生产模型可用或全城车流覆盖列为已完成。
