import { trafficMapStyle, localStyle } from "../src/map/style";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  validateLocalObservations,
  buildLocalObservations,
  isLocalObservation,
} from "../src/datasets/localObservations";
import {
  standardMapping,
  ConfigurationProvider,
  type Configuration,
} from "../src/datasets/configuration";
const points = [0, 10, 90, 100].map((t, i) => ({
  vehicle_token: "REAL-T001",
  observed_at: new Date(
    Date.parse("2025-01-01T00:00:00Z") + t * 1000,
  ).toISOString(),
  t_us: (Date.parse("2025-01-01T00:00:00Z") + t * 1000) * 1000,
  longitude: 114 + i * 0.0001,
  latitude: 30,
  analysis_speed_kmh: 10,
}));
const records = [
  [0, 1],
  [2, 3],
].map(([a, b]) => ({
  vehicle_token: "REAL-T001",
  start: points[a].observed_at,
  end: points[b].observed_at,
  path: [
    [points[a].longitude, 30],
    [points[b].longitude, 30],
  ],
  timestamps: [points[a].observed_at, points[b].observed_at],
  speed: 10,
}));
const text = JSON.stringify({
  format: "wuhan-flow-local-observations-v1",
  origin: "2025-01-01T00:00:00+08:00",
  crs: "unknown",
  observations: points,
  records,
  gaps: [
    {
      vehicle: "REAL-T001",
      from: points[1].observed_at,
      to: points[2].observed_at,
      reason: "sampling_gap",
    },
  ],
});
const options = {
  origin: "2025-01-01T00:00",
  timeUnit: "formatted" as const,
  speedUnit: "kmh" as const,
  crsConfirmed: true,
};
beforeEach(() => vi.stubEnv("VITE_LOCAL_GPS_TEST", "1"));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});
it("requires a loopback digest grant and preserves unknown CRS, point times and gaps", async () => {
  let sent = "";
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url: string, init: RequestInit) => {
      sent = String(init.body);
      const body = JSON.parse(sent);
      return Response.json({
        sha256: body.sha256,
        authorized: true,
        points: 4,
        vehicles: 1,
        crs: "unknown",
      });
    }),
  );
  const { draft, report } = await validateLocalObservations(
    text,
    records,
    standardMapping,
    options,
    new AbortController().signal,
  );
  expect(Object.keys(JSON.parse(sent))).toEqual(["sha256"]);
  expect(report.manifest?.source_kind).toBe("observed");
  expect(report.manifest?.release_profile).toBe("analyst_internal");
  expect(report.segments[1].start - report.segments[0].end).toBe(80);
  const c = buildLocalObservations(draft);
  expect(isLocalObservation(c)).toBe(true);
  expect(isLocalObservation({ ...c })).toBe(false);
  const snapshot = await new ConfigurationProvider(c).query(
    {
      regions: [],
      ...c.manifest.coverage,
      classes: ["unknown"],
      energies: ["unknown"],
      operations: ["unknown"],
    },
    "test",
  );
  expect(snapshot.source_kind).toBe("observed");
  expect(snapshot.events).toHaveLength(0);
  expect(snapshot.segments).toHaveLength(2);
});
it("uses offline map sources without changing the ordinary map style", () => {
  const offline = trafficMapStyle(true);
  expect(offline.sources.basemap).toBeUndefined();
  expect(
    offline.layers.filter((l) => "source" in l && l.source === "basemap"),
  ).toHaveLength(0);
  expect(trafficMapStyle(false)).toBe(localStyle);
  expect(localStyle.sources.basemap).toBeDefined();
});
it("refuses missing authorization and a forged configuration", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response("{}", { status: 403 })),
  );
  await expect(
    validateLocalObservations(
      text,
      records,
      standardMapping,
      options,
      new AbortController().signal,
    ),
  ).rejects.toThrow("未授权");
  expect(
    isLocalObservation({ sourceType: "local_real_gps" } as Configuration),
  ).toBe(false);
});
it("rejects undeclared time encodings before interpreting a local file", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url: string, init: RequestInit) =>
      Response.json({
        sha256: JSON.parse(String(init.body)).sha256,
        authorized: true,
        points: 4,
        vehicles: 1,
        crs: "unknown",
      }),
    ),
  );
  await expect(
    validateLocalObservations(
      text,
      records,
      standardMapping,
      { ...options, timeUnit: "seconds" },
      new AbortController().signal,
    ),
  ).rejects.toThrow("带时区");
  await expect(
    validateLocalObservations(
      text,
      records,
      standardMapping,
      { ...options, speedUnit: "mps" },
      new AbortController().signal,
    ),
  ).rejects.toThrow("km/h");
});
