import type { DatasetManifest, QuerySnapshot } from "../contracts";
import type { EmissionSummary } from "../contracts/emissions";
import { clipSegment } from "../traffic/engine";
import parameters from "./demo-parameters.json";
export { parameters as demoEmissionParameters };
export function pathKm(path: number[][]) {
  const rad = Math.PI / 180;
  return path.slice(1).reduce((total, b, i) => {
    const a = path[i],
      dlat = (b[1] - a[1]) * rad,
      dlon = (b[0] - a[0]) * rad;
    const h =
      Math.sin(dlat / 2) ** 2 +
      Math.cos(a[1] * rad) * Math.cos(b[1] * rad) * Math.sin(dlon / 2) ** 2;
    return total + 6371.0088 * 2 * Math.asin(Math.min(1, Math.sqrt(h)));
  }, 0);
}
/** Independent demo adapter, never a fallback for observed data. No playback or
 * display setting is an input to this paired selected-window calculation. */
export function demoEmissionSummary(
  snapshot: QuerySnapshot,
  manifest: DatasetManifest,
): EmissionSummary {
  const result: EmissionSummary = {
    status: "blocked",
    source_kind: "demo_estimate",
    result_id: `demo-emission:${snapshot.dataset_id}:${snapshot.query_id}`,
    dataset_id: snapshot.dataset_id,
    query_id: snapshot.query_id,
    region_version: snapshot.region_version || "unknown",
    regions: [...snapshot.filter.regions],
    time_range: {
      start_ms: snapshot.time_origin_ms + snapshot.filter.start * 1000,
      end_ms: snapshot.time_origin_ms + snapshot.filter.end * 1000,
      timezone: snapshot.timezone,
    },
    applicable_filter: structuredClone(snapshot.filter),
    scope_mode: "query_total",
    baseline_id: parameters.baseline_id,
    scenario_id: parameters.scenario_id,
    metric: "CO2",
    unit: "kg",
    baseline_value: null,
    scenario_value: null,
    method_version: parameters.method_version,
    factor_version: parameters.factor_version,
    boundary: parameters.boundary,
    coverage: {
      total_km: 0,
      included_km: 0,
      excluded_segments: 0,
      included_segments: 0,
    },
    warnings: [
      "演示估算，不代表实际政策成效",
      parameters.assumption,
      ...snapshot.warnings,
    ],
  };
  if (
    manifest.source_kind !== "synthetic" ||
    manifest.release_profile !== "public_demo" ||
    snapshot.source_kind !== "synthetic" ||
    snapshot.release_profile !== "public_demo" ||
    snapshot.dataset_id !== manifest.dataset_id ||
    snapshot.data_version !== manifest.data_version
  ) {
    result.reason = "没有匹配且获准的核算结果；真实数据不使用演示估算";
    return result;
  }
  if (snapshot.stats.vehicles.value === null) {
    result.reason = "当前范围无活动覆盖，不能计算";
    return result;
  }
  const seen = new Set<string>();
  let baseline = 0,
    scenario = 0;
  for (const segment of snapshot.segments) {
    if (
      seen.has(segment.render_id) ||
      segment.start >= snapshot.filter.end ||
      segment.end <= snapshot.filter.start
    )
      continue;
    seen.add(segment.render_id);
    const km = pathKm(
      clipSegment(segment, snapshot.filter.start, snapshot.filter.end).path,
    );
    result.coverage.total_km += km;
    if (segment.energy === "unknown" || segment.vehicle_class === "unknown") {
      result.coverage.excluded_segments++;
      continue;
    }
    const factor = parameters.combustion_kg_per_km[segment.vehicle_class];
    result.coverage.included_km += km;
    result.coverage.included_segments++;
    baseline += km * factor;
    scenario +=
      km *
      (segment.energy === "electric"
        ? parameters.electric_tailpipe_kg_per_km
        : factor);
  }
  if (result.coverage.excluded_segments)
    result.warnings.push(
      `${result.coverage.excluded_segments} 个片段缺能源/车型，排除配对估算`,
    );
  if (!result.coverage.included_segments && result.coverage.excluded_segments) {
    result.status = "empty";
    result.reason = "当前活动的能源或车型未知，缺少可算配对集合";
    return result;
  }
  result.baseline_value = baseline;
  result.scenario_value = scenario;
  result.status =
    result.coverage.excluded_segments || snapshot.status === "partial"
      ? "partial"
      : "ready";
  if (!result.coverage.included_segments)
    result.warnings.push("覆盖范围内筛选后无活动，合计为 0");
  return result;
}
