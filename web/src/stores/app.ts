import { isLocalObservation } from '../datasets/localObservations';
import { DemoOdDataProvider, isGeneratedOd } from "../demo/DemoOdDataProvider";
import { OdRoutePreviewProvider, isOdRoutePreview } from '../providers/OdRoutePreviewProvider';
import { create } from "zustand";
import type {
  QueryFilter,
  QuerySnapshot,
  CapabilityState,
  RegionFeature,
  Roads,
  DatasetManifest,
} from "../contracts";
import { initialFilter } from "../providers/DemoDataProvider";
import { manifest as initialManifest } from "../providers/DemoDataProvider";
import {
  ConfigurationProvider,
  configurationFilter,
  trafficBounds,
  trustedAssets,
  type Configuration,
} from "../datasets/configuration";
import type { Bounds } from "../map/geography";
import { clock } from "../timeline/clock";
import {
  defaultStyle,
  savedStyle,
  displayRecord,
  type DisplayStyle,
} from "./displaySettings";
export { defaultStyle };
export type { DisplayStyle };
interface State {
  active: Configuration | null;
  followToken?: string;
  provider: ConfigurationProvider | null;
  manifest: DatasetManifest;
  options: QueryFilter;
  trafficCoverage: Bounds | null;
  filter: QueryFilter;
  snapshot: QuerySnapshot | null;
  /** Full-network activity with the same time/attribute filters. Regions only
   * select the analysis snapshot; they never contain the traffic world. */
  worldSnapshot: QuerySnapshot | null;
  status: CapabilityState;
  error: string;
  style: DisplayStyle;
  drawer: "settings" | "assistant" | "analysis" | null;
  presentation: boolean;
  regions: RegionFeature[];
  referenceRegions: RegionFeature[];
  roads: Roads | null;
  focusCode: string | null;
  focusVersion: number;
  setFilter: (patch: Partial<QueryFilter>) => void;
  setStyle: (patch: Partial<DisplayStyle>) => void;
  reset: () => void;
  focus: (code: string) => void;
}
export const useApp = create<State>((set, get) => ({
  active: null,
  provider: null,
  manifest: initialManifest,
  options: initialFilter,
  trafficCoverage: null,
  filter: structuredClone(initialFilter),
  snapshot: null,
  worldSnapshot: null,
  status: "loading",
  error: "",
  style: savedStyle(),
  drawer: null,
  presentation: false,
  regions: [],
  referenceRegions: [],
  roads: null,
  focusCode: null,
  focusVersion: 0,
  setFilter: (patch) =>
    set((state) => ({
      filter: { ...state.filter, ...patch },
      ...(patch.vehicleTokens?.length && !patch.vehicleTokens.includes(state.followToken??"") ? {followToken:undefined}:{}),
      status: "loading",
    })),
  setStyle: (patch) =>
    set((state) => {
      const style = { ...state.style, ...patch };
      try {
        localStorage.setItem(
          "wuhan-flow-style",
          JSON.stringify(displayRecord(style)),
        );
      } catch {
        /* Keep session preferences if storage is unavailable. */
      }
      return { style };
    }),
  reset: () => {
    set({ filter: structuredClone(get().options), followToken:undefined, status: "loading" });
    get().focus("__coverage");
  },
  focus: (code) =>
    set((s) => ({ focusCode: code, focusVersion: s.focusVersion + 1 })),
}));
let requestVersion = 0;
let pending: AbortController | null = null;
let worldQueryKey = "";
function networkFilter(filter: QueryFilter): QueryFilter {
  return { ...filter, regions: [] };
}
function worldKey(provider: ConfigurationProvider, filter: QueryFilter) {
  const index = provider.config.activityIndexReady === false
    ? provider.config.activityIndexError || "index-loading" : "index-ready";
  return `${provider.config.id}:${index}:${JSON.stringify(networkFilter(filter))}`;
}
async function queryPair(provider: ConfigurationProvider, filter: QueryFilter, id: string, signal: AbortSignal) {
  const state=useApp.getState(), key=worldKey(provider,filter);
  const query=(f:QueryFilter,q:string)=>provider instanceof DemoOdDataProvider
    ? provider.query(f,q,signal,true) : provider.query(f,q,signal);
  const worldSnapshot=filter.regions.length>0 && provider===state.provider && key===worldQueryKey && state.worldSnapshot
    ? state.worldSnapshot
    : await query(networkFilter(filter),`${id}-world`);
  const snapshot=filter.regions.length ? await query(filter,id) : worldSnapshot;
  return {snapshot,worldSnapshot,key};
}
export async function queryCurrent(ifStaleOnly = false) {
  const state = useApp.getState();
  if (!state.provider) return;
  if(ifStaleOnly && state.snapshot && state.snapshot.data_version===state.active?.manifest.data_version && JSON.stringify(state.snapshot.filter)===JSON.stringify(state.filter) && state.status===state.snapshot.status)return;
  const version = ++requestVersion;
  pending?.abort();
  const abort = new AbortController();
  pending = abort;
  useApp.setState({ status: "loading", error: "" });
  try {
    const {snapshot,worldSnapshot,key} = await queryPair(state.provider,
      state.filter,
      `q-${version}`,
      abort.signal,
    );
    if (version === requestVersion && !abort.signal.aborted) {
      worldQueryKey=key;
      useApp.setState({ snapshot, worldSnapshot, status: snapshot.status });
    }
  } catch (e) {
    if (!abort.signal.aborted && version === requestVersion)
      useApp.setState({
        status: "error",
        error: e instanceof Error ? e.message : "查询失败",
      });
  }
}
export interface ActivationOptions {
  filter?: QueryFilter;
  preserveView?: boolean;
  signal?: AbortSignal;
  isCurrent?: () => boolean;
  seekToStart?: boolean;
  resumeOnFailure?: boolean;
}
export async function activateConfiguration(
  config: Configuration,
  options: ActivationOptions = {},
) {
  if (options.signal?.aborted || options.isCurrent?.() === false)
    throw new DOMException("配置切换已取消", "AbortError");
  const previous = useApp.getState(),
    wasPlaying = clock.playing;
  const version = ++requestVersion;
  pending?.abort();
  const abort = new AbortController();
  pending = abort;
  const cancel = () => abort.abort();
  options.signal?.addEventListener("abort", cancel, { once: true });
  clock.pause();
  useApp.setState({ status: "loading", error: "" });
  try {
    if (
      !isLocalObservation(config) && (
      (!config.segments.length && !(isGeneratedOd(config) && config.activityIndexReady === false && config.odSchedule?.daily)) ||
      (!isGeneratedOd(config) && !isOdRoutePreview(config) &&
        !trustedAssets.some(
          (a) => a.kind === "trajectory" && a.digest === config.digest,
        )) ||
      config.manifest.release_profile !== "public_demo" ||
      config.manifest.source_kind !== "synthetic")
    )
      throw Error("未通过演示配置核验");
    const provider = isGeneratedOd(config)
        ? new DemoOdDataProvider(config)
        : isOdRoutePreview(config) ? new OdRoutePreviewProvider(config) : new ConfigurationProvider(config),
      available = configurationFilter(config);
    if(isOdRoutePreview(config))Object.assign(available,{energies:['unknown'],classes:['unknown'],operations:['unknown']});
    const filter: QueryFilter = options.filter
      ? {
          ...structuredClone(options.filter),
          start: Math.max(available.start, options.filter.start),
          end: Math.min(available.end, options.filter.end),
        }
      : available;
    if (filter.start >= filter.end) throw Error("查询时段不在新数据覆盖范围内");
    const {snapshot,worldSnapshot,key} = await queryPair(provider,
      filter,
      `activate-${version}`,
      abort.signal,
    );
    if (
      version !== requestVersion ||
      abort.signal.aborted ||
      options.isCurrent?.() === false
    )
      throw new DOMException("配置切换已取消", "AbortError");
    clock.loop = !isLocalObservation(config) && !isGeneratedOd(config) && !isOdRoutePreview(config);
    clock.range(filter.start, filter.end);
    clock.seek(
      isLocalObservation(config) || isGeneratedOd(config) || options.seekToStart
        ? filter.start
        : Math.min(
            filter.end - 1,
            Math.floor(
              (filter.start + (filter.end - filter.start) * 0.35) / 300,
            ) *
              300 +
              150,
          ),
    );
    worldQueryKey=key;
    useApp.setState({
      active: config,
      followToken: undefined,
      ...(!options.preserveView ? { drawer: null } : {}),
      provider,
      manifest: config.manifest,
      options: structuredClone(available),
      filter,
      snapshot,
      worldSnapshot,
      status: snapshot.status,
      regions: config.regions,
      trafficCoverage: trafficBounds(config),
      ...(!options.preserveView
        ? {
            focusCode: "__overview",
            focusVersion: previous.focusVersion + 1,
          }
        : {}),
      error: "",
    });
    return config;
  } catch (e) {
    if (version === requestVersion) {
      useApp.setState({
        status: previous.snapshot?.status || previous.status,
        error: "",
      });
      if (wasPlaying && options.resumeOnFailure !== false) clock.play();
    }
    throw e;
  } finally {
    options.signal?.removeEventListener("abort", cancel);
  }
}
