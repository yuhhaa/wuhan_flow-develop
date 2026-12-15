import {FieldMenu} from '../components/FieldMenu'
import { useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  archiveInput,
  auditCsv,
  batchInput,
  carbonAudit,
  type CarbonAudit,
} from "./carbonAudit";
import type { Assessment } from "./assessment";
import type { BatchResult } from "./customBatch";
import { downloadFile, downloadJson } from "./download";
import "./carbonAudit.css";

const n = (x: number | null, digits = 2) =>
  x === null
    ? "数据不足"
    : x.toLocaleString("zh-CN", {
        maximumFractionDigits: digits,
        minimumFractionDigits: digits,
      });
const pct = (x: number | null) =>
  x === null ? "数据不足" : n(x * 100, 1) + "%";
const hours = (s: number | null) => (s === null ? null : s / 3600);
const labels = ["原时刻基准", "按原时刻执行政策", "路线与发车优化"];
const classes: Record<string, string> = {
  light: "轻型",
  medium: "中型",
  heavy: "重型",
  unknown: "未知",
};
function reduction(x: number | null) {
  return x === null
    ? "数据不足"
    : x === 0
      ? "持平"
      : (x > 0 ? "减少 " : "增加 ") + n(Math.abs(x), 3) + " kg CO₂";
}
function change(x: number | null, unit: string) {
  return x === null
    ? "数据不足"
    : x === 0
      ? "持平"
      : (x > 0 ? "增加 " : "减少 ") + n(Math.abs(x)) + unit;
}

export function ArchiveAudit({
  report,
  variant,
}: {
  report: Assessment;
  variant: string;
}) {
  const input = useMemo(() => archiveInput(report, variant), [report, variant]);
  return (
    <AuditPanel
      input={input}
      route={(id) => "/routing?" + new URLSearchParams({ variant, task: id })}
    />
  );
}
export function BatchAudit({
  batch,
  variant,
}: {
  batch: BatchResult;
  variant: number;
}) {
  const input = useMemo(() => batchInput(batch, variant), [batch, variant]);
  return (
    <AuditPanel
      input={input}
      route={(id) =>
        "/routing?" +
        new URLSearchParams({
          request: JSON.stringify(
            input.tasks.find((t) => t.id === id)?.request,
          ),
        })
      }
    />
  );
}

function AuditPanel({
  input,
  route,
}: {
  input: ReturnType<typeof archiveInput> | ReturnType<typeof batchInput>;
  route: (id: string) => string;
}) {
  const [vehicle, setVehicle] = useState("all");
  const audit = useMemo(() => carbonAudit(input, vehicle), [input, vehicle]);
  const [scope, setScope] = useState("all"),
    [page, setPage] = useState(0);
  const details = useRef<HTMLDetailsElement>(null);
  const scopeIds = scope.split("−");
  const rows = audit.ledger.filter(
    (r) => scope === "all" || scopeIds.includes(r.scenario),
  );
  const limit = 18,
    pages = Math.max(1, Math.ceil(rows.length / limit)),
    current = Math.min(page, pages - 1);
  function drill(scope: string) {
    setScope(scope);
    setPage(0);
    if (details.current) {
      details.current.open = true;
      details.current.scrollIntoView({ block: "start" });
    }
  }
  const maxReduction = Math.max(
    0,
    ...audit.comparisons.map((p) => Math.abs(p.reductionKg ?? 0)),
  );
  const metrics: [string, (s: CarbonAudit["scenarios"][number]) => string][] = [
    ["运输需求 / 项", (s) => String(s.demand)],
    ["已完成 / 项", (s) => String(s.completed)],
    ["完成率", (s) => pct(s.completionRate)],
    ["行驶里程 / km", (s) => n(s.km)],
    ["驾驶时间 / h", (s) => n(hours(s.driveS))],
    ["等待时间 / h", (s) => n(hours(s.waitS))],
    [
      "柴油 / L",
      (s) =>
        s.fuelL === null &&
        !audit.ledger.some(
          (r) => r.scenario === s.scenario && r.completed && r.unit === "L",
        )
          ? "无已完成柴油任务"
          : n(s.fuelL),
    ],
    [
      "电能 / kWh",
      (s) =>
        s.electricKwh === null &&
        !audit.ledger.some(
          (r) => r.scenario === s.scenario && r.completed && r.unit === "kWh",
        )
          ? "无已完成纯电任务"
          : n(s.electricKwh),
    ],
    ["已核算 CO₂ / kg", (s) => n(s.kg, 3)],
    [
      "可核算 / 需求",
      (s) => s.accounted + " / " + s.demand + " · " + pct(s.coverage),
    ],
  ];
  return (
    <section className="carbon-audit" aria-label="三方案碳排放核算">
      <header>
        <div>
          <h2>三方案碳排放核算</h2>
          <details>
            <summary>数据来源与实验版本</summary>
            {audit.source} · {audit.variant} · {audit.network} · 实验编号 {audit.experiment.slice(0, 12)}
          </details>
        </div>
        <label>
          核算车型{" "}
          <FieldMenu
            aria-label="核算车型"
            value={vehicle}
            onChange={(e) => {
              setVehicle(e.target.value);
              setPage(0);
              setScope("all");
            }}
          >
            <option value="all">全部车型</option>
            {Object.entries(classes).map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </FieldMenu>
        </label>
      </header>
      <p>
        当前 {audit.scenarios[0].demand} / {audit.sourceTasks} 项合成运输需求 · 按参考能耗估算
      </p>
      <div className="audit-pairs">
        {audit.comparisons.map((p, i) => (
          <button type="button" key={p.pair} onClick={() => drill(p.pair)}>
            <small>
              {["政策影响", "优化效果", "相对初始基准的净效果"][i]} · {p.pair}
            </small>
            <strong
              className={
                p.reductionKg === null
                  ? ""
                  : p.reductionKg < 0
                    ? "higher"
                    : "lower"
              }
            >
              {reduction(p.reductionKg)}
            </strong>
            <span className="audit-axis" aria-hidden="true">
              <i
                className={(p.reductionKg ?? 0) < 0 ? "higher" : "lower"}
                style={{
                  width:
                    (maxReduction
                      ? (Math.abs(p.reductionKg ?? 0) / maxReduction) * 50
                      : 0) + "%",
                }}
              />
            </span>
            <span>
              {p.reductionRate === null
                ? p.rateReason
                : p.reductionRate === 0
                  ? "排放持平"
                  : (p.reductionRate > 0 ? "减少 " : "增加 ") +
                    pct(Math.abs(p.reductionRate))}
            </span>
            <small>
              共同完成 {p.common} · 双侧可核算 {p.accounted} / {p.demand} 项
            </small>
          </button>
        ))}
      </div>
      <div className="table-scroll">
        <table>
          <caption>各方案实际完成量与核算范围</caption>
          <thead>
            <tr>
              <th>指标</th>
              {audit.scenarios.map((s, i) => (
                <th key={s.scenario}>
                  <button onClick={() => drill(s.scenario)}>
                    {s.scenario} · {labels[i]}
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {metrics.map(([name, display]) => (
              <tr key={name}>
                <th>{name}</th>
                {audit.scenarios.map((s) => (
                  <td key={s.scenario}>
                    {display(s)}
                    {(name === "完成率" || name === "可核算 / 需求") &&
                      s.demand > 0 && (
                        <meter
                          min={0}
                          max={s.demand}
                          value={name === "完成率" ? s.completed : s.accounted}
                          aria-label={s.scenario + " " + name}
                        />
                      )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p>
        各列汇总本方案已完成的任务，排放只计有核算依据的行。完成率和核算覆盖率的分母均为当前筛选的全部需求。每组减少率使用该组双侧可核算任务的基准排放合计。三组任务集合可能不同，S2
        相对 S0 的净变化按两者直接配对计算。
      </p>
      <h3>排放变化原因</h3>
      <p>
        按运输请求的参考用量拆分行驶里程、道路速度修正和场站等待。下表正数表示减少，负数表示增加，单位为
        kg CO₂。
      </p>
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              <th>模型内分项</th>
              {audit.comparisons.map((p) => (
                <th key={p.pair}>{p.pair}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {(
              [
                ["参考里程项", "distanceKg"],
                ["道路等级与估计速度修正", "speedMixKg"],
                ["发车前等待用量", "waitKg"],
              ] as const
            ).map(([name, key]) => (
              <tr key={key}>
                <th>{name}</th>
                {audit.comparisons.map((p) => (
                  <td key={p.pair}>
                    <button
                      aria-label={name + " " + p.pair + " 明细"}
                      onClick={() => drill(p.pair)}
                    >
                      {n(p[key], 4)}
                    </button>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <details>
        <summary>核算方法与归因边界</summary>
        <p>
          参考里程项 = km × 每百公里参考用量 ÷ 100 × 因子。等待项 = 等待用量 ×
          因子，固定归档按等待秒与每小时用量还原。速度修正项取原始行驶用量扣除参考里程用量，再乘同一因子。三项能对回原始排放。
        </p>
        <p>
          同一任务在三方案中共用车型、能源和能耗参数。绕行同时影响里程和道路组合；发车时刻可能同时影响可用路线及等待。缺少载重、空驶、逐秒实测速度和怠速观测，无法分别计量这些因素的实际贡献。
        </p>
        <p>
          因子来自每笔请求的 carbonFactor，柴油以 kg CO₂/L、电力以 kg CO₂/kWh
          计。模型 {audit.model} · 核算规则 {audit.rule}
        </p>
      </details>
      <h3>方案解读</h3>
      {audit.comparisons.map((p) => (
        <p key={p.pair}>
          <b>{p.pair}</b>　双侧可核算行程排放{reduction(p.reductionKg)}
          。共同完成行程的里程{change(p.kmChange, " km")}，含等待的耗时
          {change(
            p.driveChangeS !== null && p.waitChangeS !== null
              ? (p.driveChangeS + p.waitChangeS) / 60
              : null,
            " 分钟",
          )}
          。
          {p.common < p.demand &&
            "有 " + (p.demand - p.common) + " 项未共同完成。"}
          {p.accounted < p.common &&
            "有 " + (p.common - p.accounted) + " 项共同完成但核算依据不足。"}
          {audit.scenarios[+p.candidate.slice(1)].completed <
            audit.scenarios[+p.baseline.slice(1)].completed &&
            "本组完成率下降。"}
        </p>
      ))}
      <details ref={details} className="audit-detail">
        <summary>逐任务核算明细 · {rows.length} 行</summary>
        <label>
          明细范围{" "}
          <FieldMenu
            value={scope}
            onChange={(e) => {
              setScope(e.target.value);
              setPage(0);
            }}
          >
            <option value="all">所有方案</option>
            {[
              ...audit.scenarios.map((s) => s.scenario),
              ...audit.comparisons.map((p) => p.pair),
            ].map((v) => (
              <option key={v}>{v}</option>
            ))}
          </FieldMenu>
        </label>
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                {[
                  "任务 / 方案",
                  "核算状态",
                  "里程 km",
                  "能耗",
                  "排放 kg",
                  "因子 / 单位",
                  "里程 / 速度修正 / 等待 kg",
                ].map((l) => (
                  <th key={l}>{l}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.slice(current * limit, (current + 1) * limit).map((r) => (
                <tr key={r.taskId + "/" + r.scenario}>
                  <th>
                    <Link to={route(r.taskId) + "&view=" + r.scenario}>
                      {r.taskId} · {r.scenario}
                    </Link>
                  </th>
                  <td>{r.reason || r.accounting}</td>
                  <td>{n(r.km)}</td>
                  <td>
                    {n(r.energy)} {r.unit}
                  </td>
                  <td>{n(r.kg, 4)}</td>
                  <td>
                    {n(r.factor, 3)} {r.factorUnit}
                  </td>
                  <td>
                    {[r.distanceKg, r.speedMixKg, r.waitKg]
                      .map((v) => n(v, 3))
                      .join(" / ")}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!rows.length && <p>当前车型没有运输需求，可以选择全部车型。</p>}
        <button disabled={!current} onClick={() => setPage(current - 1)}>
          上一页
        </button>{" "}
        {current + 1} / {pages}{" "}
        <button
          disabled={current + 1 >= pages}
          onClick={() => setPage(current + 1)}
        >
          下一页
        </button>
      </details>
      <footer>
        <span>导出当前车型下的全部任务及三个方案</span>
        <button onClick={() => downloadJson("碳排放核算.json", audit)}>
          导出核算 JSON
        </button>
        <button
          onClick={() =>
            downloadFile(
              "碳排放核算.csv",
              auditCsv(audit),
              "text/csv;charset=utf-8",
            )
          }
        >
          导出核算 CSV
        </button>
      </footer>
    </section>
  );
}
