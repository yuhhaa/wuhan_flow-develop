import { accountingCoverage } from "./accountingCoverage";
import {terms} from "../components/terminology";
import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { defaultPolicy, fingerprint } from "./customPolicy";
import { Checks, classOptions, PolicyDrawer } from "./PolicyDrawer";
import {
  parseMinute,
  pairNames,
  summary,
  userReason,
  vehicles,
  names,
  localClock,
} from "./presentation";
import { Completion, ComparisonSummary } from "./ComparisonSummary";
import { defaults, pairs, type Request, validateRequest } from "./planner";
import {
  referenceSpec,
  tasks,
  type BatchSpec,
  type BatchResult,
} from "./customBatch";
import { downloadJson } from "./download";

function pairedExport(group: BatchResult['variants'][number], from: 0 | 1, unit: string) {
  const d = (from === 0 ? group.summary.policy : group.summary.optimization).totals;
  const coverage = accountingCoverage(group.rows.map(row => row.outcomes.map(o => o.plan)), from, from + 1);
  return {共同完成任务数:coverage.common,双侧可核算数:coverage.bothEstimated,共同完成任务中可核算比例:coverage.shareOfCommon,全部任务中可核算比例:coverage.shareOfAll, '估算排放变化（kg CO₂）':coverage.differenceKg, '里程变化（km）': d?.km ?? null, '含等待的总耗时变化（秒）':d?.elapsed ?? null, '等待时间变化（秒）':d?.wait ?? null, [`等待能耗变化（${unit}）`]:d?.waitEnergy ?? null, [`总能耗变化（${unit}）`]:d?.energy ?? null};
}
function initial(request: string | null) {
  let q = defaults;
  if (request) {
    q = JSON.parse(request);
    validateRequest(q);
  }
  return {
    ...referenceSpec(q.customPolicy ?? defaultPolicy(q.date), q.date),
    base: {
      ...q,
      origin: undefined,
      destination: undefined,
      customPolicy: undefined,
    },
  };
}
const sessionKey = "wf-custom-experiment-ui-v1";
export function CustomExperiment() {
  const [params] = useSearchParams();
  const [seed] = useState(() => {
    try {
      const source = params.get("request");
      let saved;
      try {
        saved = JSON.parse(sessionStorage.getItem(sessionKey) ?? "null");
      } catch {
        /* Browser storage is optional. */
      }
      if (saved && saved.source === source && saved.spec?.policy)
        return {
          spec: saved.spec as BatchSpec,
          error: "",
          saved: saved.result as BatchResult | undefined,
          variant: Number(saved.variant) === 1 ? 1 : 0,
          expected: typeof saved.expected === "string" ? saved.expected : "",
        };
      return { spec: initial(source), error: "" };
    } catch {
      return {
        spec: initial(null),
        error: "传入需求格式无效，请核对实验配置。",
      };
    }
  });
  const [spec, setSpec] = useState<BatchSpec>(seed.spec),
    [extraTime, setExtraTime] = useState("09:00"),
    [manual, setManual] = useState(false);
  const source = params.get("request");
  const remember = (
    next: BatchSpec,
    r?: BatchResult,
    variant = 0,
    expected = "",
  ) => {
    try {
      sessionStorage.setItem(
        sessionKey,
        JSON.stringify({ source, spec: next, result: r, variant, expected }),
      );
    } catch {
      try {
        sessionStorage.setItem(
          sessionKey,
          JSON.stringify({ source, spec: next, expected }),
        );
      } catch {
        /* storage unavailable */
      }
    }
  };
  const [drawer, setDrawer] = useState(false),
    [result, setResult] = useState<BatchResult | null>(null),
    [variant, setVariant] = useState(0);
  const [message, setMessage] = useState(seed.error),
    [busy, setBusy] = useState(false),
    [expected, setExpected] = useState(seed.expected ?? "");
  const revision = useRef(0);
  const [search, setSearch] = useState("");
  const resultsHeading = useRef<HTMLHeadingElement>(null);
  const focusNewResult = useRef(false);
  useEffect(() => {
    if (result && focusNewResult.current) {
      resultsHeading.current?.focus({ preventScroll: true });
      resultsHeading.current?.scrollIntoView({
        block: "start",
        behavior: matchMedia("(prefers-reduced-motion: reduce)").matches
          ? "instant"
          : "smooth",
      });
      focusNewResult.current = false;
    }
  }, [result]);
  useEffect(() => {
    let live = true;
    const at = revision.current;
    if (seed.saved) {
      const { fingerprint: id, ...record } = seed.saved;
      void fingerprint(record)
        .then((hash) => {
          if (live && revision.current === at && hash === id) {
            setVariant(seed.variant ?? 0);
            setResult(seed.saved!);
            setMessage("已恢复上次完成的实验");
          }
        })
        .catch(() => {});
    }
    return () => {
      live = false;
    };
  }, [seed]);
  const worker = useRef<Worker | null>(null);
  useEffect(() => () => worker.current?.terminate(), []);
  const stop = () => {
    worker.current?.terminate();
    worker.current = null;
    setBusy(false);
  };
  const change = (next: BatchSpec) => {
    revision.current++;
    stop();
    setResult(null);
    setExpected("");
    setMessage("");
    setSpec(next);
    remember(next);
  };
  const base = (patch: Partial<Request>) =>
    change({ ...spec, base: { ...spec.base, ...patch } });
  const run = () => {
    revision.current++;
    try {
      const input = spec;
      tasks(input);
      setResult(null);
      setMessage("正在读取本地路网…");
      setBusy(true);
      const w = new Worker(new URL("./planner.worker.ts", import.meta.url), {
        type: "module",
      });
      worker.current = w;
      w.onmessage = ({ data }) => {
        if (worker.current !== w) return;
        if (data.progress) {
          setMessage(
            "已完成 " + data.progress + " / " + data.total + " 组求解",
          );
          return;
        }
        stop();
        if (data.error) {
          setMessage(data.error);
          return;
        }
        setVariant(0);
        focusNewResult.current = true;
        setResult(data.batch);
        remember(input, data.batch);
        setMessage(
          expected
            ? expected === data.batch.fingerprint
              ? "复算指纹一致"
              : "复算指纹不同，请核对模型、路网及参数"
            : "计算完成",
        );
      };
      w.onerror = () => {
        if (worker.current === w) {
          stop();
          setMessage("批量计算中断，请重试");
        }
      };
      w.postMessage({ kind: "batch", spec: input });
    } catch (e) {
      stop();
      setMessage((e as Error).message);
    }
  };
  const group = result?.variants[variant],
    unit = spec.base.energy === "electric" ? "kWh" : "L";
  const reference = spec.base.energy === "electric" ? 100 : 24;
  const mode = manual
    ? "custom"
    : spec.base.baseRate === reference
      ? "default"
      : spec.base.baseRate === reference * 1.2
        ? "high"
        : "custom";
  return (
    <section className="wf-lab product-form experiment-studio">
      <div className="lab-head">
        <div>
          <h2>实验配置</h2>
          <p>
            用同一批运输任务比较实施限行及调整发车后的变化。每个任务都计入完成率。
          </p>
        </div>
      </div>
      <div className="experiment-inputs">
        <div className="task-picker">
          <header>
            <h3>运输任务</h3>
            <span>已选 {spec.pairs.length} 组</span>
          </header>
          <input
            type="search"
            aria-label="搜索运输任务"
            placeholder="搜索道路或片区"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <Checks
            label="可选运输任务"
            options={pairs
              .map((_, i) => [i, pairNames[i]] as const)
              .filter(([, name]) => name.includes(search.trim()))}
            value={spec.pairs}
            onChange={(v) => change({ ...spec, pairs: v })}
          />
          {pairNames.every((n) => !n.includes(search.trim())) && (
            <p>没有匹配的运输任务。</p>
          )}
        </div>
        <div className="experiment-settings">
          <h3>车辆与发车安排</h3>
          <div className="batch-inputs">
            <Checks
              label="车辆类型"
              options={classOptions}
              value={spec.classes}
              onChange={(v) => change({ ...spec, classes: v })}
            />
            <label>
              动力类型
              <select
                value={spec.base.energy}
                onChange={(e) => {
                  const electric = e.target.value === "electric";
                  setManual(false);
                  base({
                    energy: electric ? "electric" : "fuel",
                    baseRate: electric ? 100 : 24,
                    carbonFactor: electric ? 0.55 : 2.65,
                    idleRate: 0,
                  });
                }}
              >
                <option value="fuel">柴油</option>
                <option value="electric">纯电</option>
              </select>
            </label>
            <label>
              运输日期
              <input
                type="date"
                value={spec.base.date}
                onChange={(e) => base({ date: e.target.value })}
              />
            </label>
          </div>
          <fieldset className="time-list">
            <legend>计划发车时间（上海）</legend>
            {spec.times.map((t, i) => (
              <button
                key={i}
                aria-label={"移除 " + localClock(t)}
                onClick={() =>
                  change({
                    ...spec,
                    times: spec.times.filter((_, j) => i !== j),
                  })
                }
              >
                {localClock(t)} ×
              </button>
            ))}
            <input
              aria-label="新增发车时间"
              type="time"
              value={extraTime}
              onChange={(e) => setExtraTime(e.target.value)}
            />
            <button
              onClick={() => {
                const t = parseMinute(extraTime) * 60;
                if (!Number.isFinite(t) || spec.times.includes(t)) {
                  setMessage("请选择尚未添加的有效时刻");
                  return;
                }
                change({ ...spec, times: [...spec.times, t] });
              }}
            >
              添加时间
            </button>
          </fieldset>
          <div className="policy-strip">
            <div>
              <h3>
                政策方案 <small>假设政策</small>
              </h3>
              {spec.policy.rules
                .filter((r) => r.enabled)
                .map((r) => (
                  <p key={r.id}>{summary(r)}</p>
                ))}
              {!spec.policy.rules.some((r) => r.enabled) && (
                <p>本实验未启用限行规则。</p>
              )}
            </div>
            <button onClick={() => setDrawer(true)}>政策设置</button>
          </div>
          <details>
            <summary>高级计算设置</summary>
            <label>发车搜索版本<select value={spec.base.searchVersion??'legacy'} onChange={e=>base({searchVersion:e.target.value==='event-v1'?'event-v1':undefined})}><option value="legacy">归档基线 · 五分钟网格</option><option value="event-v1">实验对照 · 加入政策切换与送达边界</option></select></label>
            <div className="form-grid">
              <label>
                行驶用量方案
                <select
                  value={mode}
                  onChange={(e) => {
                    setManual(e.target.value === "custom");
                    if (e.target.value !== "custom")
                      base({
                        baseRate:
                          reference * (e.target.value === "high" ? 1.2 : 1),
                      });
                  }}
                >
                  <option value="default">默认估算</option>
                  <option value="high">较高行驶用量（+20%）</option>
                  <option value="custom">自定义参数</option>
                </select>
              </label>
              {(
                [
                  ["baseRate", "参考行驶用量（" + unit + "/100 km）"],
                  ["idleRate", "场站等待用量（" + unit + "/小时）"],
                  ["carbonFactor", "排放因子（kg CO₂/" + unit + "）"],
                  ["speedPenalty", "速度偏离修正系数"],
                  ["window", terms.window],
                  ["deadline", terms.deadline],
                  ["maxDetour", "比原始路线最多多走（%）"],
                ] as const
              ).map(([k, label]) => (
                <label key={k}>
                  {label}
                  <input
                    type="number"
                    step="any"
                    value={Number.isFinite(spec.base[k]) ? spec.base[k] : ""}
                    onChange={(e) => {
                      if (k === "baseRate") setManual(true);
                      base({ [k]: e.target.valueAsNumber });
                    }}
                  />
                </label>
              ))}
            </div>
            <p>
              行驶用量方案只替换参考行驶用量，自定义保留当前值。切换动力类型会采用新动力的参考行驶用量、排放因子和零等待用量。0{" "}
              {unit}/小时表示假设场站熄火。
            </p>
            <p>
              参数来自工程演示模型。柴油计燃烧排放，电能计发电排放。每批另按所选行驶用量提高
              20% 复算敏感性。
            </p>
          </details>
          <div className="lab-controls">
            <button className="lab-primary" disabled={busy} onClick={run}>
              开始分析
            </button>
            {busy && (
              <button
                onClick={() => {
                  stop();
                  setMessage("已取消");
                }}
              >
                取消计算
              </button>
            )}
            <span>
              {spec.pairs.length * spec.classes.length * spec.times.length}{" "}
              项运输任务
            </span>
            <output role="status">{userReason(message, spec.policy)}</output>
          </div>
        </div>
      </div>
      <details>
        <summary>保存与打开实验</summary>
        <div className="lab-controls">
          {" "}
          <label>
            打开已保存实验
            <input
              type="file"
              accept=".json"
              onChange={async (e) => {
                const f = e.target.files?.[0];
                if (!f) return;
                try {
                  if (f.size > 8e6) throw Error("实验文件过大");
                  const r = JSON.parse(await f.text()) as BatchResult;
                  if (
                    r.schema !== "wuhan-custom-batch-v1" ||
                    !/^[a-f0-9]{64}$/.test(r.fingerprint)
                  )
                    throw Error("实验文件格式无效");
                  const { fingerprint: stored, ...record } = r;
                  if ((await fingerprint(record)) !== stored)
                    throw Error("文件内容与保存的结果指纹不一致");
                  tasks(r.spec);
                  change(r.spec);
                  setExpected(r.fingerprint);
                  remember(r.spec, undefined, 0, r.fingerprint);
                  setManual(false);
                  setMessage("已载入配置，请计算以核对指纹");
                } catch (err) {
                  setMessage((err as Error).message);
                }
              }}
            />
          </label>
          {result && (
            <button onClick={() => downloadJson("自定义政策实验.json", result)}>
              导出完整复现文件（JSON）
            </button>
          )}
        </div>
      </details>
      {drawer && (
        <PolicyDrawer
          batch
          initial={spec.policy}
          date={spec.base.date}
          onClose={() => setDrawer(false)}
          onApply={(policy) => {
            change({ ...spec, policy });
            setDrawer(false);
          }}
        />
      )}
      {result && group && (
        <>
          <div className="lab-head">
            <h2 ref={resultsHeading} tabIndex={-1}>
              分析结果
            </h2>
            <button onClick={()=>downloadJson("运输实验结果摘要.json",{任务数:group.rows.length,方案顺序:names,完成数:group.summary.completed,未完成数:group.summary.completed.map(n=>group.rows.length-n),政策相对基准:pairedExport(group,0,unit),优化相对政策:pairedExport(group,1,unit),说明:"各组按两方案共同完成的任务计算。没有共同任务时变化值留空。",用量假设:group.label,数据性质:"合成运输任务，参考参数估算"})}>下载实验结果</button>
            <label>
              比较用量假设
              <select
                value={variant}
                onChange={(e) => {
                  setVariant(+e.target.value);
                  remember(spec, result, +e.target.value);
                }}
              >
                {result.variants.map((v, i) => (
                  <option key={i} value={i}>
                    {v.label}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {result.overlaps.map((x) => (
            <p key={x}>{userReason(x, spec.policy)}</p>
          ))}
          <div className="evaluation-spread">
            <ComparisonSummary
              total={group.rows.length}
              items={[group.summary.policy, group.summary.optimization].map(
                (d) => ({
                  n: d.n,
                  kg: d.totals?.kg ?? 0,
                  km: d.totals?.km ?? 0,
                  seconds: d.totals?.elapsed ?? 0,
                }),
              )}
            />
            <Completion
              total={group.rows.length}
              completed={group.summary.completed}
            />
          </div>
          {group.rows.some((r) => r.outcomes.some((o) => !o.plan)) && (
            <p>
              未完成原因包括
              {[
                ...new Set(
                  group.rows.flatMap((r) =>
                    r.outcomes.flatMap((o) =>
                      o.plan
                        ? []
                        : o.reasons.map((s) => userReason(s, spec.policy)),
                    ),
                  ),
                ),
              ].join("、")}
              。未完成任务不参与排放差值计算。
            </p>
          )}
          <details>
            <summary>任务清单与未完成原因</summary>
            {group.rows.map((r) => (
              <p key={r.id}>
                <Link
                  to={
                    "/routing?" +
                    new URLSearchParams({ request: JSON.stringify(r.request) })
                  }
                >
                  {pairNames[r.request.pair]} ·{" "}
                  {vehicles[r.request.vehicleClass]} ·{" "}
                  {localClock(r.request.departure)}
                </Link>
                　
                {r.outcomes
                  .map(
                    (o, i) =>
                      names[i] +
                      " " +
                      (o.plan
                        ? "可行"
                        : [
                            ...new Set(
                              o.reasons.map((s) => userReason(s, spec.policy)),
                            ),
                          ].join(" / ")),
                  )
                  .join("；")}
              </p>
            ))}
          </details>
          <details>
            <summary>详细数据</summary>
            <div className="table-scroll">
              {" "}
              <table>
                <thead>
                  <tr>
                    {[
                      "配对",
                      "共同可行",
                      "Δ CO₂ kg",
                      "Δ km",
                      "Δ 总分钟",
                      "Δ 等待分钟",
                      "Δ 等待 " + unit,
                      "Δ 总用量 " + unit,
                    ].map((x) => (
                      <th key={x}>{x}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {[group.summary.policy, group.summary.optimization].map(
                    (v, i) => (
                      <tr key={i}>
                        <th>{i ? "S2−S1" : "S1−S0"}</th>
                        <td>{v.n}</td>
                        {v.totals ? (
                          [
                            v.totals.kg,
                            v.totals.km,
                            v.totals.elapsed / 60,
                            v.totals.wait / 60,
                            v.totals.waitEnergy,
                            v.totals.energy,
                          ].map((n, j) => <td key={j}>{n.toFixed(3)}</td>)
                        ) : (
                          <td colSpan={6}>无共同可行任务</td>
                        )}
                      </tr>
                    ),
                  )}
                </tbody>
              </table>
            </div>
          </details>
          <details>
            <summary>实验技术信息与溯源</summary>
            <p>
              路网 {result.network} · 模型 {result.model}
            </p>
            <p>
              结果 SHA-256 <code>{result.fingerprint}</code>
            </p>
            <p>
              导出保留任务、参数、政策版本、参考面与路线指纹。打开实验后可重新计算并核对。
            </p>
          </details>
          <p>以上为合成任务的估算值，适用于本次任务、候选路线和参考参数。</p>
        </>
      )}
    </section>
  );
}
