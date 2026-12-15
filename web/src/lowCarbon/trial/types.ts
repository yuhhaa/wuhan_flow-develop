import type { Matching, Order, Permission, RouteResult, Vehicle } from '../contracts'
import type { BatchMeta } from '../providers/batch'
import type { MatchingRow } from '../providers/matching'

// The current transport is an in-process, synthetic-only provider.
// All times are seconds from the batch's Shanghai midnight, including day offsets.
export interface TrialInput
  extends Pick<
    BatchMeta,
    | 'batch_id'
    | 'order_set_id'
    | 'contract_version'
    | 'policy_version'
    | 'network_version'
    | 'route_version'
    | 'source_type'
  > {
  order_id: string
  vehicle_id: string
  origin_route: RouteResult
  candidate_route: RouteResult
  original_order_id: string
  remaining_payload_kg: number
  remaining_volume_m3: number
  vehicle_type: Vehicle['vehicleClass']
  energy_type: Vehicle['energy']
  cargo_kg: number
  volume_m3: number
  required_type: Order['requiredClass']
  required_energy: Order['requiredEnergy']
  pickup_earliest: number
  pickup_latest: number
  delivery_earliest: number
  delivery_latest: number
  pickup_node: string
  delivery_node: string
  pickup_service_s: number
  delivery_service_s: number
  max_detour_m: number
  available_at: number
  origin: string
  depot: string
  date: string
  request_seq: number
  input_version: string
}

export interface LinkSpec {
  road_segment_id: string
  from_node: string
  to_node: string
  direction: 'forward' | 'reverse'
  meters: number
  drive_s: number
  evidence_ref: string
}
export interface RoadRule {
  from: string
  to: string
  rule_id: string
  permission: Permission | 'demo'
  allowed_from: string[]
  vehicles: Vehicle['vehicleClass'][]
  energies: Vehicle['energy'][]
  // Daily Shanghai intervals [start,end). An end below the start spans midnight.
  closures: [number, number][]
}
export interface Corridor {
  assignment: Pick<
    TrialInput,
    'batch_id' | 'order_set_id' | 'order_id' | 'vehicle_id' | 'original_order_id' | 'date'
  >
  network_version: string
  policy_version: string
  original: LinkSpec[]
  adjusted: LinkSpec[]
  rules: Record<string, RoadRule>
}
export interface Passage extends LinkSpec {
  entry_time: number
  exit_time: number
  restriction_status: Permission
  rule_id: string | null
  notes: string[]
}
export interface MatchOutput {
  match_id: string
  input_version: string
  request_seq: number
  match_status: Matching
  reason_codes: string[]
  reasons: string[]
  before_route: Passage[]
  after_route: Passage[]
  additional_distance_m: number | null
  additional_driving_duration_s: number | null
  pickup_actual_time: number | null
  delivery_actual_time: number | null
  pickup_arrival: number | null
  delivery_arrival: number | null
  wait_s: number | null
  baseline_permission_status: Permission
  road_permission_status: Permission
  independent_review_status: MatchingRow['validation_status']
  simulation_review: 'passed' | 'failed' | 'unknown'
  executable: false
  evidence_refs: string[]
}
export interface MatchingPort {
  calculate(input: TrialInput, corridor: Corridor): MatchOutput
}
