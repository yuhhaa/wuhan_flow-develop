import type { QuerySnapshot } from "../contracts";

export const metrics = {
  trips: { label: "纳入统计的单程行程", unit: "趟" },
  completed: { label: "可完成的单程行程", unit: "趟" },
  infeasible: { label: "无法完成的单程行程", unit: "趟" },
  distanceKm: { label: "道路行驶距离", unit: "km" },
  drivingHours: { label: "累计行驶时间", unit: "车·小时" },
  waitingHours: { label: "出发前累计等待时间", unit: "车·小时" },
  passages: { label: "路段通过次数", unit: "次" },
  emissionsKg: { label: "运输碳排放估算", unit: "kg CO₂" },
} as const;
export const scenarioNames = [
  "无政策基准",
  "执行假设政策",
  "路线与发车时间优化",
];
export const terms = {
  vehicles: "模拟车辆数",
  tripCount: "单程行程数",
  speed: "估算平均速度",
  od: "候选起终点（OD）",
  deadline: "送达时限（自计划发车起，分钟）",
  window: "最多允许推迟发车（分钟）",
  objective: "路线优先考虑（基准和政策方案）",
};
export function passageLabel(hasTrips: boolean, routedPreview = false) {
  if (routedPreview) return "推演路段通过次数";
  return hasTrips ? metrics.passages.label : "轨迹片段事件次数";
}
export const operationNames = {
  Idle: "停留",
  Cruise: "匀速行驶",
  Accel: "加速",
  Decel: "减速",
  unknown: "未分类",
};
export const numberText = (v: number) =>
  v.toLocaleString("zh-CN", { maximumFractionDigits: 2 });
export function signedValue(value: number | null) {
  if (value === null || !Number.isFinite(value)) return "无法比较";
  const rounded = Number(value.toFixed(2));
  return (rounded > 0 ? "+" : "") + numberText(rounded === 0 ? 0 : rounded);
}
export function queryNotice(
  status: string,
  selection?: QuerySnapshot["selection_state"],
) {
  if (status === "error" || selection === "index_failed")
    return "统计数据未能加载，当前范围的结果暂不可用。请检查数据源后重试。";
  if (status === "blocked") return "当前数据未获展示授权，无法查看统计。请切换到已授权的数据。";
  if (status === "loading" || selection === "index_loading")
    return "正在读取当前范围的统计…";
  if (selection === "no_coverage") return "当前数据未覆盖所选区域，无法统计。请改选区域或切换数据源。";
  if (selection === "zero_time") return "所选时段内没有活动记录，暂无统计。请扩大时间范围。";
  if (status === "empty" || selection === "filtered_empty")
    return "没有记录符合当前条件，暂无统计。请放宽筛选条件。";
  return "";
}
export function stateText(value: string) {
  const states: Record<string, string> = {
    draft: "等待运行",
    validating: "正在检查输入",
    running: "正在计算",
    completed: "已完成",
    cancelled: "已取消",
    failed: "处理失败",
    blocked: "未获准使用",
    unconfigured: "尚未配置",
    ready: "已就绪",
    partial: "部分数据可用",
    empty: "没有符合条件的记录",
    loading: "正在加载",
    error: "读取失败",
    idle: "等待操作",
    valid: "检查通过",
    invalid: "检查未通过",
    warning: "提示",
  };
  return Object.hasOwn(states, value) ? states[value] : "状态待确认";
}
// Keep original diagnostics at their source. Never show fragments of invalid input from JSON.parse.
export function readableError(message: string, fallback: string) {
  if (!message) return "";
  if (
    /JSON\.parse|Unexpected (token|end|non-whitespace)|not valid JSON|in JSON at position|invalid schema/i.test(
      message,
    )
  )
    return "文件格式无法识别，未能读取内容。请核对文件类型和字段后重试。";
  if (/failed to fetch|networkerror|load failed/i.test(message))
    return "未能连接到数据源，当前内容无法加载。请检查连接后重试。";
  if (/provider mismatch/i.test(message))
    return "所选数据与当前配置不匹配，无法继续。请重新选择数据。";
  if (/route worker error/i.test(message)) return "路线计算服务中断，本次没有完整结果。请重新计算。";
  // Reject diagnostic payloads even when they also contain Chinese text.
  if (/[{}<>]|https?:\/\/|[A-Z]:\\|[a-z]+_[a-z]+|(?:Type|Syntax|Range|Reference)?Error:|\n\s+at /i.test(message))
    return fallback;
  return /[\u3400-\u9fff]/u.test(message) ? message : fallback;
}
export const fieldLabels: Record<string, string> = {
  vehicle_token: "合成车辆标识",
  start: "起点时间",
  end: "终点时间",
  path: "已提供的路径",
  timestamps: "逐点时刻",
  energy: "能源类型（可选）",
  vehicle_class: "车辆类别（可选）",
  operation: "运行模式（可选）",
};
