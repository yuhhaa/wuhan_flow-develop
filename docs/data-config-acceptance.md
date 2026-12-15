# 数据接入与配置验收

日期：2026-09-22。沿用 React / TypeScript / Vite / Zustand / MapLibre / deck.gl。没有新增大型框架或依赖，保留 package-lock.json。工作区不是 Git 仓库；未发现适用 AGENTS.md；已读取 README、现有 Provider/地图/时钟/状态、V0.2 发布约束。未直连数据库，未执行 SQL，未读取真实车辆样本，未接入模型或公网发布。

## 已实现的操作链路

`/datasets` 保留，导航改为「数据配置」。紧凑当前配置摘要、四步工作区、折叠配套配置和已保存列表替代原四个说明分页与三张大卡片。

1. 下载 A/B/模板，选择、拖入或移除文件，只创建草稿。
2. 标准 JSON 字段摘要及可编辑映射，必填映射缺失不能继续。时间相对秒、UTC+8、经纬顺序明确。
3. 先验证工程维护的 SHA-256 目录，再解析当前文件；格式/版本/体积/字段/起终时间/坐标/路径与时刻长度/单调性/重复/缺失属性检查。报告绑定草稿 revision，逐500条让出执行并检查取消；换文件或改映射拒收过期结果。
4. 本次统计、少量白名单记录和二维地图预览；错误仅包含对象路径和类别，不回显整行。未自动删除错误记录后冒充通过。
5. 保存或启用。阻断错误不可登记为可用配置；统一 activateConfiguration 暂停、取消旧查询、准备新 Provider 与查询结果后一次提交，失败保留原配置。重置范围/时间/类别在确认页说明；颜色、尾迹、比例保留。

文件只支持标准轨迹 JSON v1，最大32 MiB；不宣称支持 Excel、SHP、ZIP、原始 GPS 自动贴路或任意非标准文件。车辆定位点/道路分时流量入口列出所需契约与依赖，当前不可作为文件用途启用；数据服务显示暂未接入，无密码或 URL 表单。

## 可下载资产与数据变化

| 资产 | 时间 | 车辆 | 片段 | 通过事件 | 路径顶点 |
|---|---|---:|---:|---:|---:|
| sample-A.json | 2026-09-22 08:00–09:00 | 2,400 | 18,000 | 16,564 | 136,278 |
| sample-B.json | 2026-09-23 14:00–14:30 | 800 | 7,200 | 6,646 | 53,873 |

位于 `web/public/packages/`。B 使用不同合成车辆集合，仅新能源/未知能源、中型/重型；A 保留原合成构成。`sample-T.json` 是600段的可校验模板。`attributes-A/B.json` 为标准合成属性，B-partial 为600条匹配属性，B-conflict 为冲突测试。生成器 `web/scripts/generate-packages.mjs` 使用已取得的真实 OSM 道路和固定 seed，摘要由工程写入 `web/src/datasets/trusted-assets.json`。两端点/独立路段均不宣称完整行程或正式道路匹配。

样例实际记录形成统计，不使用文件自报总数。粒子比例只改变绘制，不改变统计。A/B 的时间轴、选项、相机有效片区、区域版本、查询快照、粒子与对比页均使用当前配置。

## 配套资源与保存行为

- 合成属性按 vehicle_token 关联；重复相同属性不膨胀车辆，冲突阻断。B 部分属性测试：600匹配、200未匹配，车型覆盖75%；未匹配段保留 unknown。真实车辆/企业身份关联仍留在受控后端。
- 区域 GeoJSON 支持名称/编码映射，需确认 WGS84 经纬顺序，校验基本几何、数值范围、闭环、编码/名称冲突。集合展开保留父编码；多面可分析，线/点仅定位。区域变更后重新计算段与面的几何相交，包含两端在外但穿过面的道路，不沿用旧 zone_ids。
- 区域/属性变更只进入草稿，重验后显式启用。新区域与统计按配置版本一起切换；显示覆盖外或部分覆盖，不补齐车辆。
- 地图资源默认折叠、只读，未新增收费服务或任意远程 URL 输入器。
- 标准内置包保存元数据及引用，刷新可从列表恢复。自定义映射/属性/区域只保存在内存，标「本次会话」；刷新显示「需重新选择文件」。不在 localStorage / IndexedDB 保存轨迹或属性文件。
- 刷新先准备 A；此前 B 的深链接不会静默冒充已恢复，需通过数据配置页明确恢复。相同内容与配套版本去重；变更版本并存。移除有确认、当前配置不可移除，源文件不删除。

## 隐私与可信入口

轨迹/属性仅接受目录中登记的合成资产；不相信文件自带摘要、synthetic/approved 标签或用户自勾选。结构校验本身不产生信任。DTO 使用显式字段允许列表。研究区域只保留地图所需属性，按文本渲染，不请求文件中的 URL。

摘要目录是演示资产识别，不是生产授权或安全鉴权。public_demo 策略保留；真实发布没有受信后端则继续阻断。原始 CSV 诊断、受控源字段和身份映射契约仍在 `tools/`，客户构建不包含该入口。稳定真实身份、HMAC 密钥、生产数据库及模型均未接入。

## 实测结果

| 命令/检查 | 结果 |
|---|---|
| npm run typecheck | 通过 |
| npm run lint | 通过 |
| npm test | 28项通过（原14项＋新14项） |
| node --test ../tools/csv-diagnostic.test.mjs | 3项通过，仍只使用合成 CSV |
| npm run build | 通过；保留约2.76 MB主JS分块警告及第三方注释警告 |
| node scripts/check-dist.mjs | 通过；24个构建文件，受控工具标记未进入，MapLibre Worker存在 |
| node scripts/config-acceptance.mjs | 12组浏览器操作检查通过，pageerror与正常资源失败均0 |
| node scripts/region-config-acceptance.mjs | 4组通过：区域/属性启用、刷新恢复、删除安全、旧校验失效 |
| 生产 preview 冒烟 | 本机4174端口：工作台与配置页通过，Worker加载、2400辆、无pageerror；4173已占用，未结束占用进程 |

本机 Windows，Node24.16.0，Edge153.0.4234.48，Playwright Chromium channel=msedge / D3D11，1440×900、1366×768配置页，另测1920×1080工作台。CPU/GPU型号的CIM查询被系统拒绝，没有编造型号或帧率。未执行跨设备或10分钟压力认证。

单元测试另覆盖错误结构（缺字段、非法时间/坐标、时间长度/单调、重复）、unknown/null、DTO字段允许列表、发布标签不可绕过、取消、晚查询不得覆盖新配置、启用回滚、区域穿越、权重总量。真实授权/生产连接未测试，因为本轮未接入。

## 页面证据与修正

第一轮校验暴露生成器末点浮点舍入误差，修正为精确起终锚点后重新生成。首屏视野/活动时刻也经截图检查后修正，预览地图增加加载/失败状态。最终截图均为合成数据，无浏览器地址栏或真实身份。

- [配置首页1440](screenshots/refinement/configuration-1440.png)、[1366](screenshots/refinement/configuration-1366.png)
- [字段映射1440](screenshots/refinement/mapping-1440.png)、[1366](screenshots/refinement/mapping-1366.png)
- [校验报告1440](screenshots/refinement/validation-1440.png)、[1366](screenshots/refinement/validation-1366.png)
- [确认1440](screenshots/refinement/confirmation-1440.png)、[1366](screenshots/refinement/confirmation-1366.png)
- [切换B后的地图](screenshots/refinement/switched-B-1440.png)
- [配套配置1440](screenshots/refinement/related-assets-1440.png)、[1366](screenshots/refinement/related-assets-1366.png)
- [区域草稿预览](screenshots/refinement/region-draft-preview.png)、[启用后选区统计](screenshots/refinement/region-version-query.png)
- [浏览器检查记录](screenshots/refinement/browser-report.json)、[区域/保存记录](screenshots/refinement/region-config-report.json)、[生产冒烟](screenshots/refinement/production-report.json)

主要代码：`app/pages/Datasets.tsx`、`datasets/configuration.ts`、`datasets/saved.ts`、`datasets/PreviewPanel.tsx`、`datasets/RelatedAssetsPanel.tsx`、`stores/app.ts`，以及 App/Workspace/Compare/Filters/Timeline/Analysis 的动态数据源接线。数据库表目录、Adapter、证据等级仍保留在既有 docs 与受控契约，没有加入客户主表单。
