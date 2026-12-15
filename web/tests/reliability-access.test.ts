import { headTransitions, type ZoomParticle } from "../src/traffic/zoomTraffic";
import { expect, it } from "vitest";
import {
  attachStops,
  nearbyRoads,
  missingRoadReason,
  diagnoseDisconnected,
} from "../src/competition/mapAccess";
import {
  buildGraph,
  stateAt,
  type RoutingNetwork,
  type DemoVehicle,
} from "../src/demo/DemoOdSchedule";
import { defaults, shortest } from "../src/competition/planner";
const way = (
  id: string,
  nodes: string[],
  coordinates: number[][],
  tags: Record<string, string> = {},
) => ({ id, nodes, coordinates, tags: { highway: "primary", ...tags } });
const ways = [
  way(
    "osm-1",
    ["1", "2"],
    [
      [114, 30],
      [114.001, 30],
    ],
    { oneway: "yes" },
  ),
  way(
    "osm-2",
    ["2", "3"],
    [
      [114.001, 30],
      [114.002, 30],
    ],
  ),
  way(
    "osm-3",
    ["4", "5"],
    [
      [114.0005, 29.999],
      [114.0005, 30.001],
    ],
    { bridge: "yes", layer: "1" },
  ),
  way(
    "osm-4",
    ["6", "7"],
    [
      [114, 31],
      [114.001, 31],
    ],
    { hgv: "no" },
  ),
];
const net: RoutingNetwork = {
  version: "test",
  sourceSha256: "",
  restrictionCoverage: "test",
  ways,
  restrictions: [
    {
      id: "10",
      tags: { restriction: "no_straight_on" },
      members: [
        { type: "way", ref: "1", role: "from" },
        { type: "node", ref: "2", role: "via" },
        { type: "way", ref: "2", role: "to" },
      ],
    },
  ],
};
const graph = buildGraph(net, {
  type: "FeatureCollection",
  features: ways.map((w) => ({
    type: "Feature",
    properties: {
      edge_id: w.id,
      name: "test",
      highway: "primary",
      length: 100,
      oneway: net.ways.find((v) => v.id === w.id)!.tags.oneway ?? "no",
      region_ids: [],
    },
    geometry: { type: "LineString", coordinates: w.coordinates },
  })),
});
it("uses projected fractions in both directions, preserving turns, grade and source graph", () => {
  const choices = nearbyRoads(graph, net, [114.0005, 30]);
  expect(choices.filter((c) => c.meters < 0.01)).toHaveLength(2);
  expect(choices.some((c) => c.label.includes("桥梁"))).toBe(true);
  const a = "pick:osm-1:0:250000",
    b = "pick:osm-1:0:750000",
    c = "pick:osm-2:0:500000",
    bridge = "pick:osm-3:0:500000";
  const g = attachStops(graph, [a, b, c, bridge]);
  const path = (from: string, to: string) =>
    shortest(g, from, to, "distance", defaults, new Set());
  expect(path(a, b)?.[0].meters).toBeCloseTo(graph.arcs[0].meters / 2, 6);
  expect(path(b, a)).toBeNull();
  expect(path(b, c)).toBeNull();
  expect(path(a, bridge)).toBeNull();
  expect(path("3", c)).toHaveLength(1);
  expect(graph.outgoing.get(a)).toBeUndefined();
  expect(missingRoadReason(net,[115,32])).toContain("未覆盖");
  expect(missingRoadReason(net,[114,31])).toContain("通行限制");
  expect(diagnoseDisconnected(g, net, b, c)).toContain("转向限制");
  expect(nearbyRoads(graph, net, [115, 32])).toEqual([]);
  expect(diagnoseDisconnected(graph, net, "1", "6")).toContain("通行限制");
  expect(diagnoseDisconnected(graph, net, "8", "1")).toContain("起点未接入");
});
it("fades a moving representative at its own next position, and clears a seek immediately", () => {
  const draw = headTransitions();
  const car: ZoomParticle = {
    id: "v",
    start: 0,
    end: 100,
    path: [
      [114, 30],
      [115, 30],
    ],
    timestamps: [0, 100],
    weight: 1,
    speed: 20,
    operation: "Cruise",
    energy: "fuel",
  };
  const head = { ...car, id: "agg:v", representativeId: "v", alpha: 1 };
  draw([head], [car], 10, 1, true);
  const next = draw([], [car], 10.1, 1, true)[0];
  expect(next.position![0]).toBeCloseTo(114.101, 8);
  expect(next.alpha).toBeGreaterThan(0);
  expect(next.alpha).toBeLessThan(1);
  expect(draw([], [car], 90, 1, true)).toHaveLength(0);
});
it("does not show the last segment before a vehicle starts or inside missing time", () => {
  const segment = {
    start: 15,
    end: 20,
    timestamps: [15, 20],
    path: [
      [114, 30],
      [114.01, 30],
    ],
  };
  const v = {
    id: "test",
    stages: [{ phase: "outbound", start: 10, end: 20, segments: [segment] }],
  } as unknown as DemoVehicle;
  expect(stateAt(v, 9)).toBeNull();
  expect(stateAt(v, 14)).toBeNull();
  expect(stateAt(v, 17)?.position[0]).toBeCloseTo(114.004, 6);
  expect(stateAt(v, 20)).toBeNull();
});
