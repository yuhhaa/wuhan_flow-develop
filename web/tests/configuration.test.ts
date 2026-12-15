import { beforeAll, afterEach, describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import {
  validateDraft,
  validateStructure,
  standardMapping,
  buildConfiguration,
  ConfigurationProvider,
  configurationFilter,
  matchAttributes,
  parseRegions,
  type Draft,
  type Configuration,
} from "../src/datasets/configuration";
import { assignRegions, boundsOf, labelPolicy } from "../src/map/geography";
import { activateConfiguration, queryCurrent, useApp } from "../src/stores/app";
import { clock } from "../src/timeline/clock";
import {
  aggregate,
  weightedParticles,
  positionAt,
} from "../src/traffic/engine";
import type { QuerySnapshot, RegionFeature } from "../src/contracts";
const read = (f: string) => readFileSync("public/" + f, "utf8");
const regions = JSON.parse(read("geo/regions.geojson"))
  .features as RegionFeature[];
function draft(key = "B"): Draft {
  return {
    revision: 1,
    text: read(`packages/sample-${key}.json`),
    filename: "sample.json",
    mapping: { ...standardMapping },
    report: null,
    regions: null,
    regionVersion: "research-20260922",
    attributes: null,
    attributeVersion: "embedded",
  };
}
let a: Configuration, b: Configuration;
beforeAll(async () => {
  const x = draft("T"),
    y = draft("B");
  x.report = await validateDraft(x);
  y.report = await validateDraft(y);
  a = buildConfiguration(x, regions);
  b = buildConfiguration(y, regions);
  vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => {} });
});
afterEach(() => vi.restoreAllMocks());
describe("verified synthetic configurations", () => {
  it("A/B differ in fleet, time, classes; statistics recomputed from segments", async () => {
    const p = new ConfigurationProvider(b),
      s = await p.query(configurationFilter(b), "b");
    expect(s.stats.vehicles.value).toBe(800);
    expect(s.segments.length).toBe(7200);
    expect(s.time_origin_ms).not.toBe(a.manifest.time_origin_ms);
    expect(b.manifest.coverage.end).toBe(1800);
    expect(configurationFilter(b).classes.sort()).toEqual([
      "heavy",
      "light",
      "medium",
      "unknown",
    ]);
    expect(
      b.segments.some((s) =>
        a.segments.some((t) => t.vehicle_token === s.vehicle_token),
      ),
    ).toBe(false);
  });
  it("unknown file cannot self-approve or inject remote resources", async () => {
    const d = draft();
    d.text = JSON.stringify({
      synthetic: true,
      approved: true,
      url: "https://invalid.example",
      segments: [],
    });
    const r = await validateDraft(d);
    expect(r.issues[0].message).toContain("未登记");
    expect(r.segments).toEqual([]);
  });
  it("structural validation locates missing fields, invalid times, coordinates, lengths and duplicates without raw rows", async () => {
    const d = draft("T"),
      data = JSON.parse(d.text);
    data.segments = data.segments.slice(0, 6);
    delete data.segments[0].vehicle_token;
    data.segments[1].end = -1;
    data.segments[2].path[0] = [300, 100];
    data.segments[3].timestamps.pop();
    data.segments[4].timestamps[1] = data.segments[4].timestamps[0];
    data.segments[5] = data.segments[0];
    d.text = JSON.stringify(data);
    const r = await validateStructure(d);
    expect(r.invalid).toBe(6);
    expect(r.issues.some((i) => i.message.includes("重复"))).toBe(true);
    expect(r.digest).toBe("");
    expect(() => buildConfiguration({ ...d, report: r }, regions)).toThrow();
    expect(JSON.stringify(r.issues)).not.toContain('path":[');
  });
  it("mapping revision invalidates report, wrong required mapping blocks, optional omissions remain unknown", async () => {
    const d = draft("T");
    d.report = await validateDraft(d);
    d.revision++;
    expect(() => buildConfiguration(d, regions)).toThrow("校验");
    d.mapping.vehicle_token = "start";
    expect((await validateDraft(d)).invalid).toBe(600);
    d.mapping = {
      ...standardMapping,
      energy: "",
      vehicle_class: "",
      operation: "",
    };
    const r = await validateDraft(d);
    expect(
      r.segments.every(
        (s) =>
          s.energy === "unknown" &&
          s.vehicle_class === "unknown" &&
          s.operation === "unknown",
      ),
    ).toBe(true);
  });
  it("cancelled validation never returns a usable report", async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(validateDraft(draft(), controller.signal)).rejects.toThrow();
  });
  it("client DTO drops all fields outside allowlist", async () => {
    const d = draft("T"),
      json = JSON.parse(d.text);
    json.segments[0].untrusted_private_field = "SYNTHETIC-SENTINEL";
    d.text = JSON.stringify(json);
    const r = await validateStructure(d);
    expect(JSON.stringify(r.segments)).not.toContain("SYNTHETIC-SENTINEL");
    expect(r.segments[0].acceleration_mps2).toBeNull();
    expect(r.segments[0].operation_match_status).toBe("not_checked");
  });
  it("partial attributes preserve unknown and vehicle cardinality; conflicting duplicates block", () => {
    const rows = JSON.parse(read("packages/attributes-B-partial.json")).rows;
    const r = matchAttributes(b.segments, rows);
    expect(r.matched).toBe(600);
    expect(r.unmatched).toBe(200);
    expect(r.segments.length).toBe(7200);
    expect(r.classCoverage).toBe(0.75);
    expect(r.segments.some((s) => s.vehicle_class === "unknown")).toBe(true);
    expect(matchAttributes(b.segments, [...rows, ...rows]).matched).toBe(600);
    expect(
      matchAttributes(
        b.segments,
        JSON.parse(read("packages/attributes-B-conflict.json")).rows,
      ).conflicts,
    ).toBe(1);
  });
  it("attribute conflict is included in current draft validation", async () => {
    const d = draft();
    d.attributes = JSON.parse(read("packages/attributes-B-conflict.json")).rows;
    d.report = await validateDraft(d);
    expect(
      d.report.issues.some(
        (i) => i.path === "attributes" && i.severity === "error",
      ),
    ).toBe(true);
    expect(() => buildConfiguration(d, regions)).toThrow();
  });
  it("region parser flattens collections, retains parent ids, rejects invalid geometry and name conflicts", () => {
    const make = (geometry: unknown) =>
      JSON.stringify({
        type: "FeatureCollection",
        features: [
          {
            type: "Feature",
            properties: { code: "test", name: "合成参考边界" },
            geometry,
          },
        ],
      });
    const parsed = parseRegions(
      make({
        type: "GeometryCollection",
        geometries: [
          { type: "Point", coordinates: [114.3, 30.6] },
          {
            type: "LineString",
            coordinates: [
              [114.3, 30.6],
              [114.31, 30.61],
            ],
          },
        ],
      }),
    );
    expect(parsed).toHaveLength(2);
    expect(parsed.every((r) => r.properties.parent_code === "test")).toBe(true);
    expect(() =>
      parseRegions(make({ type: "Point", coordinates: [500, 30] })),
    ).toThrow("坐标");
    expect(() =>
      parseRegions(
        make({
          type: "Polygon",
          coordinates: [
            [
              [114, 30],
              [115, 30],
              [114, 31],
            ],
          ],
        }),
      ),
    ).toThrow("闭合");
    const data = JSON.parse(make({ type: "Point", coordinates: [114, 30] }));
    data.features.push({
      ...data.features[0],
      properties: { code: "test", name: "冲突名称" },
    });
    expect(() => parseRegions(JSON.stringify(data))).toThrow("不同名称");
  });
  it("polygon crossing matches even when both endpoints outside; points cannot create traffic statistics", async () => {
    const region = parseRegions(
      JSON.stringify({
        type: "FeatureCollection",
        features: [
          {
            type: "Feature",
            properties: { code: "cross", name: "测试多边形" },
            geometry: {
              type: "Polygon",
              coordinates: [
                [
                  [114, 30],
                  [114.1, 30],
                  [114.1, 30.1],
                  [114, 30.1],
                  [114, 30],
                ],
              ],
            },
          },
        ],
      }),
    );
    const s = {
      ...a.segments[0],
      path: [
        [113.9, 30.05],
        [114.2, 30.05],
      ],
      region_ids: [],
    };
    expect(assignRegions([s], region)[0].region_ids).toEqual(["cross"]);
    const p = new ConfigurationProvider(b);
    const outside = await p.query(
      { ...configurationFilter(b), regions: ["not-covered"] },
      "empty",
    );
    expect(outside.segments).toEqual([]);
    expect(outside.stats.vehicles.value).toBeNull();
  });
  it("display ratio changes weighted drawing, never full query totals; replay is deterministic", async () => {
    const p = new ConfigurationProvider(b),
      s = await p.query(configurationFilter(b), "q"),
      flows = aggregate(s.events, s.filter);
    for (const weight of [1, 5, 10, 20]) {
      expect(
        weightedParticles(flows, weight).reduce((n, p) => n + p.weight, 0),
      ).toBe(s.events.length);
    }
    expect(s.stats.vehicles.value).toBe(800);
    expect(positionAt(s.segments[0], s.segments[0].start + 1)).toEqual(
      positionAt(s.segments[0], s.segments[0].start + 1),
    );
  });
  it("activation is atomic, paused, preserves display settings and rolls back errors", async () => {
    await activateConfiguration(a);
    useApp.setState({
      style: { ...useApp.getState().style, weight: 20, trail: 7 },
    });
    clock.play();
    await activateConfiguration(b);
    const state = useApp.getState();
    expect(state.manifest.dataset_id).toBe(b.manifest.dataset_id);
    expect(state.snapshot?.dataset_id).toBe(b.manifest.dataset_id);
    expect(state.filter.end).toBe(1800);
    expect(clock.playing).toBe(false);
    expect(clock.time).toBe(750);
    expect(state.style.trail).toBe(7);
    await expect(
      activateConfiguration({ ...a, segments: [] }),
    ).rejects.toThrow();
    expect(useApp.getState().active).toBe(b);
    expect(useApp.getState().snapshot).toBe(state.snapshot);
  });
  it("late query cannot replace the newly activated configuration", async () => {
    await activateConfiguration(a);
    const old = useApp.getState().provider!;
    let resolve!: (s: QuerySnapshot) => void;
    vi.spyOn(old, "query").mockImplementation(
      () =>
        new Promise((r) => {
          resolve = r;
        }),
    );
    const pending = queryCurrent();
    await activateConfiguration(b);
    resolve({
      ...useApp.getState().snapshot!,
      dataset_id: a.manifest.dataset_id,
    });
    await pending;
    expect(useApp.getState().snapshot?.dataset_id).toBe(b.manifest.dataset_id);
  });
  it('selection changes only analysis, preserves full-network snapshot and replay time', async()=>{
    await activateConfiguration(a);
    const before=useApp.getState().worldSnapshot;
    clock.seek(400);
    useApp.getState().setFilter({regions:['not-covered']});
    await queryCurrent();
    expect(useApp.getState().snapshot?.selection_state).toBe('no_coverage');
    expect(useApp.getState().worldSnapshot).toBe(before);
    expect(useApp.getState().worldSnapshot?.segments.length).toBe(a.segments.length);
    expect(clock.time).toBe(400);
    expect(useApp.getState().active).toBe(a);
  });
  it("invalid bbox coordinates excluded, tiny finite extents preserved; scale policy centralized", () => {
    expect(
      boundsOf([
        [NaN, 1],
        [114, 30],
        [114.01, 30.01],
      ]),
    ).toEqual([114, 30, 114.01, 30.01]);
    expect(boundsOf([[Infinity, 0]])).toBeNull();
    expect(labelPolicy.detailZoom).toBeGreaterThan(labelPolicy.mainRoadZoom);
  });
});
