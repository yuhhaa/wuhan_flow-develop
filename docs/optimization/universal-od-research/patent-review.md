# 专利文本与技术路线对照

核对对象为用户指定版本的全文首页及权利要求书。2026-12-11 另查公开专利索引的 priorityDate、status、授权版本及公布日。Active、Granted 和 Expired - Fee Related 为索引标签；EP 的国家生效、续费、异议、权利转移与 US 恢复权利等应以目标地域登记簿为准。以下给出工程选型时要审查的特征组合，授权效力与实施自由需另行逐项认定。

| 指定文本 | 申请主体；发明人 | 最早优先权；公布或授权状态 |
|---|---|---|
| EP3779362B1 | BMW AG、Karlsruher Institut für Technologie（KIT）；Tim Zeitz | 2019-08-14；A1 于 2021-02-17 公布，B1 于 2024-04-03 授权公告，索引 Active。[B1](https://patents.google.com/patent/EP3779362B1/en) · [EPO](https://register.epo.org/application?number=EP19191674) |
| EP2746727A1 | TomTom International B.V.、TomTom Development Germany GmbH；Heiko Schilling、Ewgenij Gawrilow、Moritz Hilger、Andreas Profous、Jürgen Werber、Simone Tertoolen | 2009-07-09，美国临时申请 61/213746；欧洲分案 A1 于 2014-06-25 公布，B1 于 2016-09-07 授权公告，授权索引 Active。[A1](https://patents.google.com/patent/EP2746727A1/en) · [B1](https://patents.google.com/patent/EP2746727B1/en) · [EPO](https://register.epo.org/application?number=EP14160594) |
| CN116698074A | 高德软件有限公司、杭州市公安局交通警察支队、杭州朗山信息技术有限公司；董振宁、孔万锋、周小平、黄伟、曹灵芝、董敏剑、许斌、唐骥、熊文灿、邓世斌、苏岳龙 | 2023-07-27；A 于 2023-09-05 公布，B 于 2023-11-17 授权公告，B 索引 Active。[A](https://patents.google.com/patent/CN116698074A/zh) · [B](https://patents.google.com/patent/CN116698074B/zh) |
| CN114639247B | 文诚恒远（天津）供应链管理服务有限公司；严牧、李安增、宋孝东、张宪忠、刘冀川 | 2022-05-19；A 于 2022-06-17 公布，B 于 2022-08-12 授权公告，B 索引 Active。[B](https://patents.google.com/patent/CN114639247B/zh) |
| US20130245926A1 | A1 首页 (71) 申请人及 (72) 发明人为 Charles Heaps、Clifton Kraisser、Ralph Clementi、Thomas Mudd、Stephen Simon、Francis McClellan；(73) 受让人为 Roadnet Technologies, Inc. | 最早为 2003-04-15 临时申请 60/463,180；2004-04-15 是后续非临时案申请日。该继续申请于 2013-04-26 提交，A1 于 2013-09-19 公布，US8768605B2 于 2014-07-01 授权，B2 索引 Expired - Fee Related。[A1](https://patents.google.com/patent/US20130245926A1/en) · [B2](https://patents.google.com/patent/US8768605B2/en) |

## 权项与本项目的对应关系

**EP3779362B1。** 独立方法权 1 在有向道路图上给弧配置发车时刻→行时函数，采用 CCH 收缩；每条捷径具有行时下界、上界及随时间变化的展开集合，使用这些信息解包得到各子段时变行时并求整段行时。权 14、15 将前述方法落实到介质、系统。可借鉴“捷径结果必须能还原到可核的原始有向段”这一问题定义。若方案 C 同时采用该定制、界和时变展开组合，应先做 B1 权项表及地域复核。B 方案可以使用普通反向静态最短路给松弛下界，保留逐边搜索的独立技术路径。[权利要求](https://patents.google.com/patent/EP3779362B1/en#claims)

**EP2746727A1。** A1 方法权 1 把地图分区，针对同一分区对保留不同时刻可能不同的最小成本路径；接收 OD 与所选旅行时间，求相应路线并在地图显示；用户在看图时改时间，显示随之更新。权 14 为对应计算设备，13、15 为引用式载体和导航设备。武汉已有输入发车时间和显示结果的交互，尚未引入上述分区对多时刻路径库存。可复用显式标注结果适用时刻的交互思想；若将这种预处理与交互联动，应对授权 B1 重新逐项比对，仅看 A1 描述不足以确定授权保护范围。[A1 权利要求](https://patents.google.com/patent/EP2746727A1/en#claims)

**CN116698074A。** 权 1 将车辆属性、已获准的运输路线、道路数据一并输入，据允许路线和车辆属性从路网中剔除对应禁限标识，再基于允许路线与处理后路网规划。权 9 为镜像模块，10–12 为设备、存储介质、程序产品。现系统查询假设政策与车型豁免，没有法律意义上的运输许可路线。可借鉴凭证适用车型、路段、有效期的可追溯性；将来若引入许可路线并消除基础路网禁限标识，应先比对授权文本。建议保持基础图只读、把官方许可作为可审计的独立条件，同时保留法律复核。[A 权利要求](https://patents.google.com/patent/CN116698074A/zh#claims)

**CN114639247B。** 权 1 将车辆轨迹与该车型限行道路匹配，检验一定时间内同型其他车辆是否通行、是否收到罚款，依条件更新可通行性；还包含将实驶与标准行驶距离作差并在超过阈值时回改限行的步骤。权 7 为对应装置，8、9 落实到设备/介质。其重点是规则库维护。武汉当前真实 GPS 导入与政策配置相互隔离；可借鉴带来源、日期和复查责任的变更记录。缺少罚款信息不能反推可通行，不宜把轨迹、罚款和回改流程接入现有 GPS。[B 权利要求](https://patents.google.com/patent/CN114639247B/zh#claims)

**US20130245926A1。** A1 的权 1–6 已取消。权 7 以介质实现两个地理范围及各自规则、有交叠的区界与时间窗、选择并应用规则。权 20 对重叠道路段作相应的介质处理，权 34 为区域规则及存储、重叠时间处理与选择应用的方法。创建时间、优先编号和路段规则优先等出现在从属项，不能扩大到每项独立权利要求。武汉也会遇到空间与时窗交叠；可借鉴把冲突域显式输出供复核。对现有硬禁令应按定义逐条满足，不能无依据“选一条覆盖另一条”。将来若引入可覆盖优先级、时间矩阵修改和配送调度，应分别核对授权 B2、同族及目标地域。[A1 权利要求](https://patents.google.com/patent/US20130245926A1/en#claims)

建议在方案 C、真实通行许可、政策自动更新三个项目启动前分别建表，记录“权项必要特征、拟实现步骤、可验证差异、实施地、授权修订、登记日期”。可运行、速度快或论文发表都不能代替这张表。
