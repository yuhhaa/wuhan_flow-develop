import { readFileSync } from "node:fs";
import { it, expect } from "vitest";
import type { Roads, RegionFeature } from "../src/contracts";
import { structuralRoads, clipRoad } from "../src/map/StructuralRoads";
import { singleRoadHighlight } from "../src/map/SingleRoadHighlight";
import {
  generateSchedule,
  stateAt,
  type RoutingNetwork,
} from "../src/demo/DemoOdSchedule";
import { motionModes } from "../src/demo/MotionOperations";
import {
  DemoOdDataProvider,
  odConfiguration,
} from "../src/demo/DemoOdDataProvider";
import { configurationFilter } from "../src/datasets/configuration";
import {
  demoEmissionSummary,
  pathKm,
} from "../src/emissions/DemoEmissionProvider";
import { retireSolo } from "../src/stores/retireSolo";
import { migrateDisplay } from "../src/stores/displaySettings";
const roads: Roads = JSON.parse(
  readFileSync("public/geo/roads.geojson", "utf8"),
);
const network: RoutingNetwork = JSON.parse(
  readFileSync("public/geo/demo-network.json", "utf8"),
);
const schedule = generateSchedule(network, roads, 20260927, 1800, true);
it("structural roads retain full chosen carriageways, independent of schedule coverage", () => {
  const g = structuralRoads(roads, [], [], network);
  for (const r of singleRoadHighlight(roads, network).features.filter(
    (r) => r.properties.highway === "primary",
  ))
    expect(
      g.features.some((f) => f.properties.edges.includes(r.properties.edge_id) &&
        JSON.stringify(f.geometry) === JSON.stringify(r.geometry)),
    ).toBe(true);
  expect(
    g.features.every(
      (f) =>
        !["service", "residential", "tertiary", "unknown"].includes(
          f.properties.roadClass,
        ),
    ),
  ).toBe(true);
  const link = g.features.find((f) => f.properties.connector)!;
  expect(link).toBeDefined();
  expect(
    structuralRoads(roads, [], []).features.some((f) => f.properties.connector),
  ).toBe(false);
});
it("clips polygon holes without bridging, retains bends and separate MultiLineString parts", () => {
  const area: RegionFeature = {
    type: "Feature",
    properties: { code: "test" } as RegionFeature["properties"],
    geometry: {
      type: "Polygon",
      coordinates: [
        [
          [0, 0],
          [4, 0],
          [4, 4],
          [0, 4],
          [0, 0],
        ],
        [
          [1, 1],
          [3, 1],
          [3, 3],
          [1, 3],
          [1, 1],
        ],
      ],
    },
  };
  expect(
    clipRoad(
      [
        [-1, 2],
        [5, 2],
      ],
      [area as never],
    ),
  ).toEqual([
    [
      [0, 2],
      [1, 2],
    ],
    [
      [3, 2],
      [4, 2],
    ],
  ]);
  const multi = {
    ...roads.features[0],
    properties: { ...roads.features[0].properties, highway: "primary" },
    geometry: {
      type: "MultiLineString" as const,
      coordinates: [
        [
          [0, 0],
          [1, 1],
          [2, 0],
        ],
        [
          [3, 0],
          [4, 0],
        ],
      ],
    },
  };
  expect(
    structuralRoads(
      { type: "FeatureCollection", features: [multi] },
      [],
      [],
    ).features.map((f) => f.geometry.coordinates),
  ).toEqual(multi.geometry.coordinates);
  expect(structuralRoads(roads, [], ["unavailable"]).features).toHaveLength(0);
});
it("classes are stable per vehicle; modes derive from signed physical acceleration and all boundaries remain continuous", () => {
  expect(new Set(schedule.segments.map((s) => s.vehicle_class)).size).toBe(4);
  expect(new Set(schedule.segments.map((s) => s.operation))).toEqual(
    new Set(["Idle", "Accel", "Cruise", "Decel"]),
  );
  for (const v of schedule.vehicles) {
    expect(
      new Set(v.stages.flatMap((s) => s.segments.map((s) => s.vehicle_class)))
        .size,
    ).toBe(1);
    for (const stage of v.stages) {
      const parts = stage.segments;
      expect(parts[0].start).toBe(stage.start);
      expect(parts.at(-1)!.end).toBeCloseTo(stage.end, 8);
      for (let i = 1; i < parts.length; i++) {
        expect(parts[i].start).toBeCloseTo(parts[i - 1].end, 8);
        expect(
          pathKm([parts[i - 1].path.at(-1)!, parts[i].path[0]]),
        ).toBeLessThan(1e-8);
        expect(
          pathKm([
            stateAt(v, parts[i].start - 1e-5)!.position,
            stateAt(v, parts[i].start + 1e-5)!.position,
          ]),
        ).toBeLessThan(1e-5);
      }
      if (!stage.motion) {
        expect(parts[0].operation).toBe("Idle");
        continue;
      }
      for (const run of motionModes(stage.motion)) {
        const a = stateAt(v, stage.start + run.start + 1e-6)!.speed,
          b = stateAt(v, stage.start + run.end - 1e-6)!.speed;
        if (run.operation === "Accel") expect(b).toBeGreaterThan(a);
        if (run.operation === "Decel") expect(b).toBeLessThan(a);
      }
    }
  }
});
it("filters use complete dictionaries, actual modes/classes, half-open deduplicated entries and version-matched carbon", async () => {
  const config = odConfiguration(schedule, []),
    p = new DemoOdDataProvider(config),
    f = configurationFilter(config);
  expect(f.classes).toHaveLength(4);
  expect(f.operations).toHaveLength(5);
  const all = await p.query(f, "all");
  expect(all.stats.vehicles.value).toBe(48);
  expect(all.stats.passages.value).toBe(1730);
  for (const cls of f.classes)
    expect(
      (await p.query({ ...f, classes: [cls] }, cls)).stats.vehicles.value,
    ).toBe(12);
  for (const operation of ["Idle", "Accel", "Cruise", "Decel"] as const) {
    const q = await p.query({ ...f, operations: [operation] }, operation);
    expect(q.segments.length).toBeGreaterThan(0);
    expect(q.segments.every((s) => s.operation === operation)).toBe(true);
  }
  expect(
    (await p.query({ ...f, operations: ["unknown"] }, "unknown")).segments,
  ).toHaveLength(0);
  const a = await p.query({ ...f, end: 300 }, "a"),
    b = await p.query({ ...f, start: 300 }, "b");
  expect(a.events.length + b.events.length).toBe(all.events.length);
  expect(new Set([...a.events, ...b.events].map((s) => s.render_id)).size).toBe(
    all.events.length,
  );
  const intersection = await p.query(
    { ...f, classes: ["light", "heavy"], operations: ["Accel", "Decel"] },
    "intersection",
  );
  expect(
    intersection.segments.every(
      (s) =>
        ["light", "heavy"].includes(s.vehicle_class) &&
        ["Accel", "Decel"].includes(s.operation),
    ),
  ).toBe(true);
  expect(all.data_version).toContain("continuous-v3");
  const carbon = demoEmissionSummary(all, config.manifest);
  expect(carbon.baseline_value).toBeGreaterThan(0);
  expect(
    demoEmissionSummary(all, { ...config.manifest, data_version: "old" })
      .status,
  ).toBe("blocked");
});
it("retires only solo preferences and keeps unrelated style/URL fields", () => {
  expect(
    retireSolo("dataset=x&solo=a&mode=single&regions=y&focus=region42"),
  ).toBe("dataset=x&regions=y&focus=region42");
  const style = migrateDisplay({
    visualVersion: 4,
    selectedDemoVehicle: "SYN-OD-01",
    solo: true,
    focusVehicle: "x",
    particleDisplayScale: 2,
    glowPalette: "violet",
    roadLightingMode: "manual",
  });
  expect(style).toMatchObject({
    particleDisplayScale: 2,
    glowPalette: "violet",
    roadLightingMode: "manual",
  });
  expect(style).not.toHaveProperty("solo");
  expect(style).not.toHaveProperty("selectedDemoVehicle");
});
