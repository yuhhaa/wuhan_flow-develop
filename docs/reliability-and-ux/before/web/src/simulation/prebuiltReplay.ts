import { create } from "zustand";
import { useEffect } from "react";
import type { RegionFeature, Roads } from "../contracts";
import type { Configuration } from "../datasets/configuration";
import { odConfiguration } from "../demo/DemoOdDataProvider";
import type { DemoSchedule } from "../demo/DemoOdSchedule";
import { generateContinuousDemo } from "../demo/generateContinuousDemo";
import { clock } from "../timeline/clock";
import { dailyRules, defaultDailyInput, validateInput, type DailyInput, type DailyPair } from "./daily";
import { DemoResourceCache } from "./resourceCache";
import { decodeIndex, decodeWindow, decodeIndependentWindow, type CompactIndex, type CompactWindow } from "./prebuiltCodec";
import catalog from "./prebuiltCatalog.json";

type Scenario = "baseline" | "policy";
interface Resource { url: string; sha256: string }
interface WindowResource extends Resource { start: number; end: number }
interface CatalogEntry extends Resource { input: Omit<DailyInput, "date"> }
interface PrebuiltCatalog { schema: 1; manifests?: CatalogEntry[]; manifest?: Resource }
export interface PrebuiltManifest {
  schema: 1;
  source_kind: "synthetic";
  input: DailyInput;
  originMs: number;
  simulationVersion: string;
  networkVersion: string;
  policyVersion: string;
  seed: number;
  fleet: number;
  independentWindows?: boolean;
  windowActivityVersion?: string;
  scenarios: Record<Scenario, { index: Resource; windows: WindowResource[] }>;
}
interface ReplaySession {
  manifest: PrebuiltManifest;
  input: DailyInput;
  indices: Partial<Record<Scenario, DemoSchedule>>;
  scenario: Scenario;
  deferredPair: boolean;
  windows: Map<string, DemoSchedule>;
}
const resources = new DemoResourceCache(10, 64 * 1024 * 1024);
const sessions = new WeakMap<Configuration, ReplaySession>();
const decodedIndices = new Map<string, DemoSchedule>();
async function readIndex(manifest: PrebuiltManifest, scenario: Scenario, signal?: AbortSignal) {
  const resource = manifest.scenarios[scenario].index;
  const key = `${resource.url}#${resource.sha256}`;
  let schedule = decodedIndices.get(key);
  if (!schedule) {
    const packed = await resources.json<CompactIndex>(resource.url, resource.sha256, signal);
    if (packed.scope?.kind === "window") throw Error("回放窗口不能作为完整统计索引");
    schedule = decodedIndices.get(key) || decodeIndex(packed);
    decodedIndices.set(key, schedule);
    resources.drop(resource.url, resource.sha256);
    while (decodedIndices.size > 2) decodedIndices.delete(decodedIndices.keys().next().value!);
  }
  if (schedule.networkVersion !== manifest.networkVersion || schedule.daily?.scenario !== scenario || schedule.coverageEnd !== 86400 || schedule.daily.simulationVersion !== manifest.simulationVersion || schedule.daily.originMs !== manifest.originMs || (["date","fleet","seed","policyStart","policyEnd","restriction"] as const).some(key=>schedule.daily!.input[key]!==manifest.input[key]))
    throw Error("全天活动索引与清单版本不一致");
  return schedule;
}
interface IndexState {
  config: Configuration | null;
  configId: string | null;
  status: "idle" | "loading" | "ready" | "failed";
  error: string;
  revision: number;
}
export const useDemoIndex = create<IndexState>(() => ({ config: null, configId: null, status: "idle", error: "", revision: 0 }));
const activityTasks = new WeakMap<Configuration, Promise<DemoSchedule>>();
/** The active object is the authority; matching a date/version string alone
 * cannot let an older activation publish its status over a newer one. */
export function setReplayIndexContext(config?: Configuration | null) {
  const current = config || null;
  if (useDemoIndex.getState().config !== current)
    useDemoIndex.setState(state => ({
      config: current, configId: current?.id || null,
      status: !current ? "idle" : current.activityIndexReady !== false ? "ready" : current.activityIndexError ? "failed" : "loading",
      error: current?.activityIndexError || "", revision: state.revision + 1,
    }));
}
function publishIndex(config: Configuration, status: IndexState["status"], error = "") {
  if (useDemoIndex.getState().config === config)
    useDemoIndex.setState(state => ({ status, error, revision: state.revision + 1 }));
}
/** Only this full, hash-verified index can replace business-query activity.
 * Keep the certified configuration object: its publication WeakSet identity
 * and the independent replay schedule must survive the background read. */
export function ensurePrebuiltActivityIndex(config: Configuration): Promise<DemoSchedule> {
  const pending = activityTasks.get(config);
  if (pending) return pending;
  const session = sessions.get(config);
  if (!session) return Promise.reject(Error("当前数据没有完整统计索引资源"));
  const available = session.indices[session.scenario];
  if (available && config.activityIndexReady !== false) return Promise.resolve(available);
  config.activityIndexError = undefined;
  publishIndex(config, "loading");
  const promise = Promise.resolve(available || readIndex(session.manifest, session.scenario)).then(schedule => {
    session.indices[session.scenario] = schedule;
    config.segments = schedule.segments;
    config.activityIndexReady = true;
    config.activityIndexError = undefined;
    publishIndex(config, "ready");
    return schedule;
  }).catch(error => {
    config.activityIndexError = error instanceof Error ? error.message : "完整统计索引读取失败";
    publishIndex(config, "failed", config.activityIndexError);
    throw error;
  }).finally(() => activityTasks.delete(config));
  activityTasks.set(config, promise);
  return promise;
}
function deferActivityIndex(config: Configuration) {
  // Yield a paint opportunity to the page and basemap before parsing the large
  // optional day index. Playback does not wait for this task.
  setTimeout(() => { void ensurePrebuiltActivityIndex(config).catch(() => {}); }, 200);
}
function makePair(session: ReplaySession, regions: RegionFeature[]): DailyPair {
  if (!session.indices.baseline || !session.indices.policy) throw Error("配对活动尚未加载完成");
  return { baseline: redateSyntheticSchedule(session.indices.baseline,session.input), policy: redateSyntheticSchedule(session.indices.policy,session.input), input: {...session.input}, rules: dailyRules(regions,session.input) };
}
interface PairState { configId: string | null; status: "not_loaded" | "loading" | "ready" | "failed"; error: string; pair?: DailyPair }
export const useDemoPair = create<PairState>(()=>({configId:null,status:"not_loaded",error:""}));
const pairTasks = new WeakMap<Configuration, Promise<DailyPair>>();
export function deferredReplayPair(config?: Configuration | null) { return config ? sessions.get(config)?.deferredPair === true : false; }
export function setReplayPairContext(config?: Configuration | null) {
  const id=config?.id||null;
  if(useDemoPair.getState().configId!==id)
    useDemoPair.setState({configId:id,status:config?.dailyPair?'ready':'not_loaded',error:'',pair:config?.dailyPair});
}
export function useReplayPair(config?: Configuration | null) {
  const state=useDemoPair();
  useEffect(()=>setReplayPairContext(config),[config]);
  return { pair:config?.dailyPair, status:config?.dailyPair ? "ready" as const : state.configId===config?.id ? state.status : "not_loaded" as const, error:state.configId===config?.id ? state.error : "", supported:!!config?.odSchedule?.daily };
}
/** The baseline is an explicit on-demand asset. A missing pair is never a
 * baseline of zero and never falls back to a different legacy estimate. */
export async function ensurePrebuiltDailyPair(config: Configuration): Promise<DailyPair> {
  if (config.dailyPair) return config.dailyPair;
  const pending=pairTasks.get(config); if(pending)return pending;
  const session=sessions.get(config); if(!session)throw Error("当前数据没有可加载的配对情景");
  useDemoPair.setState({configId:config.id,status:"loading",error:"",pair:undefined});
  const promise=Promise.all([ensurePrebuiltActivityIndex(config), ...(["baseline","policy"] as const).map(async scenario=>{
    if(!session.indices[scenario])session.indices[scenario]=await readIndex(session.manifest,scenario);
  })]).then(()=>{
    const pair=makePair(session,config.regions); config.dailyPair=pair;
    if(useDemoPair.getState().configId===config.id)useDemoPair.setState({status:"ready",pair,error:""});
    return pair;
  }).catch(error=>{
    if(useDemoPair.getState().configId===config.id)useDemoPair.setState({status:"failed",error:error instanceof Error?error.message:"配对活动读取失败"});
    throw error;
  }).finally(()=>pairTasks.delete(config));
  pairTasks.set(config,promise); return promise;
}
// Date is part of the decoded-world identity; policy/road/generator versions
// are separate from the source asset URL, which can safely share immutable bytes.
export function replayCacheKey(manifest: PrebuiltManifest, input: DailyInput) {
  return JSON.stringify([input.date, input.seed, input.fleet, input.policyStart, input.policyEnd, input.restriction, manifest.networkVersion, manifest.policyVersion, manifest.simulationVersion]);
}
export function matchesPrebuiltInput(manifest: PrebuiltManifest, input: DailyInput) {
  return (["fleet", "seed", "policyStart", "policyEnd", "restriction"] as const)
    .every((key) => manifest.input[key] === input[key]);
}
function assertManifest(manifest: PrebuiltManifest) {
  if (manifest.schema !== 1 || manifest.source_kind !== "synthetic")
    throw Error("预生成资源不是已登记的合成演示包");
  validateInput(manifest.input);
  if (manifest.originMs !== Date.parse(`${manifest.input.date}T00:00:00+08:00`) || manifest.seed !== manifest.input.seed || manifest.fleet !== manifest.input.fleet)
    throw Error("预生成资源时间原点或输入版本不一致");
  for (const scenario of ["baseline", "policy"] as const) {
    const entries = manifest.scenarios?.[scenario]?.windows;
    if (!entries?.length || entries[0].start !== 0 || entries.at(-1)!.end !== 86400 || entries.some((item, i) => item.start >= item.end || (i > 0 && entries[i - 1].end !== item.start)))
      throw Error("预生成回放窗口未完整覆盖自然日");
  }
}
/** Synthetic demand is specified in local relative seconds with no weekday
 * model. Applying its fixed seed/template to another synthetic date is explicit;
 * observed records never enter this loader or receive a shifted timestamp. */
export function redateSyntheticSchedule(schedule: DemoSchedule, input: DailyInput): DemoSchedule {
  const original = schedule.daily;
  if (!original || original.datasetId !== "demo_wuhan_daily_v1" || original.validationErrors.length)
    throw Error("缺少已校验的全天合成活动元数据");
  const redate = (value: string) => value.replaceAll(original.input.date, input.date);
  return {
    ...schedule,
    version: redate(schedule.version),
    daily: {
      ...original,
      input: { ...input },
      originMs: Date.parse(`${input.date}T00:00:00+08:00`),
      policyVersion: redate(original.policyVersion),
      demandVersion: redate(original.demandVersion),
    },
  };
}
function windowFor(session: ReplaySession, time: number) {
  return session.manifest.scenarios[session.scenario].windows.find((item) => time >= item.start && time < item.end)
    || session.manifest.scenarios[session.scenario].windows.at(-1)!;
}
async function loadWindow(session: ReplaySession, item: WindowResource, signal?: AbortSignal, preloaded?: CompactWindow) {
  const key = `${replayCacheKey(session.manifest, session.input)}|${session.scenario}|${item.start}`;
  const cached = session.windows.get(key);
  if (cached) {
    session.windows.delete(key);
    session.windows.set(key, cached);
    return cached;
  }
  const data = preloaded || await resources.json<CompactWindow>(item.url, item.sha256, signal);
  if (data.start !== item.start || data.end !== item.end) throw Error("回放窗口时间范围与清单不一致");
  const schedule = redateSyntheticSchedule(session.manifest.independentWindows
    ? decodeIndependentWindow(data)
    : decodeWindow(data, session.indices[session.scenario] ||= await readIndex(session.manifest,session.scenario,signal)), session.input);
  if (schedule.networkVersion !== session.manifest.networkVersion || schedule.daily?.scenario !== session.scenario)
    throw Error("回放窗口与路网或情景版本不一致");
  session.windows.set(key, schedule);
  while (session.windows.size > 3) session.windows.delete(session.windows.keys().next().value!);
  return schedule;
}

/** Load the maintained pre-generated package first. Custom simulator inputs use
 * the existing finite Worker instead of silently changing the requested demand. */
export async function loadDefaultDemo(
  roads: Roads,
  regions: RegionFeature[],
  signal: AbortSignal,
  input: DailyInput = defaultDailyInput,
  options: { time?: number; scenario?: Scenario; paired?: boolean } = {},
): Promise<Configuration> {
  validateInput(input);
  const known = catalog as PrebuiltCatalog;
  const selected = known.manifests?.find((entry) => (["fleet", "seed", "policyStart", "policyEnd", "restriction"] as const).every((key) => entry.input[key] === input[key])) || known.manifest;
  const manifest = selected ? await resources.json<PrebuiltManifest>(selected.url, selected.sha256, signal) : null;
  if (manifest) assertManifest(manifest);
  if (!manifest || !matchesPrebuiltInput(manifest, input)) {
    // Daily Worker loads and validates its directed citywide road asset itself.
    // Do not download the same large road geometry again on the main thread.
    return generateContinuousDemo(roads, regions, signal, input);
  }
  const scenario = options.scenario || "policy";
  const indices: ReplaySession["indices"] = {};
  const session: ReplaySession = { manifest, input: { ...input }, indices, scenario, deferredPair: options.paired===false, windows: new Map() };
  const initialWindow=windowFor(session,options.time??0);
  const windowFirst = manifest.independentWindows === true && options.paired === false;
  const [,initialData]=await Promise.all([
    windowFirst ? undefined : Promise.all((options.paired === false ? [scenario] : ["baseline","policy"] as const).map(async name=>{indices[name]=await readIndex(manifest,name,signal);})),
    resources.json<CompactWindow>(initialWindow.url,initialWindow.sha256,signal),
  ]);
  if (signal.aborted) throw new DOMException("日期加载已取消", "AbortError");
  const schedule = await loadWindow(session, initialWindow, signal, initialData);
  if (signal.aborted) throw new DOMException("日期加载已取消", "AbortError");
  const config = odConfiguration(schedule, regions);
  // The provider queries the full-day immutable activity index. Rendering reads
  // only the window schedule; changing windows cannot change business totals.
  config.activityIndexReady = !windowFirst;
  config.segments = windowFirst ? [] : session.indices[scenario]!.segments;
  if(options.paired!==false)config.dailyPair=makePair(session,regions);
  sessions.set(config, session);
  if (windowFirst) deferActivityIndex(config);
  return config;
}

export async function selectPrebuiltScenario(config: Configuration, scenario: Scenario, regions: RegionFeature[], signal: AbortSignal, time = clock.time) {
  const previous = sessions.get(config);
  if (!previous) return null;
  const session: ReplaySession = { ...previous, scenario, windows: new Map() };
  const schedule = await loadWindow(session, windowFor(session, time), signal);
  const next = odConfiguration(schedule, regions);
  next.activityIndexReady = !!session.indices[scenario];
  next.segments = session.indices[scenario]?.segments || [];
  next.dailyPair = config.dailyPair;
  sessions.set(next, session);
  if (!next.activityIndexReady) deferActivityIndex(next);
  return next;
}

interface WindowState {
  configId: string | null;
  schedule: DemoSchedule | null;
  start: number;
  end: number;
  status: "idle" | "loading" | "ready" | "failed";
  error: string;
}
export const useDemoWindow = create<WindowState>(() => ({ configId: null, schedule: null, start: 0, end: 0, status: "idle", error: "" }));
/** Read-only development sampling; this has no customer-facing panel. */
export function replayResourceDiagnostics(config?: Configuration | null) {
  return {
    immutableResources: resources.size,
    estimatedResourceBytes: resources.bytes,
    immutableResourceLimit: 10,
    immutableResourceByteLimit: 64 * 1024 * 1024,
    decodedIndices: decodedIndices.size,
    decodedIndexLimit: 2,
    decodedWindows: config ? sessions.get(config)?.windows.size || 0 : 0,
    decodedWindowLimit: 3,
  };
}
/** Exactly one subscription per active configuration. This never changes the
 * simulation clock, selected region, query or business totals. */
export function startWindowReplay(config: Configuration) {
  const session = sessions.get(config);
  if (!session) {
    useDemoWindow.setState({ configId: config.id, schedule: config.odSchedule || null, start: 0, end: 86400, status: "ready", error: "" });
    return () => {};
  }
  let disposed = false, revision = 0, currentStart = -1;
  let request: AbortController | null = null;
  const prefetchTasks=new Map<string,AbortController>();
  const prefetch = (item: WindowResource) => {
    const entries = session.manifest.scenarios[session.scenario].windows;
    const index = entries.indexOf(item);
    for (const next of [entries[index + 1], entries[index - 1]]) {
      if(!next || prefetchTasks.size>=2 || prefetchTasks.has(next.url))continue;
      const abort=new AbortController(); prefetchTasks.set(next.url,abort);
      void loadWindow(session,next,abort.signal).catch(()=>{ /* A current-window read reports actionable failures. */ }).finally(()=>{
        if(prefetchTasks.get(next.url)===abort)prefetchTasks.delete(next.url);
      });
    }
  };
  const update = (time: number) => {
    const item = windowFor(session, time);
    if (disposed || item.start === currentStart) return;
    currentStart = item.start;
    const token = ++revision;
    request?.abort();
    const abort = new AbortController(); request = abort;
    useDemoWindow.setState({ configId: config.id, schedule: null, start: item.start, end: item.end, status: "loading", error: "" });
    void loadWindow(session, item, abort.signal).then((schedule) => {
      if (!disposed && token === revision && !abort.signal.aborted) {
        useDemoWindow.setState({ configId: config.id, schedule, start: item.start, end: item.end, status: "ready", error: "" });
        prefetch(item);
      }
    }).catch((error) => {
      if (!disposed && token === revision && !abort.signal.aborted) {
        useDemoWindow.setState({ status: "failed", error: error instanceof Error ? error.message : "回放窗口读取失败" });
      }
    });
  };
  update(clock.time);
  const unsubscribe = clock.subscribe(update);
  return () => { disposed = true; revision++; request?.abort(); prefetchTasks.forEach(task=>task.abort()); prefetchTasks.clear(); unsubscribe(); };
}
