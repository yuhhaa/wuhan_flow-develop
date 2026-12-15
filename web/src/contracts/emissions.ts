import type { CapabilityState, QueryFilter } from "./index";
export interface EmissionSummary {
  status: CapabilityState;
  source_kind: "demo_estimate" | "verified_calculation" | "research_summary";
  result_id: string;
  dataset_id: string;
  query_id: string | null;
  region_version: string;
  regions: string[];
  time_range: { start_ms: number; end_ms: number; timezone: string };
  applicable_filter: QueryFilter | null;
  scope_mode: "query_total" | "report_summary";
  baseline_id: string;
  scenario_id: string;
  metric: "CO2" | "CO2e";
  unit: "kg";
  baseline_value: number | null;
  scenario_value: number | null;
  method_version: string;
  factor_version: string;
  boundary: string;
  coverage: {
    total_km: number;
    included_km: number;
    excluded_segments: number;
    included_segments: number;
  };
  warnings: string[];
  reason?: string;
}
// Future service remains read-only; client metadata is not publication approval.
export interface EmissionSummaryAdapter {
  read(
    dataset_id: string,
    query_id: string,
    signal?: AbortSignal,
  ): Promise<EmissionSummary | null>;
}
