/** Internal candidate contract. Never serialize a candidate or routed trip to a
 * customer response. A HMAC is only an internal linkage key, not anonymization. */
export interface OdCandidate {
  candidateId: string;
  sourceBatch: string;
  sourceKind: "controlled_candidate" | "synthetic_test";
  origin: [number, number];
  destination: [number, number];
  departureObservedMs: number;
  arrivalObservedMs: number;
  betweenCandidatesSeconds?: number;
  straightLineDistanceM: number;
  basicConnectionPass: boolean;
  blockReasons: string[];
  rawTravelTrajectoryChecked: boolean;
  privacyVehicleGroup?: string | null;
  quality?: { status: "passed" | "rejected"; reasons: string[]; warnings: string[]; thresholdVersion?: string };
}
export interface OdQualityOptions {
  minimumDistanceM: number;
  minimumDurationSeconds: number;
  maximumDurationSeconds: number;
  maximumStraightLineSpeedKmh: number;
  maximumSnapDistanceM: number;
  ambiguousSnapToleranceM: number;
  maximumRouteMeters: number;
  routeTimeToleranceRatio: number;
  cacheEntries: number;
}
export type OdRouteStatus = "routed" | "quality_rejected" | "outside_network" | "ambiguous_access" | "same_access_node" | "directed_path_unavailable";
export interface RoutedOdEdge {
  arcId: string;
  edgeId: string;
  direction: "forward" | "reverse";
  from: string;
  to: string;
  path: [number[], number[]];
  lengthM: number;
  estimatedSpeedKmh: number;
  estimatedStartMs: number;
  estimatedEndMs: number;
  regionIds: string[];
}
export interface RoutedOdTrip {
  candidateId: string;
  sourceBatch: string;
  sourceKind: OdCandidate["sourceKind"];
  status: OdRouteStatus;
  reasons: string[];
  warnings: string[];
  originSnapDistanceM: number | null;
  destinationSnapDistanceM: number | null;
  departureObservedMs: number;
  arrivalObservedMs: number;
  geometrySource: "routed_from_candidate_od";
  actualGpsPathVerified: false;
  rawTravelTrajectoryChecked: boolean;
  vehicleClass: "unknown";
  energyType: "unknown";
  activityPurpose: "unknown";
  networkVersion: string;
  ruleVersion: "loaded-osm-directions-and-turns-only";
  routingVersion: string;
  policyRoute: { status: "blocked"; reason: string };
  baselineRoute: RoutedOdEdge[];
  lengthM: number;
  estimatedDurationSeconds: number;
  privacyVehicleGroup?: string | null;
}
/** Only this road-by-time-bucket DTO may be considered for aggregate review.
 * It intentionally has no candidate, vehicle, endpoint, or complete-route ID. */
export interface OdAggregateGroup {
  id: string;
  edgeId: string;
  arcId: string;
  direction: "forward" | "reverse";
  date: string;
  bucketStart: number;
  bucketEnd: number;
  path: number[][];
  count: number;
  distinctContributors: number;
  estimatedTraversalSeconds: number;
  estimatedSpeedKmh: number;
  energy: "unknown";
  vehicleClass: "unknown";
  operation: "unknown";
  regionIds: string[];
  geometrySource: "routed_from_candidate_od";
}
export interface OdAggregateResult {
  groups: OdAggregateGroup[];
  inputCandidateCount: number;
  successfulRouteCount: number;
  routedRoadPassageCount: number;
  publishedRoadPassageCount: number;
  suppressedRoadPassageCount: number;
  suppressedGroupCount: number;
  minimumGroupSize: number;
  sourceKind: OdCandidate["sourceKind"];
  publicationStatus: "synthetic_validation_only" | "private_review_blocked";
}
