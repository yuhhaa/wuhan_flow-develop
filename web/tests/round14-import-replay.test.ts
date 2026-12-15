import fs from "node:fs";
import { it, expect, afterEach, vi } from "vitest";
import {
  normalizePoints,
  pointDefaults,
  suggestPoints,
} from "../src/datasets/pointRows";
import {
  parseTabular,
  parseInstant,
  suggestMapping,
} from "../src/datasets/tabular";
import {
  buildLocalObservations,
  validateLocalObservations,
} from "../src/datasets/localObservations";
import { standardMapping } from "../src/datasets/configuration";
import { activateConfiguration, queryCurrent, useApp } from "../src/stores/app";
import { useSaved } from "../src/datasets/saved";
import { positionAt } from "../src/traffic/engine";
import { clock } from "../src/timeline/clock";

// Only the registered three-vehicle synthetic example. No private file dependencies.
const csv = fs.readFileSync("public/packages/sample-points.csv", "utf8");
const rows = parseTabular(csv, "test.csv");
const map = suggestPoints(rows[0]);
const options = { ...pointDefaults(rows, map), crsConfirmed: true };
const signal = new AbortController().signal;
const make = (text = csv, fields = map) =>
  validateLocalObservations(
    text,
    rows,
    standardMapping,
    options,
    signal,
    fields,
  );
const normalize = (data = rows) => normalizePoints(data, map, options, signal);
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it("keeps a stable ID per file and mapping, anonymizes and orders three mixed rates across midnight", async () => {
  const a = buildLocalObservations((await make()).draft);
  const b = buildLocalObservations((await make()).draft);
  const c = buildLocalObservations(
    (await make(csv, { ...map, heading: "" })).draft,
  );
  expect(a.id).toBe(b.id);
  expect(a.id).not.toBe(c.id);
  expect(a.manifest.source_kind).toBe("synthetic");
  expect(a.manifest.coverage).toEqual({ start: 86390, end: 86540 });
  expect(a.segments).toHaveLength(6);
  expect(a.localObservations?.observations).toHaveLength(10);
  expect(a.localObservations?.gaps).toHaveLength(1);
  expect(JSON.stringify(a)).not.toContain("TEST-A");
  expect(
    a.segments.filter((s) => s.start <= 86392 && s.end > 86392),
  ).toHaveLength(3);
  expect(positionAt(a.segments[0], 86395)[0]).toBeCloseTo(114.2935, 6);
  expect(a.segments.some((s) => s.start < 86470 && s.end > 86470)).toBe(false);
  expect(a.localObservations?.observations[0].heading).toBe(90);
});
it("binds the shared clock, filter, snapshot and session to the selected batch", async () => {
  const a = buildLocalObservations((await make()).draft);
  const b = buildLocalObservations(
    (await make(csv, { ...map, heading: "" })).draft,
  );
  expect(useSaved.getState().save(a)).toBe(true);
  expect(useSaved.getState().save(a)).toBe(false);
  await activateConfiguration(a);
  expect(clock.time).toBe(86390);
  expect(clock.loop).toBe(false);
  const ids = a.segments.slice(0, 2).map((s) => s.vehicle_token);
  for (const subset of [ids, ids.slice(0, 1)]) {
    useApp.getState().setFilter({ vehicleTokens: subset });
    await queryCurrent();
    expect(useApp.getState().worldSnapshot?.stats.vehicles.value).toBe(
      subset.length,
    );
    expect(useApp.getState().worldSnapshot?.events).toHaveLength(0);
  }
  useApp.setState({ followToken: ids[0] });
  clock.seek(86405);
  clock.play();
  await expect(activateConfiguration({ ...b })).rejects.toThrow();
  expect(useApp.getState().active).toBe(a);
  expect(clock.playing).toBe(true);
  expect(clock.time).toBe(86405);
  await activateConfiguration(b);
  expect(useApp.getState().followToken).toBeUndefined();
  expect(useApp.getState().filter.vehicleTokens).toBeUndefined();
  expect(useApp.getState().worldSnapshot?.dataset_id).toBe(
    b.manifest.dataset_id,
  );
  expect(clock.playing).toBe(false);
  useSaved.getState().remove(a.id);
  expect(useSaved.getState().entries).toHaveLength(0);
});
it("checks vehicle_id aliases and manual remapping without modifying source records", async () => {
  const mixed = [rows[2], rows[0], rows[5]].map((r) => ({
    ...r,
    custom: r.vehicle_id,
  }));
  expect(suggestMapping(mixed).vehicle_token).toBe("vehicle_id");
  const before = JSON.stringify(mixed);
  expect(pointDefaults(mixed, map).origin).toBe(options.origin);
  const result = await normalizePoints(
    mixed,
    { ...map, vehicle_token: "custom" },
    options,
    signal,
  );
  expect(result.quality).toContain("倒序 1");
  expect(result.records).toHaveLength(2);
  expect(JSON.stringify(mixed)).toBe(before);
});
it("accepts explicit UTC, Unix seconds and milliseconds, preserves nulls and converts m/s", async () => {
  const a = parseInstant("2026-09-22T16:00:00Z");
  expect(a).toBe(parseInstant("2026-09-23T00:00:00+08:00"));
  for (const timeUnit of [
    "epoch_seconds",
    "epoch_milliseconds",
    "milliseconds",
    "seconds",
  ] as const) {
    const data = [0, 1].map((i) => ({
      ...rows[0],
      timestamp:
        ((timeUnit.startsWith("epoch") ? a : 0) + 1000 * i) /
        (timeUnit.endsWith("milliseconds") ? 1 : 1000),
      speed: i ? "" : "10",
    }));
    const result = await normalizePoints(
      data,
      map,
      { ...options, timeUnit, speedUnit: "mps" },
      signal,
    );
    expect(result.observations.map((p) => p.analysis_speed_kmh)).toEqual([
      36,
      null,
    ]);
  }
});
it.each([
  ["vehicle_id", ""],
  ["longitude", ""],
  ["latitude", "91"],
  ["longitude", "191"],
  ["heading", "360"],
  ["speed", "-5"],
  ["crs", "GCJ-02"],
  ["timestamp", "2026-09-22T00:00:00"],
  ["timestamp", "2026-09-22T12:00:00+18:00"],
  ["timestamp", "2026-02-30T12:00:00Z"],
])("rejects %s = %s", async (key, value) => {
  await expect(normalize([{ ...rows[0], [key]: value }])).rejects.toThrow();
});
it("blocks empty input, wrong mappings, wrapper CRS conflicts and duplicate instants", async () => {
  expect(() => parseTabular("", "x.csv")).toThrow();
  expect(() =>
    parseTabular('{"crs":"GCJ-02","records":[]}', "x.json"),
  ).toThrow();
  await expect(
    normalizePoints(rows, { ...map, longitude: map.latitude }, options, signal),
  ).rejects.toThrow();
  await expect(normalize([rows[0], rows[0]])).rejects.toThrow(/重复/);
});
it("splits implausible displacement even with plausible speed and leaves the next segment intact", async () => {
  const result = await normalize([
    { ...rows[0], longitude: 115 },
    rows[2],
    rows[5],
  ]);
  expect(result.gaps[0].reason).toBe("异常跳点");
  expect(result.records).toHaveLength(1);
});
it("does not grant arbitrary CSV, handle superseded jobs or publish private records", async () => {
  vi.stubEnv("VITE_LOCAL_GPS_TEST", "");
  await expect(make(csv + "\n")).rejects.toThrow();
  await expect(
    validateLocalObservations(
      csv,
      rows,
      standardMapping,
      options,
      AbortSignal.abort(),
      map,
    ),
  ).rejects.toMatchObject({ name: "AbortError" });
  vi.stubEnv("VITE_LOCAL_GPS_TEST", "1");
  const fetchMock = vi.fn(async (_url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body));
    expect(Object.keys(body)).toEqual(["sha256"]);
    return Response.json({
      authorized: true,
      sha256: body.sha256,
      points: 10,
      vehicles: 3,
      crs: "EPSG:4326",
    });
  });
  vi.stubGlobal("fetch", fetchMock);
  const json = JSON.stringify(rows);
  const { draft } = await validateLocalObservations(
    json,
    rows,
    standardMapping,
    options,
    signal,
    map,
    "points.json",
  );
  expect(buildLocalObservations(draft).manifest.source_kind).toBe("observed");
  expect(fetchMock).toHaveBeenCalledOnce();
});
