import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { PlaybackClock } from "../src/timeline/clock";
import {
  generate,
  DemoDataProvider,
  initialFilter,
} from "../src/providers/DemoDataProvider";
import {
  matches,
  positionAt,
  clipSegment,
  aggregate,
  weightedParticles,
  calculateStats,
  QueryGate,
} from "../src/traffic/engine";
import {
  validatePackage,
  syntheticRecipe,
  toPublicMetric,
  resolveRelease,
} from "../src/datasets/release";
import {
  supplement,
  LegacySegmentAdapter,
  NewGpsCsvAdapter,
  NewGpsSqlServerAdapter,
  type LegacySpeedSource,
  type LegacyOperationSource,
} from "../../tools/source-contracts";
import type { Roads, TripSegment } from "../src/contracts";
import { validateCamera } from "../src/map/camera";
const roads: Roads = JSON.parse(
  readFileSync("public/geo/roads.geojson", "utf8"),
);
const data = generate(roads, 123, 500);
const base: TripSegment = {
  ...data[0],
  start: 0,
  end: 20,
  path: [
    [114, 30],
    [114.01, 30],
  ],
  timestamps: [0, 20],
  event_time: 10,
  region_ids: ["A", "B"],
  energy: "electric",
  vehicle_class: "light",
  operation: "Cruise",
};
it("camera persistence is a bounded allowlist", () => {
  expect(
    validateCamera({
      center: [114.3, 30.6],
      zoom: 15,
      pitch: 50,
      bearing: 20,
      private: "SYNTHETIC",
    }),
  ).toEqual({ center: [114.3, 30.6], zoom: 15, pitch: 50, bearing: 20 });
  expect(
    validateCamera({ center: [0, 0], zoom: 15, pitch: 50, bearing: 0 }),
  ).toBeNull();
});
describe("single playback clock", () => {
  it("pauses, resumes without catching up; deterministic seek position", () => {
    const c = new PlaybackClock();
    c.seek(0);
    c.speed = 1;
    c.play();
    c.tick(1000);
    c.tick(2000);
    expect(c.time).toBe(1);
    c.pause();
    c.tick(10000);
    expect(c.time).toBe(1);
    c.play();
    c.tick(20000);
    c.tick(21000);
    expect(c.time).toBe(2);
    c.seek(10);
    expect(positionAt(base, c.time)).toEqual([114.005, 30]);
    c.seek(10);
    expect(positionAt(base, c.time)).toEqual([114.005, 30]);
  });
  it("loops within range and stops at the half-open endpoint", () => {
    const c = new PlaybackClock();
    c.range(0, 20);
    c.speed = 1;
    c.seek(19);
    c.play();
    c.tick(1000);
    c.tick(3000);
    expect(c.time).toBe(1);
    c.loop = false;
    c.seek(19);
    c.tick(4000);
    c.tick(6000);
    expect(c.playing).toBe(false);
    expect(c.time).toBeLessThan(20);
  });
});
describe("query semantics", () => {
  it("half-open overlapping segments retain anchors and clip", () => {
    expect(matches(base, { ...initialFilter, start: 20, end: 30 })).toBe(false);
    expect(matches(base, { ...initialFilter, start: 10, end: 30 })).toBe(true);
    const clipped = clipSegment(base, 5, 15);
    expect(clipped.timestamps).toEqual([5, 15]);
    expect(clipped.path[0][0]).toBeCloseTo(114.0025);
  });
  it("dimensions intersect; values union; empty selection yields empty", () => {
    expect(
      matches(base, {
        ...initialFilter,
        regions: ["X", "B"],
        energies: ["electric", "fuel"],
      }),
    ).toBe(true);
    expect(matches(base, { ...initialFilter, energies: ["fuel"] })).toBe(false);
    expect(matches(base, { ...initialFilter, operations: [] })).toBe(false);
  });
  it("rejects stale responses", () => {
    const q = new QueryGate();
    const old = q.next(),
      fresh = q.next();
    expect(q.accept(old)).toBe(false);
    expect(q.accept(fresh)).toBe(true);
  });
  it("seed is reproducible and unknown has no acceleration fabricated", () => {
    expect(generate(roads, 123, 500)).toEqual(data);
    expect(data.some((s) => s.operation === "unknown")).toBe(true);
    expect(data.every((s) => s.acceleration_mps2 === null)).toBe(true);
  });
});
describe("aggregation conservation", () => {
  it("preserves weights, remainders and Q<w; directions and category separated", () => {
    const events = Array.from({ length: 27 }, (_, i) => ({
      ...base,
      render_id: `t${i}`,
      edge_id: i < 25 ? "forward" : "reverse",
    }));
    events.push({ ...base, energy: "fuel" });
    const groups = aggregate(events, initialFilter);
    expect(groups.length).toBe(3);
    const particles = weightedParticles(groups, 20);
    expect(particles.map((p) => p.weight).sort((a, b) => a - b)).toEqual([
      1, 2, 5, 20,
    ]);
    expect(particles.reduce((a, p) => a + p.weight, 0)).toBe(28);
    expect(particles.every((p) => p.start < p.end)).toBe(true);
  });
  it("exact multiple adds no zero remainder and display weight cannot change stats", () => {
    const events = Array.from({ length: 20 }, () => base);
    const groups = aggregate(events, initialFilter);
    const before = calculateStats(events, events);
    expect(weightedParticles(groups, 20)).toHaveLength(1);
    weightedParticles(groups, 1);
    expect(calculateStats(events, events)).toEqual(before);
  });
  it("mode filtering occurs before event aggregation; event window is half-open", async () => {
    const p = new DemoDataProvider(roads, []);
    const q = await p.query({ ...initialFilter, operations: ["Idle"] }, "q");
    expect(q.events).toHaveLength(0);
    expect(q.stats.passages.value).toBe(0);
    const all = await p.query({ ...initialFilter, start: 600, end: 1200 }, "b");
    expect(
      all.events.every((s) => s.event_time >= 600 && s.event_time < 1200),
    ).toBe(true);
  });
});
describe("controlled adapters and privacy", () => {
  const speed: LegacySpeedSource = {
    ID: "synthetic-row",
    车架号: "SYN-ONLY",
    起点时间: "synthetic-start",
    终点时间: "synthetic-end",
    起点经度: null,
    起点纬度: null,
    终点经度: null,
    终点纬度: null,
    距离_公里: null,
    时间差_秒: null,
    速度_公里每小时: null,
  };
  const op: LegacyOperationSource = {
    车架号: speed.车架号,
    起点时间: speed.起点时间,
    终点时间: speed.终点时间,
    速度_公里每小时: null,
    速度_米每秒: null,
    加速度_米每平方秒: null,
    运行模式: null,
  };
  it("zero, one, many matches and matched-null are distinct without duplicating base", () => {
    expect(supplement(speed, []).operation_match_status).toBe("unmatched");
    expect(supplement(speed, [op]).operation_match_status).toBe("matched");
    expect(supplement(speed, [op]).operation_mode_raw).toBeNull();
    expect(supplement(speed, [op, op]).operation_match_status).toBe(
      "ambiguous",
    );
    expect(supplement(speed, null).operation_match_status).toBe("not_checked");
    expect(supplement(speed, [op, op]).speed).toBe(speed);
  });
  it("whitelist excludes extra fields and null/suppression remain distinct", () => {
    const dto = toPublicMetric({
      value: null,
      unit: "辆",
      VIN: "SYN-ONLY",
      data_from: "synthetic-source",
    });
    expect(Object.keys(dto)).toEqual(["value", "unit", "status"]);
    expect(dto.value).toBeNull();
    expect(toPublicMetric({ value: null, status: "suppressed" }).status).toBe(
      "suppressed",
    );
  });
  it("layout or URL cannot raise release access; real providers never fall back", async () => {
    expect(resolveRelease("analyst_internal").status).toBe("blocked");
    for (const adapter of [
      new LegacySegmentAdapter(),
      new NewGpsCsvAdapter(),
      new NewGpsSqlServerAdapter(),
    ])
      expect((await adapter.query()).data).toBeNull();
    await expect(
      new DemoDataProvider(roads, []).manifest("real"),
    ).rejects.toThrow("blocked");
  });
  it("only accepts trusted fixed synthetic recipes, never self approved data", () => {
    expect(validatePackage(syntheticRecipe)).toEqual(syntheticRecipe);
    expect(() =>
      validatePackage({ ...syntheticRecipe, approved: true }),
    ).toThrow();
    expect(() => validatePackage({ ...syntheticRecipe, seed: 42 })).toThrow();
    expect(() =>
      validatePackage({ source_kind: "observed", approved: true }),
    ).toThrow();
  });
});
