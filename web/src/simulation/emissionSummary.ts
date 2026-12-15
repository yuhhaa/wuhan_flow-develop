import type { DatasetManifest, QuerySnapshot } from "../contracts";
import type { EmissionSummary } from "../contracts/emissions";
import { demoEmissionSummary } from "../emissions/DemoEmissionProvider";
import {
  dailyMetrics,
  FACTOR_VERSION,
  METHOD_VERSION,
  type DailyPair,
} from "./daily";
import type {DemoSchedule} from "../demo/DemoOdSchedule";
import type {QueryFilter} from "../contracts";

// Immutable scenario schedules are shared by the map card and comparison page.
// Keep the last few scalar summaries, including the all-vehicles setting on reset.
const recent = new WeakMap<DemoSchedule, Map<string, ReturnType<typeof dailyMetrics>>>();
export function pairedActivityMetrics(schedule:DemoSchedule, filter:QueryFilter) {
  const key = JSON.stringify(filter);
  const entries = recent.get(schedule) ?? new Map<string, ReturnType<typeof dailyMetrics>>();
  const value = entries.get(key) ?? dailyMetrics(schedule, filter);
  entries.delete(key);
  entries.set(key, value);
  if (entries.size > 4) entries.delete(entries.keys().next().value!);
  recent.set(schedule, entries);
  return value;
}
export function simulationEmissionSummary(
  snapshot: QuerySnapshot,
  manifest: DatasetManifest,
  pair?: DailyPair,
): EmissionSummary {
  if (snapshot.odSchedule?.daily && !pair)
    return {
      status: "loading", source_kind: "demo_estimate",
      result_id: `daily-emission-pending:${snapshot.query_id}`,
      dataset_id:snapshot.dataset_id,query_id:snapshot.query_id,
      region_version:snapshot.region_version||"unknown",regions:[...snapshot.filter.regions],
      time_range:{start_ms:manifest.time_origin_ms+snapshot.filter.start*1000,end_ms:manifest.time_origin_ms+snapshot.filter.end*1000,timezone:"Asia/Shanghai"},
      applicable_filter:structuredClone(snapshot.filter),scope_mode:"query_total",
      baseline_id:"not_loaded",scenario_id:snapshot.data_version,
      metric:"CO2",unit:"kg",baseline_value:null,scenario_value:null,
      method_version:METHOD_VERSION,factor_version:FACTOR_VERSION,
      boundary:"运营能源 CO₂ 合成配对演示估算；基准活动尚未加载",
      coverage:{total_km:0,included_km:0,included_segments:0,excluded_segments:0},
      warnings:["合成模拟数据，不代表真实交通观测"],
      reason:"请按需加载当前日期的基准与政策活动；未使用其他数据集或旧版估算替代。",
    };
  if (!pair || !snapshot.odSchedule?.daily)
    return demoEmissionSummary(snapshot, manifest);
  const baseline = pairedActivityMetrics(pair.baseline, snapshot.filter),
    policy = pairedActivityMetrics(pair.policy, snapshot.filter);
  const noCoverage = snapshot.stats.vehicles.value === null;
  const noTrips = !baseline.trips && !policy.trips;
  return {
    status: noCoverage
      ? "blocked"
      : noTrips ? "empty" : policy.includedKm < policy.distanceKm || baseline.includedKm < baseline.distanceKm
        ? "partial"
        : "ready",
    source_kind: "demo_estimate",
    result_id: `daily-emission:${snapshot.query_id}`,
    dataset_id: snapshot.dataset_id,
    query_id: snapshot.query_id,
    region_version: snapshot.region_version || "unknown",
    regions: snapshot.filter.regions,
    time_range: {
      start_ms: manifest.time_origin_ms + snapshot.filter.start * 1000,
      end_ms: manifest.time_origin_ms + snapshot.filter.end * 1000,
      timezone: "Asia/Shanghai",
    },
    applicable_filter: structuredClone(snapshot.filter),
    scope_mode: "query_total",
    baseline_id: pair.baseline.version,
    scenario_id: pair.policy.version,
    metric: "CO2",
    unit: "kg",
    baseline_value: noCoverage || noTrips ? null : baseline.emissionsKg,
    scenario_value: noCoverage || noTrips ? null : policy.emissionsKg,
    method_version: METHOD_VERSION,
    factor_version: FACTOR_VERSION,
    boundary:
      "运营能源 CO₂ 演示估算：燃油尾气 + 假设纯电用电上游；不含制造、怠速、非尾气",
    coverage: {
      total_km: policy.distanceKm,
      included_km: policy.includedKm,
      included_segments: 0,
      excluded_segments: 0,
    },
    warnings: [
      "合成模拟数据，不代表真实交通观测",
      "同一需求政策配对，非实际政策成效；未知能源或车型的公里排除估算",
    ],
    reason: noCoverage ? "当前区域无覆盖，不能核算" : noTrips ? "所选时段与筛选条件内没有可比行程" : undefined,
  };
}
