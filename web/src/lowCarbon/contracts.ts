/** Public fleet contract. Owner: 袁欣雨. All keys are required. Only explicit
 * nulls represent missing or inapplicable values. See the versioned dictionary.
 * Time points = seconds from context.date midnight in context.timezone.
 * Durations s, distances m, cargo kg/m³, currency CNY, emissions kg CO₂e. */
import type { Coord } from '../platform/engine'
import type { VehicleClass, Energy } from '../contracts'

export const VERSION = 'WF-TEAM-2.0' as const
export type SourceType = 'observed' | 'public' | 'synthetic' | 'estimated'
export type EnergyType = Energy | 'diesel'
export type Permission = 'verified' | 'prohibited' | 'conditional' | 'unknown' | 'unverified'
export type ProofScope = 'proven' | 'candidate_set_only' | 'unknown'
export type Matching = 'matchable' | 'conditional' | 'rejected' | 'unknown'
export type Scenario = 'BASE' | 'POLICY' | 'COOP'
export interface Provenance {
  version: typeof VERSION
  source_type: SourceType
  quality: 'verified' | 'assumption' | 'estimated' | 'unknown'
}

export interface Batch extends Provenance {
  date: string
  timezone: 'Asia/Shanghai'
  crs: 'WGS84 longitude,latitude'
  stops: Record<string, Coord>
  orderSet: string[]
  network: string
  corridor: string
  limits: { carbonKg: number; costCny: number; completion: number; punctuality: number }
}
export interface Order extends Provenance {
  id: string
  pickup: string
  delivery: string
  weightKg: number
  volumeM3: number
  earliestPickup: number
  latestPickup: number
  earliestDelivery: number
  latestDelivery: number
  pickupServiceS: number
  dropServiceS: number
  requiredClass: VehicleClass
  requiredEnergy: EnergyType
}
export interface Vehicle extends Provenance {
  id: string
  vehicleClass: VehicleClass
  energy: EnergyType
  capacityKg: number
  capacityM3: number
  freeKg: number
  freeM3: number
  availableAt: number
  origin: string
  depot: string
  maxExtraM: number
}
export interface Access {
  access: Permission
  simulationEligible: boolean
}
export interface RouteResult extends Provenance, Access {
  id: string
  scenario: Scenario
  vehicleId: string
  network: string
  stops: string[]
  activities: string[]
  departureS: number
  arrivalS: number
  driveS: number
  waitS: number
  serviceS: number
  meters: number
  proof_scope: ProofScope
}
export interface MatchResult extends Provenance, Access {
  id: string
  vehicleId: string
  orderId: string
  before: string
  after: string | null
  status: Matching
  reason: string
  extraM: number
  waitS: number
  arrivalC: number
  arrivalD: number
  replaces: string | null
}
export interface TransportActivity extends Provenance {
  id: string
  scenario: Scenario
  routeId: string
  vehicleId: string
  orderId: string | null
  start: string
  end: string
  roadId: string | null
  enterS: number
  leaveS: number
  durationS: number
  meters: number
  state: 'loaded' | 'empty' | 'wait'
  detourM: number // subset of meters, never a third distance category
  isDetour: boolean
  loadKg: number
  energy: EnergyType
  rate: number | null
  rateUnit: 'L/km' | 'L/h' | 'kWh/km' | 'kWh/h'
  usage: number | null
  unit: 'L' | 'kWh'
  factorId: string | null
  kgCO2e: number | null
  methodVersion: string
}
export interface Factor extends Provenance {
  id: string
  energy: EnergyType
  unit: 'kgCO2e/L' | 'kgCO2e/kWh'
  value: number | null
  source: string
  boundary: string
  year: number
  region: string
}
export interface EnergyTotals {
  dieselL: number | null
  electricKWh: number | null
}
export interface CarbonResult extends Provenance, EnergyTotals {
  id: string
  scenario: Scenario
  routeIds: string[]
  loadedM: number
  emptyM: number
  detourM: number
  totalM: number
  waitS: number
  driveKg: number | null
  waitKg: number | null
  kgCO2e: number | null
  factorIds: string[]
  boundary: string
  methodVersion: string
}
export interface RoadCarbonAggregate extends Provenance {
  id: string
  scenario: Scenario
  network: string
  roadId: string
  startS: number
  endS: number
  passes: number
  loadedVehicles: number
  emptyVehicles: number
  vehicles: string[]
  activityIds: string[]
  lengthM: number
  kgCO2e: number | null
  kgPerKm: number | null
  detourM: number
}
export interface ScenarioResult extends Provenance {
  id: Scenario
  orderIds: string[]
  completedIds: string[]
  onTimeIds: string[]
  routeIds: string[]
  carbonId: string
  kgCO2e: number | null
  costCny: number | null
  completion: number | null
  punctuality: number | null
  savedTask: string | null
}
export interface CandidateInput extends Provenance, Access {
  candidate_id: string
  scenario: Scenario | null
  orderIds: string[]
  total_cost: number | null
  total_distance: number | null
  total_energy: EnergyTotals | null
  total_co2e: number | null
  total_duration: number | null // cumulative vehicle seconds including service and waits
  on_time_rate: number | null
  completion_rate: number | null
}
export interface ParetoCandidate extends CandidateInput {
  carbon_budget_feasible: boolean | null
  feasible: boolean
  dominated: boolean | null
  proof_scope: ProofScope
  reasons: string[]
}
export interface AttributionResult extends Provenance {
  id: string
  baseline: Scenario
  target: Scenario
  method: string
  loadedDeltaKg: number
  emptyDeltaKg: number
  waitDeltaKg: number
  totalDeltaKg: number
  detourIncludedKg: number | null
  routeDeltaKg: number | null
  shiftDeltaKg: number | null
  energyDeltaKg: number | null
}
export interface FleetData {
  context: Batch
  orders: Order[]
  vehicles: Vehicle[]
  routes: RouteResult[]
  matches: MatchResult[]
  activities: TransportActivity[]
  factors: Factor[]
  carbon: CarbonResult[]
  roads: RoadCarbonAggregate[]
  scenarios: ScenarioResult[]
  candidates: CandidateInput[]
  attributions: AttributionResult[]
}
