# WUHAN FLOW 竞赛实验

## 第二轮交付

[真实 GPS 闭环、样本矩阵与性能复测](round2/README.md)。上一轮存档 browser.json 记录的 5243 是当时的独立验收服务。当前功能验收与冷暖、长时性能检查统一使用 5256。下方旧命令用于复核对应历史实验。

## 运行

需要本机 GPS 研究功能时，先设置 `$env:WF_GPS_RESEARCH='1'`。静态演示直接从构建目录读取合成实验，无需 Python。

在工程根目录进入 `web`，运行 `npm run dev -- --port 5256 --strictPort`。浏览器打开 [数据配置](http://127.0.0.1:5256/datasets) 或 [货运路径规划](http://127.0.0.1:5256/routing)。四项原导航仍在。

在数据配置点击 **打开 GPS 处理**。可回放青色原始点序列和金色恢复点序列，按候选种类与时窗查阅固定合成实验。点击 **重新运行合成实验** 会启动本机原型；任务完成后，**查询本机合成索引** 可直接重查 B4 索引。所有计时均来自实际运行。静态服务器能展示附带的合成实验和运行路由 Worker，本机导入与实时查询需要本机适配器。

**选择本机 GPS 文件** 打开操作系统对话框；文件只由本机 Python 读取。也可在启动服务前由操作员设置 `WF_GPS_INPUT` 与 `WF_GPS_CRS=WGS84`，然后点击 **导入本机授权 GPS**。研究输入在页面上仅展示质量计数。自定义文件使用匿名车辆、UTC epoch 与明确的速度有效标志。以下为可设置的参数。

| 配置 | 含义 |
| --- | --- |
| WF_GPS_PYTHON | 含 pandas、numpy 的 Python 3.12 可执行文件，本机可使用 Codex 附带环境 |
| WF_GPS_PROTOTYPE | 研究原型 research_patent_gps_joint_encoding 的本机目录，保留原有同级依赖和上游清洗模块 |
| WF_GPS_MAPPING | UTF-8 JSON，键为源列名，值为规范列名，如 `{"匿名编号":"vehicle","采集秒":"t_us"}` |
| WF_GPS_TIME_UNIT | s、ms 或 us，默认 us。均为 UTC epoch |
| WF_GPS_SPEED_UNIT | km/h 或 m/s，默认 km/h |
| 规范列 | vehicle、t_us、lon、lat、segment、usable、speed；usable 接受 true/false/1/0 |

仅环回地址可启动任务和查询。请求不接收任意路径；原型执行文件、授权源、解码包和原始 DTO 均不属于网页发布内容。一次任务使用一个独立私有目录，取消或失败的任务不获得可查询的完成清单。

路径规划选择合成起终点、车型、能源、时刻与算法，点击 **计算三种情景**。打开 **政策、调度与排放假设** 可以调整限行窗口、车型范围、发车弹性、耗能与 CO₂ 因子。使用 **查看 S0/S1/S2**、**播放路线** 或 **在工作台叠加此路线** 检查几何；工作台上可单独定位和清除合成路线。导出的 JSON 含本次输入、路网与政策版本、逐边标识、各节点时刻、用量、求解计时及未采用候选的限制原因。

## 本机复现命令

以下 PowerShell 命令自工程根目录执行。源数据、原型依赖及部分浏览器检查需要本机授权环境。

```powershell
$gpsPython = "$env:USERPROFILE/.cache/codex-runtimes/codex-primary-runtime/dependencies/python/python.exe"
& $gpsPython -B tools/competition/gps.py --publish-synthetic
& $gpsPython -B tools/competition/gps.py --registered
& $gpsPython -B tools/competition/test_gps.py -v
```

第一条实验命令只允许发布内置合成数据。第二条命令核验原型清单指纹后在私有目录复测，源文件不会进入网页。用户授权文件也可执行 `gps.py --input <文件> --mapping <映射JSON> --crs WGS84 --time-unit ms --speed-unit km/h`。按命令实际返回的目录使用 `--run <运行目录> --restore B4` 独立解码，或 `--run <运行目录> --kind low --start <UTC微秒> --end <UTC微秒>` 重新查询。可附 `--contract <规则JSON>`，合同变化会拒绝复用原索引。

```powershell
cd web
$env:WF_RECORD_EXPERIMENT='1'
node scripts/od-checks.mjs --competition
$env:CHECK_URL='http://127.0.0.1:5256'
node scripts/competition-acceptance.mjs
node scripts/competition-soak.mjs
node scripts/competition-baseline.mjs --after
cd ..
python -B tools/od_candidates/privacy_scan.py 'D:/school/车流/论文/return_small.zip' web/dist --out docs/competition-upgrade/privacy-scan.json
& $gpsPython -B tools/competition/report.py
```

浏览器验收默认只处理合成样例。要一起复查授权文件导入分支，用 `tools/competition/gps.py` 的 `fixture(pd,np)` 生成合成 CSV.GZ，登记为本机服务输入，将验收进程的 `WF_VERIFY_CONFIGURED` 设为 `1`。验收脚本不会通过原生对话框选择个人文件。长时回放固定访问 5256。升级前单次记录保存在 baseline-browser.json，当前运行同名基线脚本只能测当前版本。

## 实验记录

- [00 工程与数据审计](00_工程与数据审计.md)
- [01 GPS 压缩、恢复与候选查询](01_GPS压缩恢复与候选查询对照.md)
- [02 候选 OD 与路径来源边界](02_候选OD与路径来源边界.md)
- [03 政策路网与路由验收](03_政策路网与路由算法验收.md)
- [04 三情景能耗实验](04_S0_S1_S2能耗减排可复现实验.md)
- [05 性能、安全与截图](05_性能安全与最终页面截图.md)
- [06 待补资料与风险](06_待补资料与风险清单.md)
