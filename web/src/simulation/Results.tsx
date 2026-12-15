import { metrics, signedValue } from "../components/terminology";
import type { dailyMetrics } from "./daily";
export type Metrics = ReturnType<typeof dailyMetrics>;
const rows = Object.entries(metrics) as [
  keyof typeof metrics,
  (typeof metrics)[keyof typeof metrics],
][];
export function ComparisonTable({
  baseline,
  policy,
}: {
  baseline: Metrics;
  policy: Metrics;
}) {
  const fmt = (v: number | null) =>
    v === null
      ? "缺少属性"
      : v.toLocaleString("zh-CN", { maximumFractionDigits: 2 });
  return (
    <div className="table-scroll">
      <table className="result-table">
        <thead>
          <tr>
            <th>指标 / 单位</th>
            <th>基准情景</th>
            <th>政策情景</th>
            <th>政策 − 基准</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(([k, { label, unit }]) => {
            const a = baseline[k] as number | null,
              b = policy[k] as number | null;
            return (
              <tr key={k}>
                <td>
                  {label} <small>{unit}</small>
                </td>
                <td>{fmt(a)}</td>
                <td>{fmt(b)}</td>
                <td>{signedValue(a === null || b === null ? null : b - a)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
