import {FieldMenu} from '../components/FieldMenu'
import {ExportAction} from '../app/GlassActions'
import { accountingCoverage } from "./accountingCoverage";
import { Fragment } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { taskLabel, useAssessment } from "./assessment";
import { downloadJson } from "./download";
import { names } from "./presentation";
import { ComparisonSummary, Completion } from "./ComparisonSummary";
import { ArchiveAudit } from "./CarbonAuditPanel";
import "./lab.css";

const format = (n: number) =>
  n.toLocaleString("zh-CN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
const signed = (n: number) => Math.abs(n) < 0.005 ? format(0) : (n > 0 ? "+" : "") + format(n);
const exportNames = ["S0 基准", "S1 政策", "S2 低碳调度"];

export function EnergyAssessment() {
  const { report, failed, retry } = useAssessment();
  const [params, setParams] = useSearchParams();
  if (!report)
    return (
      <section className="content-card">
        <p role="status">
          {failed ? "历史实验文件未能加载，暂时无法展示评估。请检查本地资源后重试。" : "正在读取历史实验…"}
        </p>
        {failed && <button onClick={retry}>重试读取</button>}
      </section>
    );
  const variant = params.get("variant") || "reference";
  const group = Object.hasOwn(report.variants, variant)
    ? report.variants[variant]
    : undefined;
  if (!group)
    return (
      <p>
        历史记录中没有该组实验，无法显示结果。请切换到参考假设。<Link to="/scenarios?view=energy">查看参考假设</Link>
      </p>
    );
  const task = params.get("task") || Object.keys(group.tasks)[0];
  const record = Object.hasOwn(group.tasks, task)
    ? group.tasks[task]
    : undefined;
  function select(key: string, value: string) {
    const next = new URLSearchParams(params);
    next.set(key, value);
    setParams(next);
  }
  const route = "/routing?" + new URLSearchParams({ variant, task });
  if (import.meta.env.MODE === "d5" && params.get("archive") !== "raw")
    return <section className="content-card wf-lab assessment">
      <div className="lab-head"><label>实验假设 <FieldMenu value={variant} onChange={e=>select("variant",e.target.value)}>
        {Object.entries(report.variants).map(([key,v])=><option key={key} value={key}>{v.label}</option>)}
      </FieldMenu></label><Link to={"/assessment?"+new URLSearchParams({view:"energy",variant,archive:"raw"})}>查看 D4 原始归档与八组敏感性对照</Link></div>
      <ArchiveAudit key={variant} report={report} variant={variant}/>
    </section>;
  return (
    <section className="content-card wf-lab assessment">
      <div className="lab-head">
        <div>
          <h2>政策影响与优化结果</h2>
          <p>
            第二轮固定合成实验 · {report.count} 笔运输任务 · 同一武汉有向路网
          </p>
        </div>
        <label>
          实验假设
          <FieldMenu
            value={variant}
            onChange={(e) => select("variant", e.target.value)}
          >
            {Object.entries(report.variants).map(([key, v]) => (
              <option key={key} value={key}>
                {v.label}
              </option>
            ))}
          </FieldMenu>
        </label>
      </div>
      <div className="evaluation-spread">
        <ComparisonSummary
          total={report.count}
          items={group.delta.map((d, i) => {
            let km = 0,
              seconds = 0;
            for (const t of Object.values(group.tasks)) {
              const a = t.outcomes[i],
                b = t.outcomes[i + 1];
              if (a && b) {
                km += b.km - a.km;
                seconds += b.driveS + b.waitS - a.driveS - a.waitS;
              }
            }
            return { n: d.paired, kg: d.kg, km, seconds };
          })}
        />
        <Completion
          completed={group.scenarios.map((s) => s.completed)}
          total={report.count}
        />
      </div>
      <p>
        变化量只汇总两种方案都能完成的任务。等待计入总耗时，未完成任务不计作减排。
      </p>
      <details>
        <summary>查看未得到方案的任务</summary>
        <p>
          归档保存了每项任务的完成情况。打开任务路线可查看按原参数重新计算的原因。
        </p>
        {Object.entries(group.tasks)
          .filter(([, t]) => t.outcomes.some((p) => !p))
          .map(([id, t]) => (
            <p key={id}>
              <Link
                to={"/routing?" + new URLSearchParams({ variant, task: id })}
              >
                {taskLabel(t)}
              </Link>{" "}
              · {names.filter((_, i) => !t.outcomes[i]).join("、")}未得到方案
            </p>
          ))}
        {group.scenarios.every((s) => s.infeasible === 0) && (
          <p>全部方案均能完成所有任务。</p>
        )}
      </details>
      <details>
        <summary>详细数据</summary>
        <div className="table-scroll">
          <h3>各方案已完成任务合计</h3>
          <table>
            <thead>
              <tr>
                {[
                  "情景",
                  "可行 / 全部",
                  "未得到方案（原因未记录）",
                  "里程 km",
                  "驾驶 h",
                  "等待 h",
                  "总耗时 h",
                  "柴油 L",
                  "电能 kWh",
                  "估算 kg CO₂",
                ].map((x) => (
                  <th key={x}>{x}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {group.scenarios.map((s, i) => (
                <tr key={i}>
                  <th>
                    {names[i]} · S{i}
                  </th>
                  <td>
                    {s.completed} / {report.count}
                  </td>
                  <td>{s.infeasible}</td>
                  {[
                    s.km,
                    s.driveS / 3600,
                    s.waitS / 3600,
                    s.totalS / 3600,
                    s.fuelL,
                    s.electricKwh,
                    s.kg,
                  ].map((x, j) => (
                    <td key={j}>{format(x)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          <p>
            情景合计包含各自完成的任务。上方变化量只对两个情景均可行的同一笔任务求差，再汇总。
          </p>
        </div>
      </details>
      <div className="lab-controls">
        <label>
          实验任务
          <FieldMenu value={task} onChange={(e) => select("task", e.target.value)}>
            {!record && <option value={task}>任务未收录，请重新选择</option>}
            {Object.entries(group.tasks).map(([id, r]) => (
              <option key={id} value={id}>
                {taskLabel(r)}
              </option>
            ))}
          </FieldMenu>
        </label>
        {record && (
          <Link className="assessment-link" to={route}>
            查看任务路线与结果 →
          </Link>
        )}
      </div>
      {record && (
        <p>
          {names
            .map(
              (name, i) =>
                name +
                " " +
                (record.outcomes[i]
                  ? format(record.outcomes[i]!.kg) + " kg CO₂"
                  : "未得到方案，存档未记原因。请查看任务路线复核"),
            )
            .join("　·　")}
        </p>
      )}
      <details>
        <summary>八组假设的敏感性对照</summary>
        <table>
          <thead>
            <tr>
              <th>实验假设</th>
              <th>S0 / S1 / S2 完成数（各组共 {report.count} 项）</th>
              <th>S1−S0 kg CO₂</th>
              <th>共同完成（项）</th>
              <th>S2−S1 kg CO₂</th>
              <th>共同完成（项）</th>
            </tr>
          </thead>
          <tbody>
            {Object.entries(report.variants).map(([key, v]) => (
              <tr key={key}>
                <th>{v.label}</th>
                <td>{v.scenarios.map(s=>s.completed).join(" / ")}</td>
                {v.delta.map((d, i) => (
                  <Fragment key={i}>
                    <td>{signed(d.kg)}</td>
                    <td>{d.paired}</td>
                  </Fragment>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </details>
      <p>
        合成任务按参考参数估算，柴油计燃烧排放，电能计发电排放。真实准入、油耗及电网因子尚待核验。
      </p>
      <details>
        <summary>实验技术信息与溯源</summary>{" "}
        <ExportAction
          onAction={() =>
            downloadJson("WUHAN-FLOW-合成节能评估.json", {
              source: report.source,
              model: report.model,
              network: report.network,
              sourceSha256: report.sourceSha256,
              variant,
              label: group.label,
              totalTasks: report.count,
              scenarioOrder: exportNames,
              scenarios: group.scenarios,
              statusCounts: group.scenarios.map(s => ({feasible:s.completed, unknown:report.count-s.completed})),
              statusNote: "原归档中的 infeasible 是未得到方案数，归档未记录分类原因。",
              accountingCoverage: [0,1].map(from => accountingCoverage(Object.values(group.tasks).map(task => task.outcomes), from, from+1)),
              pairedChanges: {
                "S1-S0": group.delta[0],
                "S2-S1": group.delta[1],
              },
              tasks: group.tasks,
              units: {km:"km",driveS:"s",waitS:"s",kg:"kg CO₂",electricKwh:"kWh",fuelL:"L"},
              selectedTask: record ? { id: task, ...record } : null,
            })
          }
        >
          导出评估 JSON
        </ExportAction>
        <p>来源 SHA-256 {Object.values(report.sourceSha256).join(" / ")}</p>
        <p>
          模型 {report.model} · 路网 {report.network} · LT-01
          演示规则。行驶按道路等级估速，等待用量按场站延迟时长计算。柴油和电能分别核算，车辆载荷、真实准入资格、油耗与电网因子尚待标定。
        </p>
        {record && (
          <small>
            所选任务采用 {record.request.baseRate}{" "}
            {record.request.energy === "fuel" ? "L" : "kWh"}/100 km，排放因子{" "}
            {record.request.carbonFactor.toFixed(3)} kg CO₂/
            {record.request.energy === "fuel" ? "L" : "kWh"}，等待用量{" "}
            {record.request.idleRate}/h。结果仅适用于本组任务与参数。
          </small>
        )}
      </details>
    </section>
  );
}
