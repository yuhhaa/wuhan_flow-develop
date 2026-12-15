import {FieldMenu} from '../components/FieldMenu'
import {ExportAction} from '../app/GlassActions'
import {GlassCounter} from '../vendor/liquid-glass/glass-counter'
import {searchMeaning} from "./noWaitSearch";
import {terms} from "../components/terminology";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  newRequest,
  endpoints,
  pairs,
  stops,
  validateRequest,
  type Experiment,
  type Request,
} from "./planner";
import {
  assessmentPath,
  recordedResultMatches,
  taskLabel,
  useAssessment,
  type Assessment,
  type RecordedTask,
} from "./assessment";
import { PolicyDrawer } from "./PolicyDrawer";
import { RouteMap } from "./RouteMap";
import type { Point, RoadChoice } from './mapAccess';
import { downloadJson } from "./download";
import { usePlannedOverlay } from "./WorkspaceRoute";
import "./lab.css";
import "./native-planner.css";
import {
  names,
  pairNames,
  stopNames,
  plannerPolicy,
  summary,
  userReason,
  secondClock,
  parseDeparture,
} from "./presentation";
import { ComparisonSummary } from "./ComparisonSummary";
export function PlannerPage() {
  const [params] = useSearchParams();
  const raw = params.get("request");
  const initial = useMemo(() => {
    if (raw === null) return newRequest();
    try {
      const q = JSON.parse(raw);
      validateRequest(q);
      return q as Request;
    } catch {
      return null;
    }
  }, [raw]);
  if (params.has("task"))
    return (
      <TaskPlanner
        variant={params.get("variant") || "reference"}
        id={params.get("task")!}
      />
    );
  if (!initial)
    return (
      <main className="page">
        <p>
          运输需求参数无效，暂不能计算。请重新选择。<Link to="/routing">重新选择运输需求</Link>
        </p>
      </main>
    );
  return <PlannerForm initial={initial} />;
}
const noOutcomes: Experiment["outcomes"] = [];
function TaskPlanner({ variant, id }: { variant: string; id: string }) {
  const { report, failed, retry } = useAssessment();
  if (!report)
    return (
      <main className="page">
        <p>{failed ? "实验文件未能加载，无法打开任务。请检查本地资源后重试。" : "正在读取实验任务…"}</p>
        {failed && <button onClick={retry}>重试读取</button>}
      </main>
    );
  const group = Object.hasOwn(report.variants, variant)
    ? report.variants[variant]
    : null;
  const task = group && Object.hasOwn(group.tasks, id) ? group.tasks[id] : null;
  if (!task)
    return (
      <main className="page">
        <p>
          存档中没有该任务，无法复算。请返回评估页重新选择。<Link to={assessmentPath}>返回节能减排评估</Link>
        </p>
      </main>
    );
  return (
    <PlannerForm
      key={variant + "/" + id}
      initial={task.request}
      report={report}
      task={task}
    />
  );
}
function PlannerForm({
  initial,
  report,
  task,
}: {
  initial: Request;
  report?: Assessment;
  task?: RecordedTask;
}) {
  const [params, setParams] = useSearchParams();
  const [drawer, setDrawer] = useState(false);
  const requestedView = useRef(params.get("view"));
  requestedView.current = params.get("view");
  const [q, setQ] = useState<Request>(initial),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const [result, setResult] = useState<Experiment | null>(null),
    [selected, setSelected] = useState(0);
  useEffect(()=>{
    const saved=usePlannedOverlay.getState().route;
    if(saved && new URL(saved.plannerUrl,location.origin).searchParams.get("request")!==JSON.stringify(q))
      usePlannedOverlay.setState({route:null});
  },[q]);
  const worker = useRef<Worker | null>(null);
  const serial = useRef(0);
  type Stops = Pick<Request, "pair" | "origin" | "destination">;
  const [previousStops, setPreviousStops] = useState<Stops | null>(null);
  const changeStops = (next: Stops, undo = false) => {
    abort();
    setPreviousStops(undo ? null : {pair:q.pair, origin:q.origin, destination:q.destination});
    setQ({...q, ...next});
    setResult(null);
    setError("");
  };
  const queryRoads = useCallback((point:Point, signal:AbortSignal):Promise<RoadChoice[]> => {
    const w = worker.current ??= new Worker(new URL("./planner.worker.ts",import.meta.url),{type:"module"});
    const id=++serial.current;
    return new Promise((resolve,reject)=>{
      function cleanup(){w.removeEventListener("message",message);w.removeEventListener("error",fail);signal.removeEventListener("abort",fail);}
      function fail(){cleanup();reject(Error("道路查询未完成，请重新选点。"));}
      function message(e:MessageEvent){if(e.data.kind!=="snap" || e.data.serial!==id)return;cleanup();if(e.data.error || e.data.reason)reject(Error(e.data.reason || '道路查询失败，请重试。'));else resolve(e.data.choices);}
      signal.addEventListener("abort",fail,{once:true});w.addEventListener("message",message);w.addEventListener("error",fail);
      w.postMessage({kind:"snap",point,serial:id});
    });
  },[]);
  const inFlight = useRef(false);
  useEffect(
    () => () => {
      worker.current?.terminate();
      worker.current = null;
    },
    [],
  );
  const abort = () => {
    inFlight.current = false;
    worker.current?.terminate();
    worker.current = null;
    setBusy(false);
  };
  const update = <K extends keyof Request>(k: K, v: Request[K]) => {
    if (busy) abort();
    setQ((old) => ({ ...old, [k]: v, ...(k === "searchVersion" && v !== "event-label-v3" ? {releaseMarginS:undefined} : {}) }));
    setError("");
    setResult(null);
  };
  const solve = useCallback(
    (request: Request, view: string | null) => {
      setError("");
      setResult(null);
      setBusy(true);
      if (inFlight.current) {
        worker.current?.terminate();
        worker.current = null;
      }
      inFlight.current = true;
      const w =
        worker.current ??
        new Worker(new URL("./planner.worker.ts", import.meta.url), {
          type: "module",
        });
      worker.current = w;
      w.onmessage = ({ data }) => {
        if (worker.current !== w || data.kind==='snap') return;
        inFlight.current = false;
        setBusy(false);
        if (data.error) {
          setError(data.error);
          abort();
        } else if (
          report &&
          task &&
          !recordedResultMatches(report, task, data.result)
        ) {
          setError(
            "当前路网、模型或复算指标与历史存档不一致，已暂停展示该路线。请核对实验版本后重试。",
          );
        } else {
          setResult(data.result);
          const preferred = ["S0", "S1", "S2"].indexOf(view ?? "S1");
          setSelected(preferred>=0 ? preferred : 1);
        }
      };
      w.onerror = () => {
        if (worker.current === w) {
          setError("路线计算中断，未获得完整方案。请检查路网资源后重新计算。");
          abort();
        }
      };
      w.postMessage(request);
    },
    [report, task],
  );
  useEffect(() => {
    setQ(initial);
    solve(initial, requestedView.current);
  }, [initial, solve]);
  const run = () => {
    try {
      validateRequest(q);
      if (q.vehicleClass==="unknown" || q.energy==="unknown") throw Error("请选择已知车型和动力类型，再比较准入和估算排放。");
    } catch (e) {
      setError((e as Error).message);
      return;
    }
    if (matchMedia('(max-width: 900px)').matches)
      document.getElementById('route-results')?.scrollIntoView({block: 'start'});
    const request = JSON.stringify(q);
    if (
      (task && request === JSON.stringify(initial)) ||
      params.get("request") === request
    )
      solve(q, params.get("view"));
    else setParams({ request });
  };
  const selectRoute = useCallback(
    (i: number) => {
      setSelected(i);
      setParams(
        (previous) => {
          const next = new URLSearchParams(previous);
          next.set("view", "S" + i);
          return next;
        },
        { replace: true, preventScrollReset: true },
      );
    },
    [setParams],
  );
  const assessmentUrl = task
    ? assessmentPath +
      "&" +
      new URLSearchParams({
        variant: params.get("variant") || "reference",
        task: params.get("task")!,
      })
    : "/assessment?" + new URLSearchParams({view:"custom",request:JSON.stringify(q)});
  const numberField = (
    key:
      | "window"
      | "deadline"
      | "maxDetour"
      | "baseRate"
      | "carbonFactor"
      | "idleRate"
      | "speedPenalty"
      | "startHour"
      | "endHour",
    name: string,
    min: number,
    max: number,
    step = 1,
  ) => (
    <label>
      {name}
      <input
        type="number"
        min={min}
        max={max}
        step={step}
        value={Number.isFinite(q[key]) ? q[key] : ""}
        onChange={(e) => update(key, e.target.valueAsNumber)}
      />
    </label>
  );
  const plan = result?.outcomes[selected].plan,
    unit = q.energy === "electric" ? "kWh" : "L";
  const certificate=result?.outcomes[selected].certificate;
  const firstZone=certificate?.edges.find(edge=>edge.zones.length)?.zones[0];
  const comparison = selected > 0 ? result?.outcomes[selected - 1].plan : null;
  const nodes = endpoints(q);
  const presetIndex = pairs.findIndex(
    (p) => p.origin === nodes.origin && p.destination === nodes.destination,
  );
  const policy = plannerPolicy(q);
  const energySettings = useRef(
    new Map<string, Pick<Request, "baseRate" | "carbonFactor" | "idleRate">>(),
  );
  const save = () => {
    if (!result) return;
    downloadJson("WUHAN-FLOW-合成运输情景.json", {
      ...result,
      endpoints: endpoints(result.request),
      ...(task && report
        ? {
            archive: {
              variant: params.get("variant") || "reference",
              task: params.get("task"),
              verified: true,
              model: report.model,
              sourceSha256: report.sourceSha256,
            },
          }
        : {}),
    });
  };
  return (
    <main className="page competition-page studio-planner">
      <div className="page-heading route-heading">
        <div>
          <h1>运输规划</h1>
          <p>
            {task
              ? "归档合成任务 · " + taskLabel(task)
              : "武汉有向路网 · 本地模拟，结果仅供方案比较"}
          </p>
        </div>
        <nav aria-label="规划相关页面">
          <Link to="/workspace">地图工作台</Link>
          {import.meta.env.VITE_ROUTING_V24==='1'&&<Link to="/routing?engine=v24">自由选点 · 研究模拟</Link>}
          <Link to={assessmentUrl}>{task ? "返回对应归档评估" : "评估当前需求"}</Link>
          <Link to="/compare" state={{plannerSearch:new URLSearchParams({request:JSON.stringify(q),view:"S"+selected}).toString()}}>全天合成车流对比</Link>
        </nav>
      </div>
      <div className="planning-desk">
        <section className="wf-lab product-form demand-rail">
          <h2>运输需求</h2>
          <div className="form-grid">
            <label>
              运输场景
              <FieldMenu
                aria-label="运输场景"
                value={presetIndex}
                onChange={(e) => {
                  changeStops({
                    pair: Number(e.target.value),
                    origin: undefined,
                    destination: undefined,
                  });
                }}
              >
                {presetIndex < 0 && <option value={-1}>自选节点组合</option>}
                {pairs.map((_, i) => (
                  <option key={i} value={i}>
                    {pairNames[i]}
                  </option>
                ))}
              </FieldMenu>
            </label>
            {(["origin", "destination"] as const).map((key, i) => (
              <label key={key}>
                {i === 0 ? "起点" : "终点"}
                <FieldMenu
                  aria-label={i === 0 ? '起点' : '终点'}
                  value={q[key] ?? endpoints(q)[key]}
                  onChange={(e) => changeStops({...q, [key]:e.target.value})}
                >
                  {q[key] && !stops.some(([id])=>id===q[key]) && <option value={q[key]}>地图所选道路位置</option>}
                  {stops.map(([id, label]) => (
                    <option key={id} value={id}>
                      {stopNames[id] ?? label}
                    </option>
                  ))}
                </FieldMenu>
              </label>
            ))}
            <label>
              运输日期
              <input
                type="date"
                value={q.date}
                onChange={(e) => update("date", e.target.value)}
              />
            </label>
            <label>
              计划发车时间（上海）
              <input
                type="time" step="1"
                value={
                  Number.isFinite(q.departure) ? secondClock(q.departure) : ""
                }
                onChange={(e) => {
                  update("departure", parseDeparture(e.target.value));
                }}
              />
            </label>
            <label>
              车辆类型
              <FieldMenu
                aria-label="车辆类型"
                value={q.vehicleClass}
                onChange={(e) =>
                  update(
                    "vehicleClass",
                    e.target.value as Request["vehicleClass"],
                  )
                }
              >
                {Object.entries({
                  light: "轻型",
                  medium: "中型",
                  heavy: "重型",
                  unknown: "未知",
                }).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </FieldMenu>
            </label>
            <label>
              动力类型
              <FieldMenu
                aria-label="动力类型"
                value={q.energy}
                onChange={(e) => {
                  const energy = e.target.value as Request["energy"];
                  if (busy) abort();
                  setResult(null);
                  setError("");
                  energySettings.current.set(q.energy, {
                    idleRate: q.idleRate,
                    baseRate: q.baseRate,
                    carbonFactor: q.carbonFactor,
                  });
                  setQ({
                    ...q,
                    energy,
                    ...(energySettings.current.get(energy) ?? {
                      idleRate: 0,
                      baseRate: energy === "electric" ? 100 : 24,
                      carbonFactor: energy === "electric" ? 0.55 : 2.65,
                    }),
                  });
                }}
              >
                <option value="fuel">柴油假设</option>
                <option value="electric">纯电假设</option>
                <option value="unknown">未知</option>
              </FieldMenu>
            </label>
            <label>
              {terms.objective}
              <FieldMenu
                value={q.objective}
                onChange={(e) =>
                  update("objective", e.target.value as Request["objective"])
                }
              >
                <option value="distance">距离最短</option>
                <option value="time">驾驶用时最短</option>
              </FieldMenu>
            </label>
          </div>
          <details>
            <summary>配送时间与绕行约束</summary>
            <div className="form-grid">
              {numberField("window", terms.window, 0, 120)}
              {numberField("deadline", terms.deadline, 1, 240)}
              {numberField("maxDetour", "比基准路线最多多走（%）", 0, 200)}
              {q.searchVersion === "event-label-v3" && <label>放行安全余量
                <FieldMenu aria-label="放行安全余量" value={q.releaseMarginS ?? 0} onChange={e=>update("releaseMarginS",Number(e.target.value) || undefined)}>
                  {[0,30,60,120].map(n=><option key={n} value={n}>{n ? n+" 秒" : "0 秒（按政策时刻）"}</option>)}
                </FieldMenu>
              </label>}
            </div>
            <p>
              最晚送达时间为 {secondClock(q.departure + q.deadline * 60)}{" "}
              送达，场站等待计入总耗时。仅优化方案可以推迟发车。
            </p>
          </details>
          <div className="policy-strip">
            <div>
              <h3>
                限行政策 <small>假设政策</small>
              </h3>
              {policy.rules
                .filter((r) => r.enabled)
                .map((r) => (
                  <p key={r.id}>{summary(r)}</p>
                ))}
              {!policy.rules.some((r) => r.enabled) && (
                <p>本次实验未启用限行规则。</p>
              )}
            </div>
            <button onClick={() => setDrawer(true)}>政策设置</button>
          </div>
          {drawer && (
            <PolicyDrawer
              date={q.date}
              initial={policy}
              onClose={() => setDrawer(false)}
              onApply={(policy) => {
                const next = { ...q, customPolicy: policy };
                validateRequest(next);
                if (busy) abort();
                setResult(null);
                setQ(next);
                setDrawer(false);
                const request = JSON.stringify(next);
                if (params.get("request") === request)
                  solve(next, params.get("view"));
                else setParams({ request });
              }}
            />
          )}

          <details>
            <summary>高级规划设置</summary>
            <label>发车搜索版本<FieldMenu value={q.searchVersion ?? 'legacy'} onChange={e=>update('searchVersion',e.target.value==='legacy'?undefined:e.target.value as Request['searchVersion'])}><option value="event-label-v3">推荐 · 路线与发车联合搜索 v3</option><option value="event-label-v2">历史对照 · 多时刻搜索 v2</option><option value="legacy">归档基线 · 五分钟网格</option><option value="event-v1">实验对照 · 加入政策切换与送达边界</option></FieldMenu></label>
            <div className="form-grid">
              {" "}
              <label>
                路由算法
                <FieldMenu
                  value={q.algorithm}
                  onChange={(e) =>
                    update("algorithm", e.target.value as Request["algorithm"])
                  }
                >
                  <option value="astar">A*</option>
                  <option value="dijkstra">Dijkstra</option>
                </FieldMenu>
              </label>
              {!q.customPolicy && (
                <>
                  {numberField("startHour", "限行开始（时）", 0, 23)}
                  {numberField("endHour", "限行结束（时）", 0, 24)}
                  <label>
                    演示车型准入
                    <FieldMenu
                      value={q.applicability}
                      onChange={(e) =>
                        update(
                          "applicability",
                          e.target.value as Request["applicability"],
                        )
                      }
                    >
                      <option value="all">全部货车</option>
                      <option value="heavy">仅限制重型</option>
                    </FieldMenu>
                  </label>
                </>
              )}
              {numberField(
                "idleRate",
                `场站等待用量（${unit}/小时）`,
                0,
                50,
                0.1,
              )}
              {numberField("speedPenalty", "速度惩罚系数", 0, 0.01, 0.00001)}
              {numberField(
                "baseRate",
                `参考能耗（${unit}/100 km）`,
                0.01,
                600,
                0.01,
              )}
              {numberField(
                "carbonFactor",
                `排放因子（kg CO₂/${unit}）`,
                0.001,
                10,
                0.001,
              )}
            </div>
            <p>
              优化方案保留五分钟网格和窗口末端。{q.searchVersion && '实验版另检查固定候选路线的限行与送达边界附近整秒。'}选择候选中估算
              CO₂ 最低的组合。按道路等级估速，以 35 km/h 为能耗修正参考速度。
            </p>
            <p>
              燃油计使用阶段燃烧，电力计用电对应的发电排放。等待用量为 0
              表示假设场站熄火。切换动力类型时使用该动力的参考值或本次编辑值。
            </p>
          </details>
          <div className="lab-controls">
            <button className="lab-primary" disabled={busy} onClick={run}>
              {busy ? "正在计算…" : "计算路径"}
            </button>
            {busy && <button onClick={abort}>取消计算</button>}

            <Link
              to={
                "/assessment?" +
                new URLSearchParams({
                  view: "custom",
                  request: JSON.stringify(q),
                })
              }
            >
              对多项任务开始实验
            </Link>
            <output role="status">{userReason(error, policy)}{error && !error.includes("请") && "。本次未生成新路线，请核对需求与政策后重试。"}</output>
          </div>
        </section>
        <div className="route-stage wf-lab" id="route-results">
          <header className="stage-head">
            {error && <output role="alert">{userReason(error, policy)}</output>}
            <div>
              <small>当前运输任务</small>
              <h2>
                {presetIndex >= 0
                  ? pairNames[presetIndex]
                  : (stopNames[nodes.origin] ?? '地图起点') +
                    " → " +
                    (stopNames[nodes.destination] ?? '地图终点')}
              </h2>
            </div>
            <span>
              {policy.rules.filter((r) => r.enabled).length} 条假设规则
            </span>
          </header>
          <RouteMap
            busy={busy} request={q} queryRoads={queryRoads}
            onUseRoad={(key,id)=>changeStops({...q,[key]:id})}
            onSwap={()=>changeStops({pair:q.pair,origin:q.destination ?? pairs[q.pair].destination,destination:q.origin ?? pairs[q.pair].origin})}
            onUndo={previousStops ? ()=>changeStops(previousStops,true) : undefined}
            policy={q.customPolicy}
            policyMap={result?.policyMap}
            plan={plan ?? null}
            outcomes={result?.outcomes ?? noOutcomes}
            selected={selected}
            onSelect={selectRoute}
          />
          {result ? (
            <section
              className="route-reading"
              data-scenario={selected}
              aria-label="当前方案指标"
            >
              <div className="distance-reading">
                <span>
                  {names[selected]}
                </span>
                <strong>
                  {plan ? <GlassCounter value={plan.distanceKm} locales="zh-CN" format={{minimumFractionDigits:2,maximumFractionDigits:2}}/> : "未找到方案"}{" "}
                  {plan && <small>km</small>}
                </strong>
              </div>
              {plan ? (
                <dl>
                  <div>
                    <dt>总耗时（含等待）</dt>
                    <dd>
                      {((plan.driveS + plan.waitS) / 60).toFixed(1)}{" "}
                      <small>分钟</small>
                    </dd>
                  </div>
                  <div>
                    <dt>发车 → 送达</dt>
                    <dd>
                      {secondClock(plan.depart)} → {secondClock(plan.arrive)}
                    </dd>
                  </div>
                  {selected>0 && certificate && <div>
                    <dt>首次进入规则范围</dt>
                    <dd>{firstZone ? secondClock(firstZone.enter)+' · '+firstZone.decision : '全程在范围外'}</dd>
                  </div>}
                  <div>
                    <dt>估算 CO₂</dt>
                    <dd>
                      {plan.kg.toFixed(3)} <small>kg</small>
                    </dd>
                  </div>
                </dl>
              ) : (
                <p>
                  {result.networkDiagnosis ?? (searchMeaning[result.outcomes[selected].status] + '。')}
                  {result.outcomes[selected].labelSearch?.stopped === "budget" && "搜索已达到计算上限，仍可能存在未检查的路线。"}
                  {[
                    ...new Set(
                      result.outcomes[selected].reasons.map((r) =>
                        userReason(r, policy),
                      ),
                    ),
                  ].join(" ")}
                  {result.outcomes[selected].status==="unreachable_static" ? " 请重新选择能接入同一有向路网的道路位置。" : " 可核对启用规则，调整送达期限、绕行上限或可延迟发车时间后重算。"}
                </p>
              )}
            </section>
          ) : (
            <p role="status">
              {busy
                ? "正在计算三种方案…"
                : "运输需求已更改，点击「计算路径」更新路线。"}
            </p>
          )}
        </div>
      </div>
      {result && (
        <section className="wf-lab lab-results">
          <h2>路线与送达对比</h2>
          <p>{result.request.date} · 原定发车 {secondClock(result.request.departure)} · 当前查看{names[selected]}。基准按原时刻发车，政策方案保持发车时刻并执行限行。优化方案从已找到的可行路线与发车时刻中选择估算排放最低的一项。</p>
          {task && <p>已按归档参数复算，三种方案与归档结果一致。</p>}
          {plan && <p>
            {names[selected]}的优化目标为{selected === 2 ? "估算 CO₂ 最低" : result.request.objective === "time" ? "驾驶时间最短" : "距离最短"}。
            行驶 {(plan.driveS / 60).toFixed(1)} 分钟，出发前等待 {plan.waitS} 秒，
            估算用量 {plan.energy.toFixed(2)} {unit}。
            {plan.waitS > 0 && result.request.idleRate === 0 && `场站等待用量按 0 ${unit}/h 估算，这是本次实验假设。`}
            {comparison && comparison.distanceKm > plan.distanceKm && comparison.arrive < plan.arrive &&
              `与 S${selected - 1} 相比，少行驶 ${((comparison.distanceKm - plan.distanceKm)*1000).toFixed(1)} 米，晚到 ${(plan.arrive - comparison.arrive).toFixed(1)} 秒。`}
          </p>}
          {plan && selected > 0 && <p>
            {certificate && (firstZone ? `逐边复核 ${certificate.edges.length} 段。首次进入规则范围 ${secondClock(firstZone.enter)}，该段离开 ${secondClock(firstZone.leave)}，判定为${firstZone.decision}。` : `已复核 ${certificate.edges.length} 段，全程未进入启用规则的约束范围。`)}
            {result.request.releaseMarginS ? `稳健方案采用 ${result.request.releaseMarginS} 秒放行安全余量。这是预留时间，未使用实测交通误差。` : "按假设政策计算，放行安全余量为 0 秒。实际通行许可仍需核实。"}
            {!result.outcomes[selected].labelSearch?.complete && "已找到符合模型约束的候选方案，尚未证明最优。"}
          </p>}
          {selected === 2 && plan && result.timingEvidence && <p>
            优化路线若按原时刻发车，将于 {secondClock(result.timingEvidence.plannedEntry)} 进入受限路段，
            触发{result.timingEvidence.mode === "entry" ? "禁止进入" : "禁止占用"}检查{result.request.releaseMarginS ? "（含安全余量）" : ""}。
            延迟 {plan.waitS} 秒后，进入时刻为 {secondClock(result.timingEvidence.shiftedEntry)}.{String(Math.floor(result.timingEvidence.shiftedEntry * 1000) % 1000).padStart(3,"0")}
            {result.timingEvidence.release !== null && `，该规则于 ${secondClock(result.timingEvidence.release)} 放行`}。
            {!!result.request.releaseMarginS && result.timingEvidence.release !== null &&
              `计入余量后，最早可于 ${secondClock(result.timingEvidence.release + result.request.releaseMarginS)} 通行。`}
          </p>}
          {result.policyMap?.overlaps.map((x) => (
            <p key={x}>{userReason(x, policy)}</p>
          ))}
          {plan && (
            <Link
              to="/workspace"
              onClick={() =>
                usePlannedOverlay.setState({
                  route: {
                    label: result.outcomes[selected].name,
                    path: plan.path,
                    edgeIds:plan.edgeIds,
                    timestamps:plan.timestamps,
                    policyVersion:result.policyVersion,
                    plannerUrl: "/routing?" + new URLSearchParams({...Object.fromEntries(params),request:JSON.stringify(result.request),view:"S"+selected}),
                  },
                })
              }
            >
              在工作台叠加此路线
            </Link>
          )}
          <ComparisonSummary
            selected={selected}
            items={[1, 2].map((i) => {
              const a = result.outcomes[i - 1].plan,
                b = result.outcomes[i].plan;
              return a && b
                ? {
                    n: 1,
                    kg: b.kg - a.kg,
                    km: b.distanceKm - a.distanceKm,
                    seconds: b.driveS + b.waitS - a.driveS - a.waitS,
                  }
                : { n: 0, kg: 0, km: 0, seconds: 0 };
            })}
          />
          <p>
            合成运输估算，适用于本次需求与候选路线。实际准入资格、载荷和能耗尚待核验。
          </p>
          <details>
            <summary>详细数据</summary>
            <div className="table-scroll">
              {" "}
              <table>
                <thead>
                  <tr>
                    {[
                      "方案",
                      "完成需求",
                      "合规口径",
                      "发车",
                      "送达",
                      "距离 km",
                      "驾驶 min",
                      "等待 min",
                      unit,
                      "kg CO₂",
                      "因子 ±20% 区间 kg",
                      "查看",
                    ].map((x) => (
                      <th key={x}>{x}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {result.outcomes.map(({ name, plan: p, reasons, status }, i) => (
                    <tr key={name}>
                      <th>
                        {name} {names[i]}
                      </th>
                      {p ? (
                        <>
                          <td>1 / 1</td>
                          <td>{i === 0 ? "无政策基准" : "通过演示规则"}</td>
                          <td>
                            {secondClock(p.depart)}
                          </td>
                          <td>
                            {secondClock(p.arrive)}
                          </td>
                          {[
                            p.distanceKm,
                            p.driveS / 60,
                            p.waitS / 60,
                            p.energy,
                            p.kg,
                          ].map((x, j) => (
                            <td key={j}>{x.toFixed(2)}</td>
                          ))}
                          <td>
                            {p.interval.map((n) => n.toFixed(2)).join(" – ")}
                          </td>
                          <td>
                            <button
                              aria-pressed={i === selected}
                              onClick={() => selectRoute(i)}
                            >
                              查看 {name}
                            </button>
                          </td>
                        </>
                      ) : (
                        <>
                          <td>0 / 1</td>
                          <td colSpan={10}>
                            {result.networkDiagnosis ?? searchMeaning[status]}
                            {reasons.length>0 && " · "+reasons.map(reason=>userReason(reason,policy)).join("；")}
                          </td>
                        </>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {plan && (
              <p>
                所选路线的等待用量 {plan.waitEnergy.toFixed(3)} {unit}
                ，已包含在总用量内。
              </p>
            )}
          </details>
          <details>
            <summary>实验技术信息与溯源</summary>
            <p>
              起终点路网标识 {nodes.origin} → {nodes.destination}。模型{" "}
              {result.method}，路网 {result.networkVersion}，政策版本{" "}
              {result.policyVersion}。
            </p>
            {result.outcomes.map(({name, plan:p, labelSearch:search}) => <p key={name}>
              {name} · {name === "S0" ? "按所选静态目标求基准路线，再检查送达期限。" :
                search?.complete ? (p ? "已穷尽本次约束与发车时间模型，所选目标在该范围内最优。" : "已穷尽本次约束与发车时间模型，无可行路线。") :
                p ? "在已检查候选中择优。" : "未得到可行方案。"}
              {search && ` 补搜 ${search.departures} 个发车时刻，计入预算 ${search.transitions} 次扩展。`}
              {search?.reusedZeroDeparture && "原定发车时刻已复用 S1 的同一搜索记录。"}
              {search?.stopped === "budget" && "已达到扩展预算。"}
              {search?.stopped === "timeout" && "已达到时间上限。"}
              {search && name === "S2" && (search.scope === "event candidates only" ? "仅检查候选发车时刻。" : "起点延迟以整秒及窗口末端枚举。")}
              {name !== "S0" && !search && "未执行多时刻路径补搜。"}
            </p>)}
            <p>
              {result.searchScope && <>
                {result.searchScope.upperBoundKg === null
                  ? "S2 在已枚举的候选中未找到可行方案。"
                  : `S2 在已枚举候选中取最低估算排放，可行上界为 ${result.searchScope.upperBoundKg.toFixed(3)} kg CO₂。`}
                检查 {result.searchScope.departureOffsetsSeconds.length} 个发车时刻，基础网格间隔 {result.searchScope.gridStepSeconds} 秒。
                {result.searchScope.boundNote}{" "}
              </>}检查 {result.candidates} 条候选路线，用时{" "}
              {result.searchMs.toFixed(1)} ms。导出含逐边路线、时刻与完整输入。
            </p>
            <ExportAction onAction={save}>导出本次实验 JSON</ExportAction>
          </details>
        </section>
      )}

    </main>
  );
}
