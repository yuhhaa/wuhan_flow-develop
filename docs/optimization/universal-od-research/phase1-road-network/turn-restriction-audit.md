# 方向、转向及车型约束

在省级 PBF 上先读取关系，再筛选有成员 way 接触研究市界的部分，共 102 条。把未支持关系的成员 way 降级，可避免裁切后失去完整 relation 再误判可通行。[逐关系记录含原始标签和成员](turn-relations.csv)

| 关系/属性 | 本版行为 | 实测或边界 |
|---|---|---|
| via-node + no_* | 搜索状态使用上一有向段；在指定 from-way、via-node 到 to-way 的转移上禁止 | 支持 28 条 no_left_turn、47 条 no_right_turn、1 条 no_straight_on、5 条可明确识别的 no_u_turn |
| via-node + only_* | 在指定节点保留匹配 to-way 的合法转移；多个适用限制依次相交 | 支持 1 条 only_left_turn、2 条 only_right_turn、1 条 only_straight_on。以上共 85 条 |
| 成员缺失或同 way 折返 | 关系进入台账，并隔离受影响的已收录 way | 17 条待核，其中 10 条缺少必要成员，7 条为 from/to 同 way 的歧义。共 19 条市内 way 以 unsupported_turn_relation 标记；本版保守排除立即折返 |
| via-way 或连续 via-way | 尚无前缀状态机；涉及 way 隔离 | 当前抽取的 102 条内没有 via-way。不能据此声称武汉现实道路无此限制 |
| conditional、except、restriction:hgv 等专用关系 | 不用基本规则替代特殊条件。原标签和所有成员写入关系台账，参与 way 隔离 | 当前市内关联关系中未见该类记录。日期、周历、例外车辆及条件转向的解释留待有样本和合同后实现 |
| 单行、环岛 | yes/1/true 按节点顺序，-1/reverse 反向，no/0/false 双向；缺标高速 motorway 与 roundabout 取默认单向。普通 circular 不据此推定单向 | 返回每个候选的方向、航向、原段 ID 和分数；含 oneway 专用/条件标签不进入严格集合 |
| 车重、车高、车宽、轴荷、运输许可 | 尺寸或质量限制、conditional access，以及缺少车型匹配依据的 hgv 限制均暂缓严格接入 | 支持标记、原值查阅和保守排除；暂无按指定实车吨位、轴荷或授权令牌自动放行的功能 |
| 桥、隧、高架、辅路 | 使用 OSM 节点拓扑；层级、bridge、tunnel、level 作为来源属性给用户确认 | 空 layer 表示缺少明确层标签；同经纬度不生成转向。不同标高之间只有原始节点相连才有可能转移 |

85 条受支持关系代表**编码能解释输入记录**。现场标志缺失、已变更、车道级转向和未采集的禁转仍需外部资料。静态拓扑诊断只回答指定来源下是否存在有向连接；没有执行 event-label-v3 或产生新的 S1/S2 合规结论。
