import type { DemoSchedule } from "../demo/DemoOdSchedule";
import type { Feature, Geometry, LineString, FeatureCollection } from "geojson";
export type CapabilityState =
  | "unconfigured"
  | "blocked"
  | "loading"
  | "partial"
  | "ready"
  | "empty"
  | "error";
export type ReleaseProfile =
  | "public_demo"
  | "customer_release"
  | "analyst_internal";
export type Energy = "electric" | "fuel" | "unknown";
export type VehicleClass = "light" | "medium" | "heavy" | "unknown";
export type Operation = "Idle" | "Cruise" | "Accel" | "Decel" | "unknown";
export type MatchStatus = "matched" | "unmatched" | "ambiguous" | "not_checked";
export interface DatasetManifest {
  dataset_id: string;
  name: string;
  source_kind: "synthetic" | "observed" | "scenario";
  data_version: string;
  release_profile: ReleaseProfile;
  time_origin_ms: number;
  timezone: string;
  coverage: { start: number; end: number };
  geometry_method: string;
  time_method: string;
  warnings: string[];
  capabilities: Record<string, { status: CapabilityState; reason?: string }>;
  evidence: string[];
}
export type RegionFeature = Feature<
  Geometry,
  {
    code: string;
    name: string;
    alias: string[];
    type: string;
    source_version: string;
    verification: "pending";
    parent_code: string;
    boundary_status?: string;
    geometry_source?: string;
    accuracy_note?: string;
    display_issue?: string | null;
      semantic_type?: 'area' | 'corridor' | 'facility' | 'area_missing';
      corridor_half_width_m?: number;
    policy_id?: string;
    policy_url?: string;
    source_way_ids?: string[];
    demo_road_ids?: string[];
  }
>;
export interface Observation {
  observed_at_ms: number;
  position: [number, number];
  recorded_speed_kmh: number | null;
  crs: "unknown" | "EPSG:4326";
}
export interface VehicleAttributes {
  vehicle_token: string;
  company_label: string;
  energy: Energy;
  vehicle_class: VehicleClass;
  source: "synthetic";
}
export interface TripSegment {
  trip_id?: string;
  render_id: string;
  vehicle_token: string;
  edge_id: string;
  region_ids: string[];
  start: number;
  end: number;
  path: number[][];
  timestamps: number[];
  energy: Energy;
  vehicle_class: VehicleClass;
  operation: Operation;
  operation_mode_raw: string | null;
  operation_match_status: MatchStatus;
  acceleration_mps2: number | null;
  speed: number;
  event_time: number;
}
export interface EdgeFlow {
  edge_id: string;
  bucket_start: number;
  bucket_end: number;
  energy: Energy;
  vehicle_class: VehicleClass;
  count: number;
  path: number[][];
}
export interface QueryFilter {
  vehicleTokens?: string[];
  regions: string[];
  start: number;
  end: number;
  energies: Energy[];
  classes: VehicleClass[];
  operations: Operation[];
}
export interface MetricValue {
  value: number | null;
  unit: string;
  status: CapabilityState | "suppressed";
  reason?: string;
  method_version: string;
}
export interface Stats {
  trips?: MetricValue;
  vehicles: MetricValue;
  segments: MetricValue;
  passages: MetricValue;
  meanSpeed: MetricValue;
  energy: Record<Energy, number>;
  operation: Record<Operation, number>;
  trend: number[];
}
export interface QuerySnapshot {
  /** Workspace summary; DataProvider.trips/edgeFlows can request detailed rows. */
  workerRows?: boolean;
  odAggregateGroups?: import('../od/contracts').OdAggregateGroup[];
  odCandidateMetrics?: {scope:'dataset_total';inputCandidates:number;qualityPassed:number;routedTrips:number;roadPassages:number;aggregateGroups:number;suppressedGroups:number};
  activity_index_status?: 'loading' | 'ready' | 'failed';
  region_activity?: {distanceKm:number;movingSeconds:number;fullTripDistanceKm:number|null;method:string};
  selection_state?: 'covered' | 'no_coverage' | 'zero_time' | 'filtered_empty' | 'index_loading' | 'index_failed';
  selection_reason?: string;
  policy_version?: string;
  simulation_version?: string;
  scenario_run_id?: string;
  method_version?: string;
  result_source?: string;
  odSchedule?: DemoSchedule;
  road_network_version?: string;
  region_version?: string;
  query_id: string;
  dataset_id: string;
  data_version: string;
  source_kind: "synthetic" | "observed" | "scenario";
  release_profile: ReleaseProfile;
  geometry_method: string;
  time_method: string;
  time_origin_ms: number;
  timezone: string;
  coverage: { start: number; end: number };
  warnings: string[];
  filter: QueryFilter;
  segments: TripSegment[];
  events: TripSegment[];
  status: CapabilityState;
  stats: Stats;
}
export interface DataProvider {
  datasets(): Promise<DatasetManifest[]>;
  manifest(id: string): Promise<DatasetManifest>;
  regions(): Promise<RegionFeature[]>;
  query(
    filter: QueryFilter,
    query_id: string,
    signal?: AbortSignal,
  ): Promise<QuerySnapshot>;
  stats(snapshot: QuerySnapshot): Promise<Stats>;
  trips(snapshot: QuerySnapshot): Promise<TripSegment[]>;
  edgeFlows(snapshot: QuerySnapshot): Promise<EdgeFlow[]>;
}
export interface RoadProperties {
  edge_id: string;
  name: string;
  highway: string;
  oneway: string;
  length: number;
  region_ids: string[];
  layer?: string;
  bridge?: string;
  tunnel?: string;
}
export type Roads = FeatureCollection<LineString, RoadProperties>;
export type AssistantAction =
  | { type: "energy"; value: Energy[] }
  | { type: "dimension"; value: boolean }
  | { type: "trail"; value: number }
  | { type: "region"; value: string };
export interface ScenarioRequest {
  kind: "environment" | "traffic";
  query_id: string;
  pollutant?: "CO2" | "NOx" | "PM2.5";
  factor_version: string | null;
  model_version: string | null;
  parameters: Record<string, number | string>;
}
export interface FacilityDTO {
  facility_id: string;
  category: "charging" | "delivery" | "parking" | "service";
  position: [number, number];
  source: string;
  updated_at: string;
}
