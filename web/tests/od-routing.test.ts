import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import type { Roads } from "../src/contracts";
import type { RoutingNetwork } from "../src/demo/DemoOdSchedule";
import type { OdCandidate } from "../src/od/contracts";
import { createCandidateRouter } from "../src/od/router";
import { aggregateRoutedOd, lengthInterpolatedTimes } from "../src/od/aggregate";
import { buildSyntheticValidationDataset, roadsFromRoutingNetwork, OD_VALIDATION_DATES } from "../src/od/synthetic";

const a: [number, number] = [114.2, 30.5], b: [number, number] = [114.205, 30.5], c: [number, number] = [114.205, 30.505];
const network: RoutingNetwork = { version: "topology-test-v1", sourceSha256: "synthetic-test-only", restrictionCoverage: "synthetic test no turn restriction relations", ways: [{ id: "osm-test-1", nodes: ["A", "B", "C"], coordinates: [a, b, c], tags: { highway: "primary", oneway: "yes" } }], restrictions: [] };
const roads = roadsFromRoutingNetwork(network);
const departure = Date.parse("2025-01-15T08:00:00+08:00");
const candidate = (patch: Partial<OdCandidate> = {}): OdCandidate => ({
  candidateId: "INTERNAL-TEST-CANDIDATE", sourceBatch: "test", sourceKind: "synthetic_test", origin: a, destination: c,
  departureObservedMs: departure, arrivalObservedMs: departure + 3600000, straightLineDistanceM: 700,
  basicConnectionPass: true, blockReasons: [], rawTravelTrajectoryChecked: false, ...patch,
});

describe("candidate OD directed route and controlled aggregate boundary", () => {
  it("requires ground access even when a viaduct has no layer tag", () => {
    const elevated: RoutingNetwork = {
      ...network,
      ways: network.ways.map(way => ({ ...way, tags: { ...way.tags, bridge: "viaduct" } })),
    };
    const elevatedRoads = roadsFromRoutingNetwork(elevated);
    const historical = createCandidateRouter(elevated, elevatedRoads, {}, "candidate-node-route-v1").route(candidate());
    expect(historical.status).toBe("routed");
    expect(historical.routingVersion).toBe("candidate-node-route-v1");
    expect(createCandidateRouter(elevated, elevatedRoads).route(candidate()).status).toBe("outside_network");
  });
  it("routes actual directed graph arcs with continuous junctions, never an OD diagonal", () => {
    const router = createCandidateRouter(network, roads), trip = router.route(candidate());
    expect(trip.status).toBe("routed");
    expect(trip.baselineRoute).toHaveLength(2);
    expect(trip.baselineRoute[0].path).toEqual([a, b]);
    expect(trip.baselineRoute[1].path).toEqual([b, c]);
    expect(trip.baselineRoute[0].to).toBe(trip.baselineRoute[1].from);
    expect(trip.baselineRoute[0].estimatedEndMs).toBe(trip.baselineRoute[1].estimatedStartMs);
    expect(trip.geometrySource).toBe("routed_from_candidate_od");
    expect(trip.actualGpsPathVerified).toBe(false);
    expect(trip.rawTravelTrajectoryChecked).toBe(false);
    expect(trip.energyType).toBe("unknown"); expect(trip.vehicleClass).toBe("unknown");
    expect(trip.policyRoute.status).toBe("blocked");
    const reverse = router.route(candidate({ origin: c, destination: a }));
    expect(reverse.status).toBe("directed_path_unavailable"); expect(reverse.baselineRoute).toEqual([]);
  });
  it("source basic pass never bypasses distance, interval, or source quality rejection", () => {
    const router = createCandidateRouter(network, roads);
    expect(router.route(candidate({ destination: [114.20001, 30.5] })).reasons).toContain("near_zero_or_short_displacement");
    expect(router.route(candidate({ arrivalObservedMs: departure - 1 })).status).toBe("quality_rejected");
    expect(router.route(candidate({ quality: { status: "rejected", reasons: ["source_quality_rejected"], warnings: [] } })).baselineRoute).toEqual([]);
    expect(router.route(candidate({ basicConnectionPass: false })).reasons).toContain("source_connection_failed");
  });
  it("does not snap distant or elevated unknown-access points to unrelated roads", () => {
    const router = createCandidateRouter(network, roads);
    const outside = router.route(candidate({ origin: [114.0, 30.5], arrivalObservedMs: departure + 36 * 3600000 }));
    expect(outside.status).toBe("outside_network"); expect(outside.baselineRoute).toEqual([]);
    const bridge = { ...network, ways: network.ways.map(w => ({ ...w, tags: { ...w.tags, bridge: "yes", layer: "1" } })) };
    expect(createCandidateRouter(bridge, roadsFromRoutingNetwork(bridge)).route(candidate()).status).toBe("outside_network");
  });
  it("does not connect planar crossings that have different OSM node identities", () => {
    const crossing: RoutingNetwork = { ...network, ways: [
      { id: "osm-x", nodes: ["A", "B"], coordinates: [a, b], tags: { highway: "primary", oneway: "no" } },
      { id: "osm-y", nodes: ["D", "C"], coordinates: [[114.205, 30.499], c], tags: { highway: "primary", oneway: "no" } },
    ] };
    expect(createCandidateRouter(crossing, roadsFromRoutingNetwork(crossing)).route(candidate()).status).toBe("directed_path_unavailable");
  });
  it("keeps estimated road duration when observed candidate times would imply excessive speed", () => {
    const trip = createCandidateRouter(network, roads).route(candidate({ arrivalObservedMs: departure + 61000 }));
    expect(trip.status).toBe("routed");
    expect(trip.estimatedDurationSeconds).toBeGreaterThan(90);
    expect(trip.warnings.some(w => w.startsWith("候选时间间隔"))).toBe(true);
    expect(trip.baselineRoute.at(-1)!.estimatedEndMs).toBeGreaterThan(trip.arrivalObservedMs);
  });
  it("reuses bounded topology paths but recomputes each date's estimated timestamps", () => {
    const router = createCandidateRouter(network, roads, { cacheEntries: 1 });
    const first = router.route(candidate()), next = router.route(candidate({ departureObservedMs: departure + 86400000, arrivalObservedMs: departure + 90000000 }));
    expect(next.baselineRoute[0].estimatedStartMs - first.baselineRoute[0].estimatedStartMs).toBe(86400000);
    expect(router.diagnostics().cacheHits).toBe(1); expect(router.diagnostics().cacheSize).toBe(1);
  });
  it("uses arc length rather than uniform vertex times", () => {
    const times = lengthInterpolatedTimes([[114, 30], [114.001, 30], [114.005, 30]], 0, 100);
    expect(times[1]).toBeCloseTo(20, 6); expect(times).toEqual([0, times[1], 100]);
  });
  it("conserves road event weight while exposing no candidate/vehicle chain", () => {
    const router = createCandidateRouter(network, roads);
    const trips = Array.from({ length: 3 }, (_, i) => router.route(candidate({ candidateId: `SYN-TEST-${i}` })));
    const aggregate = aggregateRoutedOd(trips, { mode: "public_synthetic", minimumGroupSize: 3 });
    expect(aggregate.groups).toHaveLength(2);
    expect(aggregate.groups.reduce((sum, g) => sum + g.count, 0)).toBe(aggregate.routedRoadPassageCount);
    expect(aggregate.suppressedRoadPassageCount).toBe(0);
    const dto = JSON.stringify(aggregate.groups);
    expect(dto).not.toContain("candidateId"); expect(dto).not.toContain("privacyVehicleGroup"); expect(dto).not.toContain("SYN-TEST");
    expect(aggregate.groups.every(g => g.energy === "unknown" && g.vehicleClass === "unknown")).toBe(true);
  });
  it("counts independent contributors, rejects mixed sources and blocks all controlled client publication", () => {
    const router = createCandidateRouter(network, roads);
    const trips = Array.from({ length: 3 }, (_, i) => router.route(candidate({ candidateId: `CONTROLLED-${i}`, sourceKind: "controlled_candidate", privacyVehicleGroup: "ONE_PRIVATE_SUBJECT" })));
    const suppressed = aggregateRoutedOd(trips, { mode: "private_review", minimumGroupSize: 3 });
    expect(suppressed.groups).toEqual([]); expect(suppressed.suppressedRoadPassageCount).toBe(6);
    expect(suppressed.suppressedGroupCount).toBe(2);
    expect(() => aggregateRoutedOd(trips, { mode: "public_synthetic" })).toThrow(/publication/);
    expect(() => aggregateRoutedOd([...trips, router.route(candidate())], { mode: "private_review" })).toThrow(/mixed/);
  });
  it("creates two reproducible public synthetic validation dates on loaded Wuhan topology", () => {
    const realNetwork: RoutingNetwork = JSON.parse(readFileSync("public/geo/citywide-network.json", "utf8"));
    const realRoads: Roads = JSON.parse(readFileSync("public/geo/citywide-roads.geojson", "utf8"));
    const first = buildSyntheticValidationDataset(realNetwork, realRoads), second = buildSyntheticValidationDataset(realNetwork, realRoads, OD_VALIDATION_DATES[1]);
    expect(first.summary.candidateCount).toBeGreaterThanOrEqual(6);
    expect(first.summary.failedRouteCount).toBe(0); expect(first.groups.length).toBeGreaterThan(0);
    expect(first.groups.map(g => [g.arcId, g.count])).toEqual(second.groups.map(g => [g.arcId, g.count]));
    expect(first.timeOriginMs + 86400000).toBe(second.timeOriginMs);
    expect(first.routes.every(t => t.baselineRoute.length >= 2 && !t.actualGpsPathVerified)).toBe(true);
  });
});
