# 统一服务与部署

在 web 目录用 npm run platform 启动。默认监听 127.0.0.1:5256，验收并排运行时使用环境变量 WF_PLATFORM_PORT=5257，原站仍为 5256。打包通过 npm run platform:build 输出到 tmp/wf-platform-25，不清空原 dist。npm run platform:preview 启动相同中间件和构建产物。直接静态托管不具备研究引擎、三维瓦片和 AI 能力。

web/scripts/platform/index.mjs 以 Vite API 合并现有 vite.config.ts，保留原开屏、地图、演示回放和服务插件。整合标记只在此启动器声明。使用独立 Vite 缓存，旧版入口不自动挂载新 API。所有浏览器业务请求同源，原地图仍可按其原逻辑使用外部公共底图。验收的浏览器禁用公网解析以检验本地降级。

| 路径 | 合同 |
|---|---|
| GET /api/platform/status | 返回城市索引可用状态及引擎名。只代表配置，不代替 Python 计算实测 |
| POST /api/routing/v24/case | JSON 含 id 和 mode。返回原始点击、映射、时间、车辆与政策 |
| POST /api/routing/v24/pick | point 为 WGS84 经度、纬度，另传 mode、vehicle 和可空 massT。返回原始候选与 selectable |
| POST /api/routing/v24/roads | bounds 为西南东北四数逗号分隔，近景限视口。缩小到概览时不取全城逐段 JSON |
| POST /api/routing/v24/plan | 带 origin、destination、mode、vehicle、energy、date、depart、deadline、window、maxDetour、objective、massT、avoid、rules 的 2.4 合同。方向与段号按版本解释 |
| POST /api/routing/v24/comparison | 同一完整请求，返回 available 与已有封存记录 |
| POST /api/routing/v24/config | 原研究配置和政策参考面 |
| /api/ai/status、chat、reset | 保留原本地服务端密钥读取，浏览器本地结构化解释不向模型发送路线 |
| /api/local-observations、/api/competition/gps | 保持原授权与条件开关，不从公共静态目录读取个人 GPS |
| /trial-config.js、/geo/... | 建筑材质和占用元数据、各类瓦片与 GLB，不将 tmp 目录整体开放 |

研究 API 只支持白名单操作与 JSON，拒绝跨源浏览器提交，正文最多 500,000 字节，单进程串行、最多 12 个在途请求，超时 180 秒退出并在后续请求重新创建。WF_PYTHON 可指向本地 Python。子进程使用 -B -X utf8，不开放另一 HTTP 端口。证据与错误均禁止浏览器缓存。服务停止时关闭子进程。HTTP 403、413、422、429、503 分别处理来源、尺寸、参数、排队和引擎故障。未把环境文件、PBF、原始 SQLite 或真实 GPS 加到前端 public。

部署依赖 Node 22.12+、已安装的 web 包、Python 3.11 与 2.4 同版 NumPy、Shapely、pyproj、原研究 DLL 和 SQLite、只读封存证据、三维历史资源目录。缺少三维资源索引时保留二维；缺少研究引擎依赖时旧版任务和其他业务可独立进入。
