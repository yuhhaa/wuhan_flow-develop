# 本地分析区域几何来源审计（2026-10-19）

本记录是 `region-geometry-traffic-flow-enhancement.md` 的几何证据补充。全部道路、政策图示均来自工程已取得的本地材料；没有追加下载、调用生产数据库或把图示登记成官方测绘 GIS。

## 实际原因

本轮前 `regions.geojson` 与 `policy-regions.geojson` 只有 LT-01、LT-02 是 Polygon，其他 12 个对象都是 MultiLineString。其中 LS-08/LS-09、SD-01/SD-02 本来是控制道路；LT-03、LS-01…LS-07 则有合围语义。离线重建一旦无法闭合，就输出所有命中的整条列名道路，原选择条件只要求一个顶点进入粗定位 bbox。这些路段既包含 bbox 外延伸，也包含同名辅路、重复方向和内部道路，因此不构成面轮廓。新近保留线型显示后，这个来源语义错误重新表现为杂乱道路线。

另一个实际解析错误是 `name:zh || name`：本地黄浦大街的 `name=黄浦大街`、`name:zh=黄浦路`。旧代码因第二字段覆盖主名而漏掉真正的黄浦大街段，使 LT-03 道路链断开。现在同时检查主名、中文名、替代名、旧名，各字段不互相覆盖；LT-03 用原始道路折线和实际交点重新闭合。

SD-01 原来只按几个桥名选择，遗漏了 `tunnel=yes` 以及 `bridge:name` 指定而道路主名叫武汉大道的桥段。SD-02 只有部分 major class；新资源保留原始来源 way 的独立折线，不把不同通道拼成长线。只接受机动道路的实际 `bridge=yes` 或 `tunnel=yes`，排除施工道路、人行/楼内通道。完整三环内法定控制范围仍未取得，当前明确为已采集的部分参考通道。

## 14 个选项的最终语义

| 编码 | 范围 | 最终类型 | 证据与限制 |
| --- | --- | --- | --- |
| LT-01 | 三阳路合围 | Polygon | 保留已有原始道路链闭合参考面；非主管部门发布 GIS |
| LT-02 | 东湖合围 | Polygon | 保留已有政策图示配准参考面；非正式测绘 GIS |
| LT-03 | 澳门路合围 | Polygon | 修复道路别名覆盖后，由 11 个来源 way 的实际折线与交点闭合 |
| LS-01 | 二环线内 | 定位点，`area_missing` | 列名“二环线”不足以代表实际全部改名道路段，未获得可靠完整链；不显示旧开放道路集合为边界 |
| LS-02 | 珞狮路—东湖合围 | Polygon | `相关政策及思考.docx/image3.png` 红色闭合图示，48 顶点，5 个路口参考控制点 |
| LS-03 | 杨春湖路—团结大道 | Polygon | 同材料 `image5.png` 武汉火车站示意范围，11 顶点，4 个路口参考控制点 |
| LS-04 | 临江大道—建设八路 | Polygon | 同材料 `image4.png`，23 顶点，4 个参考控制点；“罗家港路”来源缺口没有用任意线补齐，范围来自已提供图示 |
| LS-05 | 东西湖合围 | Polygon | 同材料 `image6.png`，34 顶点，4 个参考控制点；张公堤/东西湖大道采集道路端点缺口约 192 m，已在配准记录标注 |
| LS-06 | 光谷三路—九峰一路 | 定位点，`area_missing` | 已采集同名道路分量不连通，未定位到足够可靠的完整参考图；不随意补闭合 |
| LS-07 | 江夏纸坊合围 | Polygon | 同材料 `image7.png`，23 顶点，4 个路口参考控制点；江夏大道源路名缺口保留于审计 |
| LS-08 | 黄陂前川列名道路 | MultiLineString 走廊 | 保留列名道路语义；30 m 半宽仅为合成演示匹配假设 |
| LS-09 | 康居路—和居路—宜居路段 | MultiLineString 走廊 | 保留已取得的道路段，缺少的道路不编造；同上 |
| SD-01 | 桥梁隧道控制道路 | MultiLineString 走廊 | 186 条来源 way：指定桥名/桥别名且 `bridge=yes`，或实际 `tunnel=yes`；含已有汉口隧道等可路由来源 |
| SD-02 | 其他桥梁高架道路 | MultiLineString 走廊 | 1,310 条来源桥梁 way，排除上述指定桥；保持各自独立，未拼接不同桥梁 |

当前没有真实点设施；两处定位点只是缺失闭合面的显示状态。旧 `zones-source.geojson` 的低分辨率、规律化稀疏坐标未重新启用。

## 图示重建的精度边界

新参考面由图中红色虚线的像素外轮廓提取，采用 4 像素形态学连接打印虚线、取围合部分，再以 2.5 像素容差简化。这里连接的是印刷虚线，不是拿道路缺口端点画直线。随后用已有 OSM 的可对应路口作局部仿射配准；未执行凸包、随机闭合或跨多面连线。

控制点拟合残差：LS-02 为 23–95 m；LS-03 为 9–11 m；LS-04 为 8–82 m；LS-05 为 87–111 m；LS-07 为 2–12 m。这些数值只描述所选控制点与本地配准的符合程度，**不是区域边界精度保证**。打印线宽、像素选择、路口对应、旧底图坐标/日期、远离控制点的变形均未获得外部校核。参考面仅用于明确标注的合成演示分析，不能用于官方面积、真实实测流量或法律通行判断。

每份 `tools/geo-source/policy/map-reference-LS-*.json` 保存源图路径、SHA-256、像素环、控制点、对应来源 way、拟合矩阵和残差。`boundary-audit.json` 独立保留原来的 `original_control_geometry`、道路缺项及重建分量；前端资源只载入最终语义正确的显示几何。区域 code、政策来源和 `verification: pending` 保留。

## 实际修改与验证

- `tools/rebuild-policy-boundaries.mjs`：修正道路别名识别、按语义生成资源、引用已登记图示面、保存原控制几何、补全桥隧来源筛选。
- `tools/trace-analysis-region-maps.py`：可重复的图示轮廓提取及配准。
- `tools/geo-source/policy/map-reference-LS-02.json`、`LS-03.json`、`LS-04.json`、`LS-05.json`、`LS-07.json`：配准来源记录。
- `tools/geo-source/policy/boundary-audit.json`、`boundary-source-ways.json`：完整离线审计。
- `web/public/geo/regions.geojson`、`policy-regions.geojson`：一致的最终资源。
- `web/tests/policy-boundaries.test.ts`：5 项测试，涵盖 8 个有效面、洞/多面校验、缺失面的语义、来源配准、SD 原始线逐条相等及 6 条已加载隧道来源未丢失。

从仓库根执行 `python tools/trace-analysis-region-maps.py`、`node tools/rebuild-policy-boundaries.mjs` 成功；在 `web/` 执行 `npx vitest run tests/policy-boundaries.test.ts`，5 项通过。浏览器、全站类型检查/测试/构建与最终截图由本轮主验收记录统一记录，不把此处源几何测试当作浏览器验收。
