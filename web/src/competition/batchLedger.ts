import { outcomeStatus, statusLabels, type BatchResult } from "./customBatch";

type Group = BatchResult["variants"][number];

export function reduction(group: Group, from: number) {
  let baseline = 0, candidate = 0, count = 0;
  for (const {outcomes} of group.rows) {
    const a = outcomes[from].plan?.kg, b = outcomes[from + 1].plan?.kg;
    if (a == null || b == null || !Number.isFinite(a) || !Number.isFinite(b)) continue;
    baseline += a;
    candidate += b;
    count++;
  }
  const reason = !count ? "无双侧可核算任务" : baseline === 0 ? "可核算任务的基准排放合计为零" : "";
  return {
    "双侧可核算基准（kg CO₂）": count ? baseline : null,
    "双侧可核算方案（kg CO₂）": count ? candidate : null,
    "估算排放减少量（kg CO₂）": count ? baseline - candidate : null,
    "减少率（比例）": reason ? null : (baseline - candidate) / baseline,
    "减少率缺失原因": reason,
  };
}

export function taskLedger(group: Group) {
  return group.rows.flatMap(row => row.outcomes.map((outcome,i) => {
    const plan = outcome.plan;
    const status = statusLabels[outcomeStatus(outcome)];
    return {
      任务ID: row.id, 方案: "S"+i, 状态: status,
      未计入原因: !plan ? [status,...outcome.reasons].join(" / ") : !Number.isFinite(plan.kg) ? "缺少排放估算" : "",
      发车秒: plan?.depart ?? null, 到达秒: plan?.arrive ?? null,
      驾驶秒: plan?.driveS ?? null, 等待秒: plan?.waitS ?? null,
      里程km: plan?.distanceKm ?? null, 估算排放kgCO2: plan?.kg ?? null,
      总能耗: plan?.energy ?? null, 等待能耗: plan?.waitEnergy ?? null,
      能耗单位: row.request.energy === "electric" ? "kWh" : row.request.energy === "fuel" ? "L" : "未知",
      单位能耗排放因子: row.request.carbonFactor, 每小时等待用量: row.request.idleRate,
      路线指纹: outcome.routeHash,
    };
  }));
}

