import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import type { Roads, RegionFeature } from "../src/contracts";
import { booleanIntersects } from "@turf/boolean-intersects";
import {
  regionalSchedule,
  type RegionalNetwork,
} from "../src/demo/RegionalSchedule";
import { buildGraph, type RoutingNetwork } from "../src/demo/DemoOdSchedule";
import {
  odConfiguration,
  DemoOdDataProvider,
} from "../src/demo/DemoOdDataProvider";
import { configurationFilter } from "../src/datasets/configuration";
import { demoEmissionSummary } from "../src/emissions/DemoEmissionProvider";
import { demoGroupBounds } from "../src/map/geography";
import { REGION_MEMBERSHIP_VERSION, regionSemantic } from "../src/map/RegionMembership";
const read = (f: string) => JSON.parse(readFileSync("public/geo/" + f, "utf8"));
const base: RoutingNetwork = read("demo-network.json"),
  areas: RegionalNetwork[] = read("demo-region-networks.json");
const original: Roads = read("roads.geojson"),
  extra: Roads = read("demo-region-roads.geojson");
const roads: Roads = {
  type: "FeatureCollection",
  features: [
    ...new Map(
      [...extra.features, ...original.features].map((r) => [
        r.properties.edge_id,
        r,
      ]),
    ).values(),
  ],
};
const regions: RegionFeature[] = read("regions.geojson").features;
const combined: RoutingNetwork = {
  ...base,
  ways: [...new Map([base, ...areas.map(a => a.network)].flatMap(n => n.ways).map(w => [w.id, w])).values()],
  restrictions: [base, ...areas.map(a => a.network)].flatMap(n => n.restrictions),
};
it("regional fleets retain verified node connectivity, unique identity, original paths and independent phases", () => {
  const schedule = regionalSchedule(base, roads, areas);
  // Current checked-in sources support 48 core + 120 regional + 40 bridge members.
  // SD-01 has two legal OD pairs; an unsupported third pair is not fabricated.
  expect(schedule.vehicles.length).toBe(208);
  expect(new Set(schedule.vehicles.map((v) => v.id)).size).toBe(
    schedule.vehicles.length,
  );
  for (const area of areas) {
    const vehicles = schedule.vehicles.filter((v) =>
      v.id.startsWith("SYN-" + area.code + "-"),
    );
    expect(vehicles).toHaveLength(12);
    const graph = buildGraph(area.network, roads),
      ids = new Set(graph.arcs.map((a) => a.id));
    for (const v of vehicles) {
      expect([...v.outbound, ...v.inbound].every((a) => ids.has(a.id))).toBe(
        true,
      );
      for (const path of [v.outbound, v.inbound])
        for (let i = 1; i < path.length; i++)
          expect(graph.allowed(path[i - 1], path[i])).toBe(true);
      expect(graph.allowed(v.outbound.at(-1), v.inbound[0])).toBe(true);
      expect(graph.allowed(v.inbound.at(-1), v.outbound[0])).toBe(true);
    }
  }
  const graph = buildGraph(combined, roads);
  const arcs = new Set(graph.arcs.map(a => a.id));
  for (const [code, count] of [["SD-01", 16], ["SD-02", 24]] as const) {
    const vehicles = schedule.vehicles.filter(v => v.id.startsWith(`SYN-${code}-`));
    expect(vehicles).toHaveLength(count);
    for (const vehicle of vehicles) {
      for (const path of [vehicle.outbound, vehicle.inbound]) {
        expect(path.length).toBeGreaterThan(0);
        expect(path.every(a => arcs.has(a.id))).toBe(true);
        for (let i = 1; i < path.length; i++) expect(graph.allowed(path[i - 1], path[i])).toBe(true);
      }
      expect(vehicle.outbound[0].from).toBe(vehicle.inbound.at(-1)!.to);
      expect(vehicle.outbound.at(-1)!.to).toBe(vehicle.inbound[0].from);
      expect(graph.allowed(vehicle.outbound.at(-1), vehicle.inbound[0])).toBe(true);
      expect(graph.allowed(vehicle.inbound.at(-1), vehicle.outbound[0])).toBe(true);
      expect(vehicle.outbound.some(a => {
        const way = combined.ways.find(w => w.id === a.way)!;
        return way.tags.bridge === "yes" || way.tags.tunnel === "yes";
      })).toBe(true);
    }
  }
  expect(schedule.version).toMatch(/^continuous-v6-corridors-regions-\d+-fleet208-/);
  for (const network of [base, ...areas.map(a => a.network)]) expect(schedule.sourceSha256).toContain(network.sourceSha256);
  console.log(
    JSON.stringify({
      vehicles: schedule.vehicles.length,
      segments: schedule.segments.length,
      excluded: schedule.diagnostics.excluded,
      generationMs: schedule.diagnostics.generationMs,
    }),
  );
});
it("regional queries and carbon use actual geometry membership and preserve source versions", async () => {
  const schedule = regionalSchedule(base, roads, areas),
    config = odConfiguration(schedule, regions),
    provider = new DemoOdDataProvider(config),
    filter = configurationFilter(config);
  const all = await provider.query(filter, "all-regions");
  const camera = demoGroupBounds(schedule, ["LT-01"])!;
  expect(camera[0]).toBeGreaterThan(114.28);
  expect(camera[2]).toBeLessThan(114.312);
  expect(camera[1]).toBeGreaterThan(30.574);
  expect(camera[3]).toBeLessThan(30.599);
  const corridorCamera = demoGroupBounds(schedule, ["SD-01"])!;
  expect(corridorCamera).not.toBeNull();
  expect(corridorCamera[0]).toBeGreaterThan(114);
  expect(corridorCamera[2]).toBeLessThan(114.5);
  expect(all.stats.vehicles.value).toBe(208);
  expect(config.regionVersion).toContain(REGION_MEMBERSHIP_VERSION);
  for (const region of regions) {
    const code = region.properties.code;
    const q = await provider.query(
      { ...filter, regions: [code] },
      code,
    );
    const expected = config.segments.filter(s => s.region_ids.includes(code));
    expect(q.segments.map(s => s.render_id)).toEqual(expected.map(s => s.render_id));
    expect(q.stats.vehicles.value).toBe(expected.length ? new Set(expected.map(s => s.vehicle_token)).size : null);
    expect(q.segments.every((s) => s.region_ids.includes(code))).toBe(
      true,
    );
    expect(q.data_version).toBe(schedule.version);
    expect(q.region_version).toBe(config.regionVersion);
    const emission = demoEmissionSummary(q, config.manifest);
    expect(emission).toMatchObject({dataset_id:q.dataset_id,query_id:q.query_id,region_version:config.regionVersion});
    if (regionSemantic(region) === "area_missing") {
      expect(q.selection_state).toBe("no_coverage");
      expect(q.stats.vehicles.status).toBe("unconfigured");
      expect(emission.baseline_value).toBeNull();
    } else if (region.geometry.type === "Polygon" || region.geometry.type === "MultiPolygon") {
      for (const segment of q.segments)
        expect(booleanIntersects({type:"LineString",coordinates:segment.path},region.geometry)).toBe(true);
    }
    if (emission.coverage.included_km > 0) expect(emission.baseline_value).toBeGreaterThan(0);
  }
  for (const [cls, count] of [
    ["light", 52],
    ["medium", 52],
    ["heavy", 52],
    ["unknown", 52],
  ] as const)
    expect(
      (await provider.query({ ...filter, classes: [cls] }, cls)).stats.vehicles
        .value,
    ).toBe(count);
  const left = await provider.query({ ...filter, end: 300 }, "left"),
    right = await provider.query({ ...filter, start: 300 }, "right");
  expect(left.events.length + right.events.length).toBe(all.events.length);
  expect(
    new Set([...left.events, ...right.events].map((e) => e.render_id)).size,
  ).toBe(all.events.length);
  const bridges=await provider.query({...filter,regions:['SD-01','SD-02']},'bridges');
  expect(bridges.selection_state).toBe('covered');
  expect(bridges.stats.vehicles.value).toBeGreaterThan(0);
  expect(bridges.segments.every(s => s.region_ids.some(code => code==='SD-01'||code==='SD-02'))).toBe(true);
  expect(bridges.segments.some(s => {
    const way=combined.ways.find(w=>s.edge_id===`${w.id}-forward`||s.edge_id===`${w.id}-reverse`);
    return way?.tags.bridge==='yes'||way?.tags.tunnel==='yes';
  })).toBe(true);
  expect(demoEmissionSummary(all,config.manifest).baseline_value).toBeGreaterThan(0);
  // Renderer-only fleet labels cannot manufacture spatial membership or totals.
  const mislabeled=structuredClone(schedule);
  mislabeled.vehicles.forEach(v=>v.demoRegions=['UNRELATED-FIXTURE']);
  const relabeledConfig=odConfiguration(mislabeled,regions);
  expect(relabeledConfig.segments.map(s=>s.region_ids)).toEqual(config.segments.map(s=>s.region_ids));
  const repeated=await new DemoOdDataProvider(relabeledConfig).query(filter,'visual-label-change');
  expect(repeated.stats).toEqual(all.stats);
},30000); // Full real-source geometry integration, including 1,310 bridge ways.
