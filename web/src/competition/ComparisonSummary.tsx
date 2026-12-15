import { names, difference } from "./presentation";
import { statusLabels, type statusBreakdown } from "./customBatch";

export function Completion({
  total,
  completed,
  breakdown,
}: {
  total: number;
  completed: number[];
  breakdown?: ReturnType<typeof statusBreakdown>;
}) {
  return (
    <section className="completion-plot" aria-label="按方案比较任务完成情况">
      <header>
        <h3>运输任务完成情况</h3>
        <span>
          总计 <b>{total}</b> 项
        </span>
      </header>
      {completed.map((n, i) => (
        <div className="completion-row" key={i}>
          <div>
            <span>
              {names[i]}
            </span>
            <b>
              {n} / {total}
            </b>
          </div>
          <div className="completion-track" aria-hidden="true">
            <i style={{ width: (total ? (n / total) * 100 : 0) + "%" }} />
          </div>
          <small>
            完成率 {total ? (100 * n / total).toFixed(1) + "%" : "—"}
            {breakdown ? (Object.keys(statusLabels) as (keyof typeof statusLabels)[])
              .filter(key => key !== "feasible" && breakdown[i][key] > 0)
              .map(key => <span key={key}> · {statusLabels[key]} {breakdown[i][key]} 项</span>)
              : total > n && ` · ${total - n} 项未得到方案（归档未细分原因）`}
          </small>
        </div>
      ))}
    </section>
  );
}
export function ComparisonSummary({
  items,
  total,
  selected,
}: {
  items: { n: number; kg: number | null; estimated?:number; km: number; seconds: number }[];
  total?: number;
  selected?: number;
}) {
  const extent = Math.max(
    ...items.map(d => Math.abs(d.kg ?? 0)),
    0,
  );
  return (
    <section className="impact-comparison" aria-label="共同可行任务排放变化">
      {items.map((d, i) => (
        <article
          key={i}
          data-current={
            selected === undefined
              ? undefined
              : selected === 2
                ? i === 1
                : i === 0
          }
        >
          <div className="impact-caption">
            <h3>{i ? "优化带来的变化" : "政策带来的影响"}</h3>
            <span>
              {i ? '执行政策 → 优化调度' : '基准 → 执行政策'}
            </span>
          </div>
          {d.n && d.kg !== null ? (
            <>
              <div
                className={
                  "impact-amount " +
                  (d.kg > 0 ? "delta-up" : d.kg < 0 ? "delta-down" : "")
                }
              >
                <strong>
                  {Math.abs(d.kg) < 0.005 ? '0.00' : (d.kg > 0 ? '+' : '') + d.kg.toFixed(2)}
                </strong>
                <span>kg CO₂</span>
              </div>
              <div className="impact-axis" aria-hidden="true">
                <i
                  className={d.kg < 0 ? "negative" : "positive"}
                  style={{
                    width: (extent ? (Math.abs(d.kg) / extent) * 50 : 0) + "%",
                  }}
                />
              </div>
              <p>
                {i ? "优化路线与发车后，相比只执行政策，" : "实施假设政策后，相比基准，"}{d.estimated !== undefined && d.estimated < d.n ? "双侧可核算任务" : "同批可完成任务"}的估算排放{difference(d.kg, "kg CO₂")}。行驶里程
                {difference(d.km, "km")}，总耗时
                {difference(d.seconds / 60, "分钟")}。
              </p>
            </>
          ) : (
            <p>{d.n ? "共同完成的任务缺少可配对的排放估算，无法比较。请核对车型和能源参数。" : "没有共同完成的任务，无法比较。请检查两种方案的任务完成情况。"}</p>
          )}
          {total !== undefined && (
            <small>
              共同完成 {d.n} / {total} 项
            </small>
          )}
        </article>
      ))}
    </section>
  );
}
