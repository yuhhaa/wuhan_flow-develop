import { create } from "zustand";
import { useApp, activateConfiguration } from "../stores/app";
import { odConfiguration } from "../demo/DemoOdDataProvider";
import { loadDefaultDemo, selectPrebuiltScenario, ensurePrebuiltDailyPair, deferredReplayPair } from "./prebuiltReplay";
import {
  dailyMetrics,
  validateInput,
  defaultDailyInput,
  SIMULATION_VERSION,
  type DailyInput,
} from "./daily";
import type { QueryFilter } from "../contracts";
import { clock } from "../timeline/clock";
const REPLAY_DATE_KEY = "wuhan-flow-replay-date-v1";
/** Only public synthetic simulator parameters are persisted; no file content or
 * observed trajectory is moved to a different day. */
export function restoreDailyInput(): DailyInput {
  try {
    const saved = JSON.parse(localStorage.getItem(REPLAY_DATE_KEY) || "null");
    if ([1, 2].includes(saved?.schema) && saved.source_kind === "synthetic") {
      const input: DailyInput = {
        date: saved.input.date,
        fleet: saved.input.fleet,
        seed: saved.input.seed,
        policyStart: saved.input.policyStart,
        policyEnd: saved.input.policyEnd,
        restriction: saved.input.restriction,
      };
      validateInput(input);
      return input;
    }
  } catch {
    // Invalid legacy metadata does not replace the verified default parameters.
  }
  return { ...defaultDailyInput };
}
export interface ScenarioRun {
  id: string;
  name: string;
  createdAt: string;
  input: DailyInput;
  filter: QueryFilter;
  datasetVersion: string;
  policyVersion: string;
  regionVersion: string;
  methodVersion: string;
  status: "completed";
  baseline: ReturnType<typeof dailyMetrics>;
  policy: ReturnType<typeof dailyMetrics>;
  issues: string[];
}
interface SimulationState {
  input: DailyInput;
  name: string;
  tab: string;
  status:
    | "draft"
    | "validating"
    | "running"
    | "completed"
    | "failed"
    | "cancelled";
  error: string;
  runs: ScenarioRun[];
  selected: string | null;
  patch: (patch: Partial<DailyInput>) => void;
}
export const useSimulation = create<SimulationState>((set) => ({
  input: restoreDailyInput(),
  name: "全天绿色准入演示",
  tab: "环境分析",
  status: "draft",
  error: "",
  runs: [],
  selected: null,
  patch: (patch) => {
    cancelReplayDate();
    task?.abort();
    revision++;
    set((s) => ({
      input: { ...s.input, ...patch },
      status: "draft",
      error: "",
    }));
  },
}));
let task: AbortController | null = null,
  revision = 0;
let scenarioSelectionTask: AbortController | null = null;
let scenarioSelectionRevision = 0;
export function cancelSimulation() {
  revision++;
  task?.abort();
  useSimulation.setState({
    status: "cancelled",
    error: "本次运行已取消，当前数据未被替换",
  });
}
export async function runSimulation() {
  if (["running", "validating"].includes(useSimulation.getState().status))
    return;
  cancelReplayDate();
  const state = useSimulation.getState(),
    app = useApp.getState();
  const input = structuredClone(state.input),
    name = state.name;
  const id = `run-${Date.now()}-${++revision}`,
    token = revision,
    abort = new AbortController();
  task = abort;
  useSimulation.setState({ status: "validating", error: "" });
  try {
    validateInput(input);
    useSimulation.setState({ status: "running" });
    const config = await loadDefaultDemo(
      app.roads || { type: "FeatureCollection", features: [] },
      app.referenceRegions,
      abort.signal,
      input,
    );
    if (abort.signal.aborted || revision !== token) return;
    if (
      useApp.getState().active !== app.active ||
      useApp.getState().filter !== app.filter
    )
      throw Error("当前数据集或筛选条件已改变，请使用新输入重新运行");
    const pair = config.dailyPair!;
    const filter = {
      ...structuredClone(app.filter),
      start: Math.max(0, app.filter.start),
      end: Math.min(86400, app.filter.end),
    };
    if (filter.start >= filter.end) throw Error("查询时段不在模拟自然日内");
    const run: ScenarioRun = {
      id,
      name,
      createdAt: new Date().toISOString(),
      input,
      filter,
      datasetVersion: config.manifest.data_version,
      policyVersion: pair.rules[0].policyVersion,
      regionVersion: config.regionVersion,
      methodVersion: "daily-query-v1-clipped-activity",
      status: "completed",
      baseline: dailyMetrics(pair.baseline, filter),
      policy: dailyMetrics(pair.policy, filter),
      issues: pair.policy
        .daily!.trips.filter((t) => t.status === "infeasible")
        .slice(0, 12)
        .map((t) => `${t.vehicleId} · ${t.tripId} · ${t.reason}`),
    };
    config.scenarioRunId = id;
    await activateConfiguration(config);
    useApp.getState().setFilter(filter);
    if (abort.signal.aborted || revision !== token) return;
    useSimulation.setState((s) => ({
      status: "completed",
      selected: id,
      runs: [run, ...s.runs].slice(0, 12),
    }));
  } catch (e) {
    if (!abort.signal.aborted && revision === token)
      useSimulation.setState({
        status: "failed",
        error: e instanceof Error ? e.message : "模拟失败",
      });
  }
}
export async function selectDailyScenario(scenario: "baseline" | "policy") {
  cancelReplayDate();
  const token = ++scenarioSelectionRevision;
  scenarioSelectionTask?.abort();
  const abort = new AbortController();
  scenarioSelectionTask = abort;
  const app = useApp.getState();
  const pair = app.active?.dailyPair || (app.active?.odSchedule?.daily && app.active ? await ensurePrebuiltDailyPair(app.active) : undefined);
  if (!pair) throw Error("当前数据不支持政策重算，请先生成全天合成模拟");
  const time = clock.time;
  const config = app.active && await selectPrebuiltScenario(app.active, scenario, app.regions, abort.signal, time)
    || odConfiguration(pair[scenario], app.regions);
  if (abort.signal.aborted || token !== scenarioSelectionRevision || useApp.getState().active !== app.active || useApp.getState().filter !== app.filter) return false;
  config.dailyPair = pair;
  const filter = structuredClone(app.filter);
  await activateConfiguration(config, { filter, preserveView:true, signal: abort.signal, isCurrent: () => token === scenarioSelectionRevision });
  clock.seek(time);
  return true;
}

interface ReplayDateState {
  pendingDate: string | null;
  status: "idle" | "loading" | "failed" | "cancelled";
  error: string;
  requestId: number;
}
export const useReplayDate = create<ReplayDateState>(() => ({
  pendingDate: null,
  status: "idle",
  error: "",
  requestId: 0,
}));
let replayTask: AbortController | null = null;
let replayRevision = 0;
export function cancelReplayDate() {
  if (useReplayDate.getState().status !== "loading") return;
  replayRevision++;
  replayTask?.abort();
  replayTask = null;
  useReplayDate.setState({
    pendingDate: null,
    status: "cancelled",
    error: "日期加载已取消，保留上一有效日期",
    requestId: replayRevision,
  });
}
/** Changing the replay date is a separate, latest-request-wins activation. It
 * reuses the active scenario parameters rather than the scenario editor draft. */
export async function requestReplayDate(date: string) {
  scenarioSelectionRevision++;
  scenarioSelectionTask?.abort();
  const source = useApp.getState();
  const input = source.active?.odSchedule?.daily?.input || source.active?.dailyPair?.input;
  const token = ++replayRevision;
  replayTask?.abort();
  const abort = new AbortController();
  replayTask = abort;
  clock.pause();
  useReplayDate.setState({
    pendingDate: date,
    status: "loading",
    error: "",
    requestId: token,
  });
  if (["running", "validating"].includes(useSimulation.getState().status))
    cancelSimulation();
  const isCurrent = () => token === replayRevision && !abort.signal.aborted;
  try {
    if (!input)
      throw Error("当前数据不支持生成其他日期；历史记录仅按实际覆盖日期回放");
    const nextInput = { ...structuredClone(input), date };
    validateInput(nextInput);
    const config = await loadDefaultDemo(
      source.roads || { type: "FeatureCollection", features: [] },
      source.referenceRegions,
      abort.signal,
      nextInput,
      { time: source.filter.start, scenario: source.active?.odSchedule?.daily?.scenario || "policy", paired: !deferredReplayPair(source.active) },
    );
    if (!isCurrent()) return;
    if (useApp.getState().active !== source.active)
      throw Error("当前数据集已改变，请在当前数据集重新选择日期");
    await activateConfiguration(config, {
      filter: structuredClone(useApp.getState().filter),
      preserveView: true,
      signal: abort.signal,
      isCurrent,
      seekToStart: true,
      resumeOnFailure: false,
    });
    if (!isCurrent()) return;
    useSimulation.setState((state) => ({ input: { ...state.input, date } }));
    try {
      localStorage.setItem(
        REPLAY_DATE_KEY,
        JSON.stringify({
          schema: 2,
          source_kind: "synthetic",
          generatorVersion: SIMULATION_VERSION,
          input: nextInput,
        }),
      );
    } catch {
      // Session activation stays usable when browser storage is unavailable.
    }
    useReplayDate.setState({ pendingDate: null, status: "idle", error: "" });
  } catch (e) {
    if (isCurrent())
      useReplayDate.setState({
        status: "failed",
        error: e instanceof Error ? e.message : "日期加载失败",
      });
  } finally {
    if (isCurrent()) replayTask = null;
  }
}
