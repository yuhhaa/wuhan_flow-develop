import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";
import { gzipSync } from "node:zlib";
import type { RegionFeature, Roads, TripSegment } from "../src/contracts";
import type { DemoSchedule, DemoVehicle } from "../src/demo/DemoOdSchedule";
import { defaultDailyInput, type DailyInput } from "../src/simulation/daily";
import { encodeIndex, encodeWindow, windowActivityIndex } from "../src/simulation/prebuiltCodec";
const pinned = vi.hoisted(() => ({ schema: 1, manifests: [] as unknown[] }));
vi.mock("../src/simulation/prebuiltCatalog.json", () => ({ default: pinned }));
import { loadDefaultDemo, replayCacheKey, startWindowReplay, useDemoWindow, ensurePrebuiltDailyPair, deferredReplayPair, useDemoPair, setReplayPairContext, ensurePrebuiltActivityIndex, useDemoIndex, setReplayIndexContext, type PrebuiltManifest } from "../src/simulation/prebuiltReplay";
import { clock } from "../src/timeline/clock";
import { stateAt } from "../src/demo/DemoOdSchedule";
import { REGION_MEMBERSHIP_VERSION } from "../src/map/RegionMembership";
import { DemoOdDataProvider, isGeneratedOd } from '../src/demo/DemoOdDataProvider';
import { configurationFilter } from '../src/datasets/configuration';
import { simulationEmissionSummary } from '../src/simulation/emissionSummary';
import { pairProblem } from '../src/simulation/tripComparison';
import { activateConfiguration, queryCurrent, useApp } from '../src/stores/app';

const regions: RegionFeature[] = [{ type: "Feature", geometry: { type: "Polygon", coordinates: [[[114.1,30.1],[114.2,30.1],[114.2,30.2],[114.1,30.2],[114.1,30.1]]] }, properties: { code: "LT-01", name: "合成测试面", alias: [], type: "测试", source_version: "fixture", verification: "pending", parent_code: "LT-01" } }];
const roads: Roads = { type: "FeatureCollection", features: [] };
const bytes = new Map<string, Uint8Array>();
let fixtureId = 0;
function resource(url: string, value: unknown, gzip = false) {
  const text = Buffer.from(JSON.stringify(value));
  const data = gzip ? gzipSync(text) : text;
  bytes.set(url, data);
  return { url, sha256: createHash("sha256").update(text).digest("hex") };
}
function schedule(scenario: "baseline" | "policy", input: DailyInput): DemoSchedule {
  const segment: TripSegment = { render_id: "fixture-drive", trip_id: "fixture-trip", vehicle_token: "SYN-DAY-0001", edge_id: "fixture-forward", region_ids: [], start: 3500, end: 3700, path: [[114.1,30.1],[114.11,30.11]], timestamps: [3500,3700], energy: "electric", vehicle_class: "light", operation: "Cruise", operation_mode_raw: null, operation_match_status: "not_checked", acceleration_mps2: null, speed: 20, event_time: 3500 };
  const vehicle: DemoVehicle = { id: segment.vehicle_token, seed: input.seed, factor: 1, origin: "origin", destination: "destination", originPosition: segment.path[0], destinationPosition: segment.path[1], originDwell: 3500, destinationDwell: 100, outbound: [], inbound: [], stages: [{ phase: "outbound", start: 3500, end: 3700, tripId: segment.trip_id, segments: [segment] }] };
  return { version: `fixture-${input.date}-${scenario}`, seed: input.seed, coverageEnd: 86400, vehicles: [vehicle], segments: [segment], networkVersion: "fixture-network-v1", sourceSha256: "fixture-source", diagnostics: { arcs: 1, candidateRejections: 0, excluded: [], generationMs: 0 }, daily: { input, scenario, datasetId: "demo_wuhan_daily_v1", demandVersion: `fixture-demand-${input.date}`, demands: [], trips: [], policyVersion: scenario === "policy" ? `fixture-policy-${input.date}` : "baseline-no-green-rule", simulationVersion: "fixture-generator-v1", originMs: Date.parse(`${input.date}T00:00:00+08:00`), validationErrors: [], regionMembershipVersion: REGION_MEMBERSHIP_VERSION } };
}
function installFixture(independentWindows = false) {
  const base = `/demo/fixture-${++fixtureId}`;
  const input = { ...defaultDailyInput, date: "2026-10-18" };
  const scenarios = Object.fromEntries((["baseline", "policy"] as const).map((name) => {
    const full = schedule(name, input);
    const index = encodeIndex(full);
    return [name, { index: resource(`${base}/${name}/index.json.gz`, index, true), windows: Array.from({ length: 24 }, (_, hour) => {
      const window = encodeWindow(full,hour*3600,(hour+1)*3600);
      if (independentWindows) window.activity = windowActivityIndex(index, window);
      return { start: hour*3600, end: (hour+1)*3600, ...resource(`${base}/${name}/${hour}.json.gz`, window,true) };
    }) }];
  })) as PrebuiltManifest["scenarios"];
  const manifest: PrebuiltManifest = { schema: 1, source_kind: "synthetic", independentWindows, input, originMs: Date.parse(`${input.date}T00:00:00+08:00`), simulationVersion: "fixture-generator-v1", networkVersion: "fixture-network-v1", policyVersion: `fixture-policy-${input.date}`, seed: input.seed, fleet: input.fleet, scenarios };
  const entry = resource(`${base}/manifest.json`, manifest);
  pinned.manifests = [{ ...entry, input }];
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    const data = bytes.get(url);
    return data ? new Response(new Uint8Array(data)) : new Response("missing", { status: 404 });
  }));
  return manifest;
}
beforeEach(() => { bytes.clear(); clock.pause(); clock.range(0,86400); clock.seek(0); });
afterEach(() => vi.unstubAllGlobals());

it("rebinds a verified idle index and window to a new synthetic date, isolating other scenarios", async () => {
  const manifest=installFixture(true);
  const opened:string[]=[], terminated=vi.fn();
  let created=0;
  vi.stubGlobal("Worker", class {
    constructor(){created++;}
    terminate=terminated;
    onmessage?: (event: { data: unknown }) => void;
    postMessage({id,command}:{id:number;command:{config:{manifest:{data_version:string}}}}){
      opened.push(command.config.manifest.data_version);
      queueMicrotask(()=>this.onmessage?.({data:{id,value:{bounds:null,coverage:{},energies:[]}}}));
    }
  });
  const start=async(date:string,scenario:"policy"|"baseline")=>{
    const config=await loadDefaultDemo(roads,regions,new AbortController().signal,{...manifest.input,date},{paired:false,scenario});
    setReplayIndexContext(config);
    await ensurePrebuiltActivityIndex(config);
    return config;
  };
  try {
    const old=await start("2026-10-18","policy"),next=await start("2026-10-19","policy");
    expect(created).toBe(1);
    expect(old.odSchedule!.vehicles).toBe(next.odSchedule!.vehicles);
    expect(next.odSchedule!.daily!.originMs-old.odSchedule!.daily!.originMs).toBe(86400000);
    expect(opened[1]).toContain("2026-10-19");
    const other=await start("2026-10-19","baseline");
    expect(created).toBe(2);
    expect(other.odSchedule!.vehicles).not.toBe(next.odSchedule!.vehicles);
    expect(terminated).toHaveBeenCalledOnce();
  } finally { setReplayIndexContext(null); }
});

it("loads verified compressed activity indices and a current window, retaining exact full-day statistics", async () => {
  const manifest = installFixture();
  const config = await loadDefaultDemo(roads, regions, new AbortController().signal, manifest.input, { time: 3560 });
  expect(config.segments).toHaveLength(1);
  expect(config.odSchedule?.vehicles).toHaveLength(1);
  expect(config.dailyPair?.baseline.segments).toHaveLength(1);
  expect(config.dailyPair?.policy.segments).toHaveLength(1);
  expect(vi.mocked(fetch).mock.calls.some(([url]) => String(url).endsWith("/policy/1.json.gz"))).toBe(false);
  expect(stateAt(config.odSchedule!.vehicles[0],3560)?.position[0]).toBeCloseTo(114.103);
});

it("applies only the pinned synthetic template to another date with the correct China time origin and versions", async () => {
  const manifest = installFixture();
  const a = await loadDefaultDemo(roads, regions, new AbortController().signal, manifest.input, { time: 3560 });
  const input = { ...manifest.input, date: "2026-10-24" };
  const b = await loadDefaultDemo(roads, regions, new AbortController().signal, input, { time: 3560 });
  expect(b.manifest.time_origin_ms).toBe(Date.parse("2026-10-24T00:00:00+08:00"));
  expect(b.manifest.data_version).toContain("2026-10-24");
  expect(b.dailyPair?.rules[0].effectiveFrom).toBe("2026-10-24");
  expect(b.dailyPair?.input.date).toBe("2026-10-24");
  expect(b.segments).toBe(a.segments);
  expect(stateAt(b.odSchedule!.vehicles[0],3560)?.position).toEqual(stateAt(a.odSchedule!.vehicles[0],3560)?.position);
  expect(replayCacheKey(manifest,input)).not.toBe(replayCacheKey(manifest,manifest.input));
});

it("changes animation windows without changing the clock or global activity identity and cleans the subscription", async () => {
  const manifest = installFixture();
  const config = await loadDefaultDemo(roads, regions, new AbortController().signal, manifest.input, { time: 3560 });
  clock.seek(3560);
  const dispose = startWindowReplay(config);
  await vi.waitFor(() => expect(useDemoWindow.getState().status).toBe("ready"));
  expect(useDemoWindow.getState().start).toBe(0);
  const before = stateAt(useDemoWindow.getState().schedule!.vehicles[0],3599)!;
  clock.seek(3601);
  await vi.waitFor(() => expect(useDemoWindow.getState()).toMatchObject({ status: "ready", start: 3600 }));
  const after = stateAt(useDemoWindow.getState().schedule!.vehicles[0],3601)!;
  expect(after.id).toBe(before.id);
  expect(after.position[0]-before.position[0]).toBeCloseTo(0.0001);
  expect(clock.time).toBe(3601);
  expect(useDemoWindow.getState().schedule!.segments.every((segment)=>config.segments.includes(segment))).toBe(true);
  dispose();
  clock.seek(7201);
  expect(useDemoWindow.getState().start).toBe(3600);
});

it("late window responses cannot replace the latest seek, including the final five minutes", async () => {
  const manifest = installFixture();
  const config = await loadDefaultDemo(roads, regions, new AbortController().signal, manifest.input);
  const ordinary = vi.mocked(fetch).getMockImplementation()!;
  let respond!: (response: Response) => void;
  const delayed = manifest.scenarios.policy.windows[1].url;
  vi.mocked(fetch).mockImplementation((...args: Parameters<typeof fetch>) => String(args[0]) === delayed
    ? new Promise<Response>((resolve) => { respond = resolve; })
    : ordinary(...args));
  const dispose = startWindowReplay(config);
  await vi.waitFor(() => expect(useDemoWindow.getState().status).toBe("ready"));
  clock.seek(3601);
  clock.seek(86390);
  await vi.waitFor(() => expect(useDemoWindow.getState()).toMatchObject({ status: "ready", start: 82800, end: 86400 }));
  respond(new Response(new Uint8Array(bytes.get(delayed)!)));
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(useDemoWindow.getState()).toMatchObject({ status: "ready", start: 82800, end: 86400 });
  expect(clock.time).toBe(86390);
  dispose();
});

it("keeps the next window off the startup path and warms it before a playing clock crosses the boundary", async () => {
  const manifest = installFixture(true);
  const config = await loadDefaultDemo(roads, regions, new AbortController().signal, manifest.input);
  const nextUrl = manifest.scenarios.policy.windows[1].url;
  const nextReads = () => vi.mocked(fetch).mock.calls.filter(([url]) => url === nextUrl).length;
  const stop = startWindowReplay(config);
  try {
    expect(nextReads()).toBe(0);
    clock.seek(3540);
    expect(nextReads()).toBe(0);
    clock.play();
    await vi.waitFor(() => expect(nextReads()).toBe(1));
    clock.seek(3610);
    await vi.waitFor(() => expect(useDemoWindow.getState()).toMatchObject({start:3600,status:"ready"}));
    expect(nextReads()).toBe(1);
  } finally {
    clock.pause();
    stop();
  }
});

it("starts with policy alone and loads an actual comparable baseline once on explicit demand", async () => {
  const manifest=installFixture();
  const config=await loadDefaultDemo(roads,regions,new AbortController().signal,{...manifest.input,date:'2026-10-24'},{paired:false});
  expect(config.dailyPair).toBeUndefined();
  expect(config.odSchedule?.daily?.input.date).toBe('2026-10-24');
  expect(deferredReplayPair(config)).toBe(true);
  expect(vi.mocked(fetch).mock.calls.some(([url])=>String(url).includes('/baseline/'))).toBe(false);
  const snapshot=await new DemoOdDataProvider(config).query(configurationFilter(config),'lazy-policy-only');
  expect(simulationEmissionSummary(snapshot,config.manifest)).toMatchObject({status:'loading',baseline_value:null,scenario_value:null,baseline_id:'not_loaded'});
  const first=ensurePrebuiltDailyPair(config),second=ensurePrebuiltDailyPair(config);
  expect(useDemoPair.getState()).toMatchObject({configId:config.id,status:'loading'});
  const [a,b]=await Promise.all([first,second]);
  expect(a).toBe(b);
  expect(config.dailyPair).toBe(a);
  expect(a.baseline.daily?.input.date).toBe('2026-10-24');
  expect(a.policy.networkVersion).toBe(a.baseline.networkVersion);
  expect(useDemoPair.getState().status).toBe('ready');
  expect(pairProblem(a,config.manifest.time_origin_ms)).toBe("");
  expect(pairProblem(a,config.manifest.time_origin_ms + 86400000)).toContain("日期");
  expect(simulationEmissionSummary({...snapshot,filter:{...snapshot.filter,energies:[]}},config.manifest,a)).toMatchObject({
    status:"empty",baseline_value:null,scenario_value:null,
  });
  expect(vi.mocked(fetch).mock.calls.filter(([url])=>String(url).endsWith('/baseline/index.json.gz'))).toHaveLength(1);
  expect(deferredReplayPair(config)).toBe(true);
  const nextDate=await loadDefaultDemo(roads,regions,new AbortController().signal,{...manifest.input,date:'2026-10-25'},{paired:false});
  setReplayPairContext(nextDate);
  expect(useDemoPair.getState()).toMatchObject({configId:nextDate.id,status:'not_loaded',pair:undefined});
});

it("a failed on-demand baseline leaves the current policy usable and supports an honest retry", async () => {
  const manifest=installFixture();
  const config=await loadDefaultDemo(roads,regions,new AbortController().signal,manifest.input,{paired:false});
  const ordinary=vi.mocked(fetch).getMockImplementation()!;
  vi.mocked(fetch).mockImplementation((...args:Parameters<typeof fetch>)=>String(args[0]).includes('/baseline/')?Promise.resolve(new Response('unavailable',{status:503})):ordinary(...args));
  await expect(ensurePrebuiltDailyPair(config)).rejects.toThrow('503');
  expect(config.dailyPair).toBeUndefined();
  expect(config.segments).toHaveLength(1);
  expect(useDemoPair.getState().status).toBe('failed');
  vi.mocked(fetch).mockImplementation(ordinary);
  await expect(ensurePrebuiltDailyPair(config)).resolves.toHaveProperty('baseline');
});

it("a late baseline failure cannot mark a replacement with the same configuration ID as failed", async () => {
  const manifest = installFixture();
  const load = () => loadDefaultDemo(roads,regions,new AbortController().signal,manifest.input,{paired:false});
  const first = await load(), replacement = await load();
  expect(first.id).toBe(replacement.id);
  const ordinary=vi.mocked(fetch).getMockImplementation()!;
  let fail!:()=>void;
  vi.mocked(fetch).mockImplementation((...args:Parameters<typeof fetch>)=>String(args[0]).includes('/baseline/')
    ? new Promise<Response>(resolve=>{fail=()=>resolve(new Response('unavailable',{status:503}));})
    : ordinary(...args));
  const late=ensurePrebuiltDailyPair(first);
  await vi.waitFor(()=>expect(fail).toBeTypeOf("function"));
  setReplayPairContext(replacement);
  fail();
  await expect(late).rejects.toThrow("503");
  expect(useDemoPair.getState()).toMatchObject({config:replacement,status:"not_loaded",error:""});
});

it("activates and animates a standalone window before the full index, leaving all business metrics pending", async () => {
  const manifest = installFixture(true);
  const ordinary = vi.mocked(fetch).getMockImplementation()!;
  let finishIndex!: (response: Response) => void;
  vi.mocked(fetch).mockImplementation((...args: Parameters<typeof fetch>) => String(args[0]) === manifest.scenarios.policy.index.url
    ? new Promise<Response>(resolve => { finishIndex = resolve; }) : ordinary(...args));
  const config = await loadDefaultDemo(roads, regions, new AbortController().signal, manifest.input, { time: 3560, paired: false });
  expect(vi.mocked(fetch).mock.calls.some(([url]) => String(url).includes('/index.'))).toBe(false);
  expect(config.activityIndexReady).toBe(false);
  expect(config.segments).toEqual([]);
  expect(isGeneratedOd(config)).toBe(true);
  expect(stateAt(config.odSchedule!.vehicles[0],3560)?.position[0]).toBeCloseTo(114.103);
  expect(configurationFilter(config).energies).toEqual(['electric','fuel','unknown']);
  await activateConfiguration(config, { filter: { ...configurationFilter(config), regions: ['LT-01'] } });
  setReplayIndexContext(config);
  expect(useApp.getState().active).toBe(config);
  expect(useApp.getState().snapshot).toMatchObject({ status: 'partial', activity_index_status: 'loading', selection_state: 'index_loading' });
  expect(useApp.getState().worldSnapshot?.segments).toEqual([]);
  for (const metric of ['vehicles','trips','segments','passages','meanSpeed'] as const)
    expect(useApp.getState().snapshot!.stats[metric]).toMatchObject({ value: null, status: 'loading' });
  clock.seek(3560);
  clock.play();
  const dispose = startWindowReplay(config);
  await vi.waitFor(() => expect(useDemoWindow.getState().status).toBe('ready'));
  expect(stateAt(useDemoWindow.getState().schedule!.vehicles[0],3560)?.position[0]).toBeCloseTo(114.103);
  await vi.waitFor(() => expect(finishIndex).toBeTypeOf('function'));
  finishIndex(new Response(new Uint8Array(bytes.get(manifest.scenarios.policy.index.url)!)));
  await vi.waitFor(() => expect(useDemoIndex.getState()).toMatchObject({ config, status: 'ready' }));
  expect(config.activityIndexReady).toBe(true);
  expect(config.segments).toHaveLength(1);
  await queryCurrent();
  expect(useApp.getState().snapshot?.activity_index_status).toBe('ready');
  expect(useApp.getState().worldSnapshot?.stats.vehicles.value).toBe(1);
  expect(useApp.getState().active).toBe(config);
  expect(clock.time).toBe(3560);
  expect(clock.playing).toBe(true);
  expect(isGeneratedOd(config)).toBe(true);
  dispose();
});

it("independent window playback remains usable after a failed full index and a retry updates only its own configuration", async () => {
  const manifest = installFixture(true);
  const ordinary = vi.mocked(fetch).getMockImplementation()!;
  vi.mocked(fetch).mockImplementation((...args: Parameters<typeof fetch>) => String(args[0]) === manifest.scenarios.policy.index.url
    ? Promise.resolve(new Response('temporarily unavailable', { status: 503 })) : ordinary(...args));
  const config = await loadDefaultDemo(roads, regions, new AbortController().signal, manifest.input, { time: 3560, paired: false });
  setReplayIndexContext(config);
  await expect(ensurePrebuiltActivityIndex(config)).rejects.toThrow('503');
  const pending = await new DemoOdDataProvider(config).query(configurationFilter(config), 'index-failed');
  expect(pending).toMatchObject({ status: 'partial', activity_index_status: 'failed', selection_state: 'index_failed' });
  expect(pending.stats.vehicles).toMatchObject({ value: null, status: 'error' });
  expect(stateAt(config.odSchedule!.vehicles[0],3560)).not.toBeNull();
  vi.mocked(fetch).mockImplementation(ordinary);
  const currentDate = await loadDefaultDemo(roads, regions, new AbortController().signal, { ...manifest.input, date: '2026-10-24' }, { time: 3560, paired: false });
  setReplayIndexContext(currentDate);
  await ensurePrebuiltActivityIndex(currentDate);
  const currentSegments = currentDate.segments;
  await ensurePrebuiltActivityIndex(config);
  expect(useDemoIndex.getState()).toMatchObject({ config: currentDate, status: 'ready', error: '' });
  expect(currentDate.segments).toBe(currentSegments);
  expect(currentDate.manifest.time_origin_ms).toBe(Date.parse('2026-10-24T00:00:00+08:00'));
  expect(currentDate.odSchedule?.daily?.input.date).toBe('2026-10-24');
});

it("a late full-index result for an older date cannot overwrite a newer active index context", async () => {
  const oldManifest = installFixture(true);
  const oldFetch = vi.mocked(fetch).getMockImplementation()!;
  let finishOld!: (response: Response) => void;
  vi.mocked(fetch).mockImplementation((...args: Parameters<typeof fetch>) => String(args[0]) === oldManifest.scenarios.policy.index.url
    ? new Promise<Response>(resolve => { finishOld = resolve; }) : oldFetch(...args));
  const old = await loadDefaultDemo(roads, regions, new AbortController().signal, oldManifest.input, { paired: false });
  setReplayIndexContext(old);
  const oldTask = ensurePrebuiltActivityIndex(old);
  await vi.waitFor(() => expect(finishOld).toBeTypeOf('function'));
  const nextManifest = installFixture(true);
  const next = await loadDefaultDemo(roads, regions, new AbortController().signal, { ...nextManifest.input, date: '2026-10-24' }, { paired: false });
  setReplayIndexContext(next);
  await ensurePrebuiltActivityIndex(next);
  const revision = useDemoIndex.getState().revision;
  finishOld(new Response(new Uint8Array(bytes.get(oldManifest.scenarios.policy.index.url)!)));
  await oldTask;
  expect(useDemoIndex.getState()).toMatchObject({ config: next, configId: next.id, status: 'ready', revision });
  expect(next.odSchedule?.daily?.input.date).toBe('2026-10-24');
});
