import { describe, it, expect } from "vitest";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import type { Roads, QuerySnapshot, TripSegment } from "../src/contracts";
import { manifest, initialFilter } from "../src/providers/DemoDataProvider";
import {
  calculateStats,
  aggregate,
  volumeFlows,
  weightedParticles,
} from "../src/traffic/engine";
import {
  buildRoadActivity,
  roadBucketValues,
} from "../src/traffic/roadActivity";
import {
  demoEmissionSummary,
  pathKm,
} from "../src/emissions/DemoEmissionProvider";
import {
  pairedValues,
  formatMass,
  summaryMatches,
} from "../src/emissions/summary";
const roads: Roads = JSON.parse(
  readFileSync("public/geo/roads.geojson", "utf8"),
);
const road = roads.features.find((r) => r.geometry.coordinates.length > 2)!;
const base: TripSegment = {
  render_id: "test-event-1",
  vehicle_token: "SYN-test",
  edge_id: road.properties.edge_id + "-forward",
  region_ids: [],
  start: 0,
  end: 100,
  path: road.geometry.coordinates.slice(0, 2),
  timestamps: [0, 100],
  energy: "electric",
  vehicle_class: "light",
  operation: "Cruise",
  operation_mode_raw: "Cruise",
  operation_match_status: "not_checked",
  acceleration_mps2: null,
  speed: 30,
  event_time: 50,
};
function snapshot(
  segments: TripSegment[],
  patch: Partial<QuerySnapshot> = {},
): QuerySnapshot {
  return {
    query_id: "q-test",
    dataset_id: manifest.dataset_id,
    data_version: manifest.data_version,
    source_kind: "synthetic",
    release_profile: "public_demo",
    geometry_method: manifest.geometry_method,
    time_method: manifest.time_method,
    time_origin_ms: manifest.time_origin_ms,
    timezone: manifest.timezone,
    coverage: manifest.coverage,
    region_version: "r1",
    warnings: [],
    filter: structuredClone(initialFilter),
    segments,
    events: segments.filter((s) => s.event_time >= 0),
    stats: calculateStats(segments, segments),
    status: "ready",
    ...patch,
  };
}
describe("road activity from complete query", () => {
  it("deduplicates geometry and events; opposite directions stay separate", () => {
    const reverse = {
      ...base,
      render_id: "test-reverse",
      edge_id: road.properties.edge_id + "-reverse",
      path: [...base.path].reverse(),
    };
    const s = snapshot([base, { ...base, render_id: "test-2" }, reverse]);
    s.events.push(base);
    const a = buildRoadActivity(s, roads);
    expect(a.geometry.features).toHaveLength(1);
    expect(a.buckets.get(0)?.get(base.edge_id)).toBe(2);
    expect(a.buckets.get(0)?.get(reverse.edge_id)).toBe(1);
    expect(a.maximum).toBe(2);
    expect(roadBucketValues(a, 50)).toEqual([2]);
    expect(roadBucketValues(a, 350)).toEqual([0]);
    expect(buildRoadActivity(s, roads)).toBe(a);
  });
  it("clips a crossing segment to query window, rather than lighting a whole way", () => {
    const s = snapshot([base], {
      filter: { ...initialFilter, start: 25, end: 75 },
    });
    const a = buildRoadActivity(s, roads);
    expect(a.geometry.features).toHaveLength(1);
    const actual = a.geometry.features[0].geometry.coordinates;
    expect(pathKm(actual)).toBeCloseTo(pathKm(base.path) / 2, 5);
    expect(actual).not.toEqual(base.path);
  });
  it("union removes overlapping partial strokes, zero buckets retain structural geometry", () => {
    const s = snapshot(
      [
        base,
        {
          ...base,
          render_id: "test-partial",
          start: 50,
          end: 150,
          timestamps: [50, 150],
          event_time: 100,
        },
      ],
      { filter: { ...initialFilter, start: 25, end: 125 } },
    );
    const a = buildRoadActivity(s, roads);
    expect(a.geometry.features).toHaveLength(1);
    expect(roadBucketValues(a, 400)).toEqual([0]);
  });
  it("verified query geometry exists even with no passage event in any bucket", () => {
    const a = buildRoadActivity(snapshot([base], { events: [] }), roads);
    expect(a.geometry.features).toHaveLength(1);
    expect(a.maximum).toBe(0);
    expect(a.buckets.size).toBe(0);
    expect(roadBucketValues(a, 50)).toEqual([0]);
  });
  it("does not fabricate a road for unverified geometry or empty areas", () => {
    const a = buildRoadActivity(
      snapshot([
        {
          ...base,
          path: [
            [114, 30],
            [114.5, 31],
          ],
        },
      ]),
      roads,
    );
    expect(a.geometry.features).toHaveLength(0);
    expect(a.skipped).toBe(1);
    expect(
      buildRoadActivity(snapshot([]), roads).geometry.features,
    ).toHaveLength(0);
  });
  it("volume drawing combines categories only after filtering, conserving weights", () => {
    const list = Array.from({ length: 7 }, (_, i) => ({
      ...base,
      render_id: `test-${i}`,
      energy: i % 2 ? ("fuel" as const) : ("electric" as const),
    }));
    const flows = aggregate(list, initialFilter),
      merged = volumeFlows(flows);
    expect(merged).toHaveLength(1);
    expect(merged[0].count).toBe(7);
    for (const w of [1, 5, 20])
      expect(
        weightedParticles(merged, w).reduce((sum, p) => sum + p.weight, 0),
      ).toBe(7);
  });
});
describe("independent synthetic emission adapter", () => {
  it("uses unique query-clipped activity; electric assumption explicit; settings absent", () => {
    const s = snapshot([base, base], {
      filter: { ...initialFilter, start: 25, end: 75 },
    });
    const r = demoEmissionSummary(s, manifest);
    expect(r.baseline_value).toBeCloseTo((pathKm(base.path) / 2) * 0.24, 5);
    expect(r.scenario_value).toBe(0);
    expect(r.coverage.included_segments).toBe(1);
    expect(demoEmissionSummary(s, manifest)).toEqual(r);
    expect(summaryMatches(r, s)).toBe(true);
  });
  it("unknown is excluded and disclosed, never assigned zero", () => {
    const s = snapshot([
      base,
      { ...base, render_id: "test-unknown", energy: "unknown" },
    ]);
    const r = demoEmissionSummary(s, manifest);
    expect(r.status).toBe("partial");
    expect(r.coverage.included_km / r.coverage.total_km).toBeCloseTo(0.5);
    const unknown = demoEmissionSummary(
      snapshot([{ ...base, energy: "unknown" }]),
      manifest,
    );
    expect(unknown.baseline_value).toBeNull();
    expect(unknown.status).toBe("empty");
  });
  it("rejects real sources, mismatched datasets, versions and unavailable spatial coverage", () => {
    const s = snapshot([base]);
    for (const m of [
      { ...manifest, source_kind: "observed" as const },
      { ...manifest, dataset_id: "other" },
      { ...manifest, data_version: "other" },
    ])
      expect(demoEmissionSummary(s, m).baseline_value).toBeNull();
    s.stats.vehicles.value = null;
    expect(demoEmissionSummary(s, manifest).baseline_value).toBeNull();
    expect(
      summaryMatches(
        demoEmissionSummary(snapshot([base]), manifest),
        snapshot([base], { query_id: "new" }),
      ),
    ).toBe(false);
    expect(
      summaryMatches(
        {
          ...demoEmissionSummary(snapshot([base]), manifest),
          scope_mode: "report_summary",
          query_id: null,
        },
        snapshot([base]),
      ),
    ).toBe(false);
  });
  it("handles reductions, increases, actual zero, null and zero baseline", () => {
    expect(pairedValues(100, 70)).toMatchObject({
      difference: 30,
      percent: 30,
    });
    expect(pairedValues(100, 130)).toMatchObject({
      difference: -30,
      percent: -30,
      label: "较基准增加",
    });
    expect(pairedValues(100, 100)).toMatchObject({ difference: 0, percent: 0 });
    expect(pairedValues(0, 10)).toMatchObject({
      difference: -10,
      percent: null,
    });
    expect(pairedValues(null, 10).difference).toBeNull();
    expect(pairedValues(0, 0)).toMatchObject({ difference: 0, percent: null });
    expect(demoEmissionSummary(snapshot([]), manifest).baseline_value).toBe(0);
  });
  it("rejects region, time and filter mismatches, and carries partial coverage", () => {
    const s = snapshot([base], {
      status: "partial",
      warnings: ["仅统计已覆盖部分"],
    });
    const r = demoEmissionSummary(s, manifest);
    expect(r.status).toBe("partial");
    expect(r.warnings).toContain("仅统计已覆盖部分");
    expect(summaryMatches(r, { ...s, region_version: "other" })).toBe(false);
    expect(
      summaryMatches(r, { ...s, filter: { ...s.filter, start: 50 } }),
    ).toBe(false);
    expect(
      summaryMatches(r, { ...s, filter: { ...s.filter, energies: ["fuel"] } }),
    ).toBe(false);
  });
  it("converts kilograms to tonnes exactly and retains raw precision", () => {
    expect(formatMass(1250)).toEqual({ text: "1.25", unit: "t" });
    expect(formatMass(-1250)).toEqual({ text: "1.25", unit: "t" });
    expect(formatMass(null)).toEqual({ text: "—", unit: "kg" });
    expect(formatMass(0)).toEqual({ text: "0.0", unit: "kg" });
  });
  it("records reproducible A/B demo samples from full registered packages", () => {
    const samples = [];
    for (const name of ["A", "B"]) {
      const p = JSON.parse(
        readFileSync(`public/packages/sample-${name}.json`, "utf8"),
      );
      const s = snapshot(p.segments, {
        dataset_id: p.manifest.dataset_id,
        data_version: p.manifest.data_version,
        time_origin_ms: p.manifest.time_origin_ms,
        coverage: p.manifest.coverage,
        filter: { ...initialFilter, ...p.manifest.coverage },
      });
      const r = demoEmissionSummary(s, p.manifest);
      expect(r.baseline_value).toBeGreaterThan(r.scenario_value!);
      samples.push({ sample: name, ...r });
    }
    mkdirSync("../docs/samples", { recursive: true });
    writeFileSync(
      "../docs/samples/demo-emission-results.json",
      JSON.stringify(samples, null, 2),
    );
  });
});
