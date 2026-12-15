import { beforeEach, afterEach, expect, it, vi } from "vitest";
import fs from "node:fs";
import type { RegionFeature, Roads } from "../src/contracts";
import type { Configuration } from "../src/datasets/configuration";
import type { DemoSchedule } from "../src/demo/DemoOdSchedule";
const generate = vi.hoisted(() => vi.fn());
vi.mock("../src/simulation/prebuiltReplay", () => ({
  loadDefaultDemo: generate,
  selectPrebuiltScenario: vi.fn(async () => null),
  ensurePrebuiltDailyPair: vi.fn(async (config:Configuration)=>config.dailyPair),
  deferredReplayPair: vi.fn(()=>false),
}));
import { odConfiguration } from "../src/demo/DemoOdDataProvider";
import { activateConfiguration, useApp } from "../src/stores/app";
import {
  defaultDailyInput,
  dailyRules,
  type DailyInput,
} from "../src/simulation/daily";
import {
  cancelReplayDate,
  requestReplayDate,
  restoreDailyInput,
  useReplayDate,
  useSimulation,
} from "../src/simulation/store";
import { clock } from "../src/timeline/clock";
import { deferredReplayPair } from '../src/simulation/prebuiltReplay';

const regions: RegionFeature[] = JSON.parse(
  fs.readFileSync("public/geo/regions.geojson", "utf8"),
).features;
const segments = JSON.parse(
  fs.readFileSync("public/packages/sample-T.json", "utf8"),
).segments.slice(0, 1);
const roads: Roads = { type: "FeatureCollection", features: [] };
function config(date: string): Configuration {
  const input: DailyInput = { ...defaultDailyInput, date };
  const make = (scenario: "baseline" | "policy"): DemoSchedule => ({
    version: `fixture-${date}-${scenario}`,
    seed: input.seed,
    coverageEnd: 86400,
    vehicles: [],
    segments,
    networkVersion: "fixture-directed-v1",
    sourceSha256: "synthetic-fixture",
    diagnostics: {
      arcs: 1,
      candidateRejections: 0,
      excluded: [],
      generationMs: 0,
    },
    daily: {
      input,
      scenario,
      datasetId: "demo_wuhan_daily_v1",
      demandVersion: `fixture-${date}`,
      demands: [],
      trips: [],
      policyVersion: `fixture-policy-${date}`,
      simulationVersion: "fixture-v1",
      originMs: Date.parse(`${date}T00:00:00+08:00`),
      validationErrors: [],
    },
  });
  const pair = {
    baseline: make("baseline"),
    policy: make("policy"),
    input,
    rules: dailyRules(regions, input),
  };
  const result = odConfiguration(pair.policy, regions);
  result.dailyPair = pair;
  return result;
}
const requests: {
  input: DailyInput;
  resolve: (value: Configuration) => void;
  reject: (reason: Error) => void;
  signal: AbortSignal;
}[] = [];
beforeEach(async () => {
  cancelReplayDate();
  vi.clearAllMocks();
  requests.length = 0;
  vi.stubGlobal("localStorage", {
    getItem: vi.fn(() => null),
    setItem: vi.fn(),
  });
  useReplayDate.setState({ pendingDate: null, status: "idle", error: "" });
  useApp.setState({ roads, referenceRegions: regions });
  await activateConfiguration(config("2026-10-18"));
  generate.mockImplementation(
    (
      _roads: Roads,
      _regions: RegionFeature[],
      signal: AbortSignal,
      input: DailyInput,
    ) =>
      new Promise<Configuration>((resolve, reject) =>
        requests.push({ input, signal, resolve, reject }),
      ),
  );
});
afterEach(() => vi.restoreAllMocks());

it("accepts rapid A/B/C selections immediately and commits only C even when A/B finish late", async () => {
  const old = useApp.getState().active;
  const a = requestReplayDate("2026-10-19"),
    b = requestReplayDate("2026-10-24"),
    c = requestReplayDate("2026-10-18");
  expect(useReplayDate.getState().pendingDate).toBe("2026-10-18");
  expect(useReplayDate.getState().status).toBe("loading");
  expect(useApp.getState().active).toBe(old);
  expect(requests.map((r) => r.signal.aborted)).toEqual([true, true, false]);
  requests[2].resolve(config("2026-10-18"));
  await c;
  const current = useApp.getState();
  requests[0].resolve(config("2026-10-19"));
  requests[1].resolve(config("2026-10-24"));
  await Promise.all([a, b]);
  expect(useApp.getState().active).toBe(current.active);
  expect(useApp.getState().snapshot).toBe(current.snapshot);
  expect(useReplayDate.getState().status).toBe("idle");
});

it("old failures and finally handlers cannot clear the latest loading date", async () => {
  const a = requestReplayDate("2026-10-19"),
    b = requestReplayDate("2026-10-24");
  requests[0].reject(Error("late worker failure"));
  await a;
  expect(useReplayDate.getState()).toMatchObject({
    pendingDate: "2026-10-24",
    status: "loading",
    error: "",
  });
  requests[1].resolve(config("2026-10-24"));
  await b;
  expect(useApp.getState().active?.dailyPair?.input.date).toBe("2026-10-24");
});

it("a failed date keeps the old snapshot and allows retry without resetting region, range, display or camera", async () => {
  useApp.setState((s) => ({
    filter: { ...s.filter, regions: ["LT-01"], start: 3600, end: 86400 },
    drawer: "settings",
    focusCode: "LT-01",
    focusVersion: 99,
  }));
  const before = useApp.getState();
  clock.play();
  const failed = requestReplayDate("2026-10-19");
  expect(clock.playing).toBe(false);
  requests[0].reject(Error("worker unavailable"));
  await failed;
  expect(useApp.getState().snapshot).toBe(before.snapshot);
  expect(useReplayDate.getState()).toMatchObject({
    pendingDate: "2026-10-19",
    status: "failed",
    error: "worker unavailable",
  });
  const retry = requestReplayDate("2026-10-19");
  requests[1].resolve(config("2026-10-19"));
  await retry;
  const after = useApp.getState();
  expect(after.filter).toEqual(before.filter);
  expect(after.focusVersion).toBe(99);
  expect(after.drawer).toBe("settings");
  expect(after.style).toBe(before.style);
  expect(after.options.start).toBe(0);
  expect(after.options.end).toBe(86400);
  expect(clock.time).toBe(3600);
  expect(clock.playing).toBe(false);
  expect(after.snapshot?.filter).toEqual(after.filter);
  expect(after.snapshot?.time_origin_ms).toBe(
    Date.parse("2026-10-19T00:00:00+08:00"),
  );
  expect(after.manifest.time_origin_ms).toBe(after.snapshot?.time_origin_ms);
  expect(after.active?.dailyPair?.rules[0].effectiveFrom).toBe("2026-10-19");
});

it("explicit cancellation preserves the active date and blocks an ignored Worker abort", async () => {
  const old = useApp.getState().active;
  const request = requestReplayDate("2026-10-24");
  cancelReplayDate();
  expect(requests[0].signal.aborted).toBe(true);
  requests[0].resolve(config("2026-10-24"));
  await request;
  expect(useReplayDate.getState().status).toBe("cancelled");
  expect(useApp.getState().active).toBe(old);
  const retry = requestReplayDate("2026-10-19");
  requests[1].resolve(config("2026-10-19"));
  await retry;
  expect(useApp.getState().active?.dailyPair?.input.date).toBe("2026-10-19");
});

it("date activation cancellation also guards the asynchronous Provider query commit", async () => {
  const candidate = config("2026-10-24"),
    controller = new AbortController();
  const old = useApp.getState().active;
  const activation = activateConfiguration(candidate, {
    signal: controller.signal,
    preserveView: true,
  });
  controller.abort();
  await expect(activation).rejects.toMatchObject({ name: "AbortError" });
  expect(useApp.getState().active).toBe(old);
});

it("changing the dataset during generation cannot be overwritten by the old date job", async () => {
  const request = requestReplayDate("2026-10-24");
  const replacement = config("2026-10-19");
  await activateConfiguration(replacement);
  requests[0].resolve(config("2026-10-24"));
  await request;
  expect(useApp.getState().active).toBe(replacement);
  expect(useReplayDate.getState().status).toBe("failed");
});

it("invalid dates never reach the generator and persisted metadata must be synthetic and valid", async () => {
  await requestReplayDate("2026-02-30");
  expect(generate).not.toHaveBeenCalled();
  expect(useReplayDate.getState().status).toBe("failed");
  vi.mocked(localStorage.getItem).mockReturnValue(
    JSON.stringify({
      schema: 1,
      source_kind: "observed",
      input: { ...defaultDailyInput, date: "2026-10-24" },
    }),
  );
  expect(restoreDailyInput().date).toBe(defaultDailyInput.date);
  vi.mocked(localStorage.getItem).mockReturnValue(
    JSON.stringify({
      schema: 1,
      source_kind: "synthetic",
      input: { ...defaultDailyInput, date: "2026-02-30" },
    }),
  );
  expect(restoreDailyInput().date).toBe(defaultDailyInput.date);
  vi.mocked(localStorage.getItem).mockReturnValue(
    JSON.stringify({
      schema: 1,
      source_kind: "synthetic",
      input: { ...defaultDailyInput, date: "2026-10-24" },
    }),
  );
  expect(restoreDailyInput().date).toBe("2026-10-24");
});

it("five successful changes preserve the active demand parameters and do not reuse the scenario form draft", async () => {
  useSimulation.setState({
    input: { ...defaultDailyInput, fleet: 960, seed: 1 },
  });
  const dates = [
    "2026-10-19",
    "2026-10-24",
    "2026-10-18",
    "2026-10-19",
    "2026-10-18",
  ];
  for (const [i, date] of dates.entries()) {
    const request = requestReplayDate(date);
    expect(requests[i].input).toEqual({ ...defaultDailyInput, date });
    requests[i].resolve(config(date));
    await request;
    expect(useReplayDate.getState()).toMatchObject({
      status: "idle",
      pendingDate: null,
    });
    expect(useApp.getState().active?.dailyPair?.input.date).toBe(date);
    expect(clock.time).toBe(0);
    expect(clock.end).toBe(86400);
  }
});

it("changing the day of a baseline replay keeps its baseline scenario", async () => {
  const initial = config("2026-10-18"),
    baseline = odConfiguration(initial.dailyPair!.baseline, regions);
  baseline.dailyPair = initial.dailyPair;
  await activateConfiguration(baseline);
  const request = requestReplayDate("2026-10-19");
  const next = config("2026-10-19");
  const selected = odConfiguration(next.dailyPair!.baseline, regions);
  selected.dailyPair = next.dailyPair;
  requests[0].resolve(selected);
  await request;
  expect(useApp.getState().active?.odSchedule?.daily?.scenario).toBe(
    "baseline",
  );
  expect(useApp.getState().manifest.data_version).toBe(
    "fixture-2026-10-19-baseline",
  );
});

it("a prebuilt date can activate before the independent road overlay download completes", async () => {
  useApp.setState({ roads: null });
  const request = requestReplayDate("2026-10-24");
  expect(requests).toHaveLength(1);
  requests[0].resolve(config("2026-10-24"));
  await request;
  expect(useApp.getState().active?.dailyPair?.input.date).toBe("2026-10-24");
  expect(useReplayDate.getState().status).toBe("idle");
});

it("date changes preserve deferred baseline loading and read the active policy input without a pair", async () => {
  const active=useApp.getState().active!;
  active.dailyPair=undefined;
  vi.mocked(deferredReplayPair).mockReturnValueOnce(true);
  const request=requestReplayDate('2026-10-24');
  expect(generate.mock.calls[0][4]).toMatchObject({paired:false,scenario:'policy'});
  requests[0].resolve(config('2026-10-24'));
  await request;
  expect(useReplayDate.getState().status).toBe('idle');
});
