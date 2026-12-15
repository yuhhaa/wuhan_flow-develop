import type { EmissionSummary } from "../contracts/emissions";
import type { QuerySnapshot } from "../contracts";
export function summaryMatches(
  result: EmissionSummary,
  snapshot: QuerySnapshot,
) {
  // Report summaries have their own scope and never masquerade as query results.
  return (
    result.scope_mode === "query_total" &&
    result.dataset_id === snapshot.dataset_id &&
    result.query_id === snapshot.query_id &&
    result.region_version === (snapshot.region_version || "unknown") &&
    result.time_range.start_ms ===
      snapshot.time_origin_ms + snapshot.filter.start * 1000 &&
    result.time_range.end_ms ===
      snapshot.time_origin_ms + snapshot.filter.end * 1000 &&
    JSON.stringify(result.applicable_filter) === JSON.stringify(snapshot.filter)
  );
}
export function pairedValues(baseline: number | null, scenario: number | null) {
  if (
    baseline === null ||
    scenario === null ||
    !Number.isFinite(baseline) ||
    !Number.isFinite(scenario) ||
    baseline < 0 ||
    scenario < 0
  )
    return {
      difference: null,
      percent: null,
      label: "CO₂减排量",
      reason: "缺少可比结果",
    };
  const difference = baseline - scenario;
  return {
    difference,
    percent: baseline > 0 ? (difference / baseline) * 100 : null,
    label: difference < 0 ? "较基准增加" : "CO₂减排量",
    reason: baseline === 0 ? "基准为 0，比例不可计算" : undefined,
  };
}
export function formatMass(
  kg: number | null,
  unit: "kg" | "t" = kg !== null && Math.abs(kg) >= 1000 ? "t" : "kg",
) {
  return {
    text:
      kg === null
        ? "—"
        : (Math.abs(kg) / (unit === "t" ? 1000 : 1)).toLocaleString("zh-CN", {
            minimumFractionDigits: unit === "t" ? 2 : 1,
            maximumFractionDigits: unit === "t" ? 2 : 1,
          }),
    unit,
  };
}
