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
  timeLabel as clockText,
  useAssessment,
  type Assessment,
  type RecordedTask,
} from "./assessment";
import { PolicyDrawer } from "./PolicyDrawer";
import { RouteMap } from "./RouteMap";
import { CohortResults } from "./CohortResults";
import { downloadJson } from "./download";
import { usePlannedOverlay } from "./WorkspaceRoute";
import "./lab.css";
import {
  names,
  pairNames,
  stopNames,
  plannerPolicy,
  summary,
  userReason,
  localClock,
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
          运输需求参数无效。<Link to="/routing">重新选择运输需求</Link>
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
        <p>{failed ? "读取实验任务失败。" : "正在读取实验任务…"}</p>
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
          找不到该实验任务。<Link to={assessmentPath}>返回节能减排评估</Link>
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
  const worker = useRef<Worker | null>(null);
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
    setQ((old) => ({ ...old, [k]: v }));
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
        if (worker.current !== w) return;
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
            "当前路网、模型或复算指标与第二轮存档不一致，无法展示对应路线。",
          );
        } else {
          setResult(data.result);
          const preferred = ["S0", "S1", "S2"].indexOf(view ?? "S1");
          const available = (data.result as Experiment).outcomes.findIndex(
            (o) => o.plan,
          );
          setSelected(
            data.result.outcomes[preferred] &&
              (view !== null || data.result.outcomes[preferred].plan)
              ? preferred
              : Math.max(available, 0),
          );
        }
      };
      w.onerror = () => {
        if (worker.current === w) {
          setError("路径计算未完成，请重试。");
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
    } catch (e) {
      setError((e as Error).message);
      return;
    }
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
    : assessmentPath;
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
          <h1>货运路径规划</h1>
          <p>
            {task
              ? "归档合成任务 · " + taskLabel(task)
              : "合成运输实验 · 武汉有向路网"}
          </p>
        </div>
        <nav aria-label="规划相关页面">
          <Link to="/workspace">返回地图工作台</Link>
          <Link to={assessmentUrl}>节能减排评估</Link>
          <Link to="/compare">对比分析</Link>
        </nav>
      </div>
      <div className="planning-desk">
        <section className="wf-lab product-form demand-rail">
          <h2>运输需求</h2>
          <div className="form-grid">
            <label>
              运输场景
              <select
                value={presetIndex}
                onChange={(e) => {
                  abort();
                  setError("");
                  setResult(null);
                  setQ({
                    ...q,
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
              </select>
            </label>
            {(["origin", "destination"] as const).map((key, i) => (
              <label key={key}>
                {i === 0 ? "起点" : "终点"}
                <select
                  value={endpoints(q)[key]}
                  onChange={(e) => update(key, e.target.value)}
                >
                  {stops.map(([id, label]) => (
                    <option key={id} value={id}>
                      {stopNames[id] ?? label}
                    </option>
                  ))}
                </select>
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
                type="time"
                value={
                  Number.isFinite(q.departure) ? clockText(q.departure) : ""
                }
                onChange={(e) => {
                  const [h, m] = e.target.value.split(":").map(Number);
                  update("departure", h * 3600 + m * 60);
                }}
              />
            </label>
            <label>
              车辆类型
              <select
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
              </select>
            </label>
            <label>
              动力类型
              <select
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
              </select>
            </label>
            <label>
              {terms.objective}
              <select
                value={q.objective}
                onChange={(e) =>
                  update("objective", e.target.value as Request["objective"])
                }
              >
                <option value="distance">距离最短</option>
                <option value="time">驾驶用时最短</option>
              </select>
            </label>
          </div>
          <details>
            <summary>配送时间与绕行约束</summary>
            <div className="form-grid">
              {numberField("window", terms.window, 0, 120)}
              {numberField("deadline", terms.deadline, 1, 240)}
              {numberField("maxDetour", "比基准路线最多多走（%）", 0, 200)}
            </div>
            <p>
              最晚送达时间为 {localClock(q.departure + q.deadline * 60)}{" "}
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
            <label>发车搜索版本<select value={q.searchVersion ?? 'legacy'} onChange={e=>update('searchVersion',e.target.value==='legacy'?undefined:e.target.value as Request['searchVersion'])}><option value="event-label-v2">推荐 · 事件发车与多时刻搜索 v2</option><option value="legacy">归档基线 · 五分钟网格</option><option value="event-v1">实验对照 · 加入政策切换与送达边界</option></select></label>
            <div className="form-grid">
              {" "}
              <label>
                路由算法
                <select
                  value={q.algorithm}
                  onChange={(e) =>
                    update("algorithm", e.target.value as Request["algorithm"])
                  }
                >
                  <option value="astar">A*</option>
                  <option value="dijkstra">Dijkstra</option>
                </select>
              </label>
              {!q.customPolicy && (
                <>
                  {numberField("startHour", "限行开始（时）", 0, 23)}
                  {numberField("endHour", "限行结束（时）", 0, 24)}
                  <label>
                    演示车型准入
                    <select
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
                    </select>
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
                "/scenarios?" +
                new URLSearchParams({
                  view: "custom",
                  request: JSON.stringify(q),
                })
              }
            >
              对多项任务开始实验
            </Link>
            <output role="status">{userReason(error, policy)}</output>
          </div>
        </section>
        <div className="route-stage wf-lab" id="route-results">
          <header className="stage-head">
            <div>
              <small>当前运输任务</small>
              <h2>
                {presetIndex >= 0
                  ? pairNames[presetIndex]
                  : (stopNames[nodes.origin] ?? nodes.origin) +
                    " → " +
                    (stopNames[nodes.destination] ?? nodes.destination)}
              </h2>
            </div>
            <span>
              {policy.rules.filter((r) => r.enabled).length} 条假设规则
            </span>
          </header>
          <RouteMap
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
                  {names[selected]} · S{selected}
                </span>
                <strong>
                  {plan ? plan.distanceKm.toFixed(2) : "未找到方案"}{" "}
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
                      {localClock(plan.depart)} → {localClock(plan.arrive)}
                    </dd>
                  </div>
                  <div>
                    <dt>估算 CO₂</dt>
                    <dd>
                      {plan.kg.toFixed(3)} <small>kg</small>
                    </dd>
                  </div>
                </dl>
              ) : (
                <p>
                  {searchMeaning[result.outcomes[selected].status] ?? "当前候选未找到方案"}。
                  {[
                    ...new Set(
                      result.outcomes[selected].reasons.map((r) =>
                        userReason(r, policy),
                      ),
                    ),
                  ].join(" ") || "当前路网内未找到可用路线。"}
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
          {task && <p>已按归档参数复算，三种方案与归档结果一致。</p>}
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
                    plannerUrl: "/routing?" + params.toString(),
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
                  {result.outcomes.map(({ name, plan: p, reasons }, i) => (
                    <tr key={name}>
                      <th>
                        {name} {names[i]}
                      </th>
                      {p ? (
                        <>
                          <td>1 / 1</td>
                          <td>{i === 0 ? "无政策基准" : "通过演示规则"}</td>
                          <td>
                            {p.depart >= 86400 ? "次日 " : ""}
                            {clockText(p.depart)}
                          </td>
                          <td>
                            {p.arrive >= 86400 ? "次日 " : ""}
                            {clockText(p.arrive)}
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
                            候选集中无可用方案 ·{" "}
                            {reasons.map(reason=>userReason(reason,policy)).join("；") || "当前路网覆盖内未找到连接"}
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
              起终点 OSM 节点 {nodes.origin} → {nodes.destination}。模型{" "}
              {result.method}，路网 {result.networkVersion}，政策版本{" "}
              {result.policyVersion}。{result.request.searchVersion==='event-label-v2' && '小图在预算内逐秒展开，武汉图保留有限候选。'}
            </p>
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
            <button onClick={save}>导出本次实验 JSON</button>
          </details>
        </section>
      )}
      <CohortResults />
    </main>
  );
}
