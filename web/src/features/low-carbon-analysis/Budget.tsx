import {FieldMenu} from '../../components/FieldMenu'
import { outcomeText } from './Linkage'
import { useState } from 'react'
import { pct, usage, explain } from '../../lowCarbon/explain'
import { measured } from '../../lowCarbon/facade'
import type { ParetoCandidate } from '../../lowCarbon/contracts'
import { amount, km, decision, outcome, reasons, names, noOptions, type Review, type Patch } from './view'
import css from './analysis.module.css'

function axis(vals: number[], limit: number | null) {
  const low = vals.reduce((a, b) => Math.min(a, b), Infinity),
    high = vals.reduce((a, b) => Math.max(a, b), -Infinity)
  // Keep the sample legible even if a very large limit is entered.
  const span = Math.max(1, high - low)
  const outside = limit !== null && (limit > high + span || limit < low - span)
  const min = limit === null || outside ? low : Math.min(low, limit)
  const max = limit === null || outside ? high : Math.max(high, limit)
  const range = Math.max(max - min, 1)
  const step = [1, 2, 5, 10, 20, 25, 50, 100, 200, 500].find((k) => k >= range / 6) ?? Math.ceil(range / 5)
  const start = Math.max(0, Math.floor((min - range * 0.09) / step) * step)
  const end = Math.max(start + step, Math.ceil((max + range * 0.09) / step) * step)
  return {
    ticks: Array.from({ length: 1 + Math.round((end - start) / step) }, (_, i) => start + i * step),
    pos: (n: number) => ((n - start) / (end - start)) * 100,
    outside: limit !== null && (limit < start || limit > end),
  }
}
const proof = {
  candidate_set_only: '只比较本批候选方案，未证明全局最优。',
  unknown: '现有依据无法判断该方案是否最优。',
  proven: '仅在已核验的模型和约束范围内成立。',
}
const chartStates = ['front', 'dominated', 'pending', 'unknown', 'infeasible'] as const
type Select = (p: ParetoCandidate) => void
function Chart({ r, select }: { r: Review; select: Select }) {
  const [hover, setHover] = useState('')
  const dots = r.points.flatMap((p) =>
    measured(p.total_cost) && measured(p.total_co2e) ? [{ p, c: p.total_cost, k: p.total_co2e }] : [],
  )
  if (!dots.length) return <p>没有配对的成本与排放数据，散点图待接入。</p>
  if (dots.some((d) => d.c > Number.MAX_SAFE_INTEGER || d.k > Number.MAX_SAFE_INTEGER))
    return <p>成本或排放超出可绘制的数值范围，请核对单位。</p>
  const x = axis(
      dots.map((d) => d.c),
      r.cost,
    ),
    y = axis(
      dots.map((d) => d.k),
      r.budget,
    )
  const line = dots.filter((d) => !r.invalid && d.p.feasible && d.p.dominated === false).sort((a, b) => a.c - b.c)
  const kind = (p: ParetoCandidate) => (r.invalid ? 'unknown' : decision(p))
  return (
    <figure className={css.figure}>
      <figcaption>
        {chartStates.map(
          (key) =>
            dots.some((d) => kind(d.p) === key) && (
              <span key={key} data-kind={key}>
                <i />
                {outcome[key]}
              </span>
            ),
        )}
        {line.length > 1 && <span className={css.frontKey}>当前候选前沿</span>}
        <span>{r.selected ? '已选 ' + r.selected.candidate_id + ' · ' : ''}点选方案查看对比</span>
      </figcaption>
      <div className={css.axisY}>碳排放（kg CO₂e）</div>
      <div className={css.plot} role="group" aria-label="成本与排放散点图">
        {x.ticks.map((t) => (
          <div key={t} className={css.xTick} style={{ left: x.pos(t) + '%' }}>
            <span>{t}</span>
          </div>
        ))}
        {y.ticks.map((t) => (
          <div key={t} className={css.yTick} style={{ bottom: y.pos(t) + '%' }}>
            <span>{t}</span>
          </div>
        ))}
        {r.budget !== null && !y.outside && (
          <div className={css.limit} data-testid="budget-line" style={{ bottom: y.pos(r.budget) + '%' }}>
            <span>预算 {r.budget}</span>
          </div>
        )}
        {r.cost !== null && !x.outside && (
          <div className={css.cap} style={{ left: x.pos(r.cost) + '%' }}>
            <span style={x.pos(r.cost) < 50 ? { left: 3 } : { right: 3 }}>上限 {r.cost}</span>
          </div>
        )}
        {line.length > 1 && (
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
            <polyline
              points={line.map((d) => [x.pos(d.c), 100 - y.pos(d.k)].join(',')).join(' ')}
              fill="none"
              stroke="currentColor"
              strokeWidth="2.4"
              vectorEffect="non-scaling-stroke"
            />
          </svg>
        )}
        {dots.map(({ p, c, k }) => {
          const id = p.candidate_id,
            px = x.pos(c),
            py = y.pos(k),
            show = hover === id
          const near = dots.some((d) => d.k > k && y.pos(d.k) - py < 14 && Math.abs(px - x.pos(d.c)) < 9)
          return (
            <button
              key={id}
              className={css.dot}
              data-kind={kind(p)}
              data-denied={p.access === 'prohibited'}
              data-offset={near}
              data-candidate={id}
              style={{ left: px + '%', bottom: py + '%' }}
              aria-label={'候选 ' + id + ' ' + outcome[kind(p)] + '，' + c + ' 元，' + k + ' kg CO₂e'}
              aria-pressed={r.selected?.candidate_id === id}
              onClick={() => {
                select(p)
                setHover('')
              }}
              onFocus={(e) => {
                if (e.currentTarget.matches(':focus-visible')) setHover(id)
              }}
              onBlur={() => setHover('')}
              onPointerEnter={(e) => {
                if (e.pointerType === 'mouse') setHover(id)
              }}
              onPointerLeave={() => setHover('')}
              onKeyDown={(e) => {
                if (e.key === 'Escape') setHover('')
              }}
            >
              <i />
              <span>{id}</span>
              {show && (
                <span
                  role="tooltip"
                  className={css.tip}
                  style={{
                    ...(py > 60 ? { top: 0 } : { bottom: 0 }),
                    ...(px > 50 ? { right: 42 } : { left: 42 }),
                  }}
                >
                  <b>
                    {id} · {outcome[kind(p)]}
                  </b>
                  {amount(c, '元')} / {amount(k, 'kg CO₂e')}
                  {!r.invalid && p.reasons.length > 0 && <small>{reasons(p).join('、')}</small>}
                </span>
              )}
            </button>
          )
        })}
      </div>
      <div className={css.axisX}>运输成本（元）</div>
      {(x.outside || y.outside) && (
        <p className={css.risk}>
          {y.outside ? '碳预算 ' + r.budget + ' kg CO₂e ' : ''}
          {x.outside ? '成本上限 ' + r.cost + ' 元 ' : ''}超出当前图示范围，仍按输入值筛选。
        </p>
      )}
      <small>
        每个点代表一种方案。越靠左，成本越低。越靠下，排放越少。在本批符合要求的方案中，若降低成本或排放就必须增加另一项，该方案标为“优选”。
      </small>
    </figure>
  )
}

function Details({ r, p, select }: { r: Review; p: ParetoCandidate; select: Select }) {
  const state = r.invalid ? 'unknown' : decision(p)
  const items = [
    ['运输成本', amount(p.total_cost, '元')],
    ['碳排放', amount(p.total_co2e, 'kg CO₂e')],
    ['完成率', pct(p.completion_rate)],
    ['准时率', pct(p.on_time_rate)],
    ['总里程', measured(p.total_distance) ? km(p.total_distance) : '待接入'],
    ['车辆合计用时', measured(p.total_duration) ? amount(p.total_duration / 60, '分钟', 1) : '待接入'],
    ['能源消耗', usage(p.total_energy)],
    ['碳预算', p.carbon_budget_feasible === null ? '待核验' : p.carbon_budget_feasible ? '满足' : '超过预算'],
  ]
  return (
    <aside className={css.detail} data-testid="candidate" data-state={state} data-proof={p.proof_scope}>
      <label>
        查看候选
        <FieldMenu
          value={p.candidate_id}
          aria-label="选择候选方案"
          onChange={(e) => {
            const target = r.points.find((q) => q.candidate_id === e.target.value)
            if (target) select(target)
          }}
        >
          {r.points.map((q) => (
            <option key={q.candidate_id} value={q.candidate_id}>
              {q.candidate_id} · {q.scenario ? names[q.scenario] : '候选样本'}
            </option>
          ))}
        </FieldMenu>
      </label>
      <div aria-live="polite">
        <p data-kind={state} data-denied={p.access === 'prohibited'}>
          <i />
          {r.invalid ? '请先核对输入' : outcome[state]}
          {!r.invalid && p.reasons.length ? ' · ' + reasons(p).join('、') : ''}
        </p>
        <dl>
          {items.map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
        {!p.scenario && (
          <p className={css.note}>缺少完整路线，里程、用时和能耗待接入。上方仍显示{names[r.view.active]}。</p>
        )}
        <small>{proof[p.proof_scope]}</small>
        <details>
          <summary>查看筛选依据</summary>
          <small>
            本页只对满足条件的候选方案做成本和排放两项比较。优选即有限候选集内的 Pareto 非支配方案。
          </small>
          <p>
            证明范围 {p.proof_scope} · 通行状态 {p.access}
          </p>
          {p.reasons.length > 0 && <p>{p.reasons.join(' · ')}</p>}
        </details>
      </div>
    </aside>
  )
}

function Reading({ r }: { r: Review }) {
  const p = r.selected
  const analysis = r.current ? explain(r.data, r.current, r.blocked.length ? null : r.base) : null
  const label = p?.scenario ? names[p.scenario] : p?.candidate_id
  const status = !p
    ? '候选方案待接入。'
    : r.invalid
      ? '请先补齐两项上限。'
      : p.feasible
        ? '满足碳预算、成本、完成率和准时率要求。' +
          (p.dominated
            ? '另有方案能降低成本或排放，且另一项不会增加。'
            : '本批符合要求的方案里，没有其他方案能让其中一项更低且另一项不增加。')
        : '暂不采用。' + reasons(p).join('、') + '。'
  return (
    <section className={css.reading} aria-label="方案分析">
      <h2>方案分析</h2>
      <div>
        <p>
          <b>{label}</b>
          {label ? '　' : ''}
          {status}
        </p>
        {(!p || p.scenario) && analysis ? (
          <>
            {r.blocked.length ? (
              <p>暂时无法解释减排差额。请按上方提示核实这批订单及核算记录。</p>
            ) : (
              <>
                <p>{analysis.text.replace('累计车时', '所有车辆合计用时')}</p>
                {outcomeText(r)}
              </>
            )}
          </>
        ) : p ? (
          <p>缺少该候选的路线与运输活动，暂不能判断减排来源或用时变化。</p>
        ) : null}
        {p?.access === 'prohibited' ? (
          <p className={css.risk}>当前道路明确禁止通行，不能按此路线派车。</p>
        ) : (
          p &&
          p.access !== 'verified' && (
            <p className={css.note}>
              {r.data.context.source_type === 'synthetic' ? '本次使用模拟数据。' : ''}
              {p.access === 'conditional'
                ? '车辆通行有附加条件，请先确认车型、载重和限行时段。'
                : '道路通行条件尚未核实，不能据此直接派车。'}
            </p>
          )
        )}
      </div>
    </section>
  )
}

export function Budget({ r, change }: { r: Review; change: Patch }) {
  const { limits } = r.data.context
  const select: Select = (p) => change({ pick: p.candidate_id, active: p.scenario ?? r.view.active })
  const message = noOptions(r)
  return (
    <>
      <section className={css.budget} aria-label="碳预算与方案选择">
        <h2>设置碳预算，比较可选运输方案</h2>
        <div className={css.form}>
          {(['carbon', 'cost'] as const).map((key) => {
            const carbon = key === 'carbon',
              label = carbon ? '碳预算' : '成本上限'
            return (
              <label key={key}>
                {label}
                <span>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    inputMode="decimal"
                    aria-label={label}
                    aria-describedby="fleet-limit-rule"
                    aria-invalid={(carbon ? r.budget : r.cost) === null}
                    value={r.view[key]}
                    onChange={(e) => change({ [key]: e.target.value })}
                  />
                  {carbon ? 'kg CO₂e' : '元'}
                </span>
              </label>
            )
          })}
          <button onClick={() => change({ cost: String(limits.costCny), carbon: String(limits.carbonKg) })}>
            恢复默认值
          </button>
          <small id="fleet-limit-rule">
            碳预算是这批运输可排放的上限。两项都不能为负。订单完成率至少 {pct(limits.completion)}，准时率至少{' '}
            {pct(limits.punctuality)}。
          </small>
        </div>
        <div role="status" className={message ? css.warning : css.count}>
          {message || (
            <>
              共 <b>{r.feasible.length}</b> 个方案符合要求，优选{' '}
              <b>{r.frontier.map((p) => p.candidate_id).join('、')}</b>
            </>
          )}
        </div>
        {r.points.length > 0 && (
          <div className={css.chartGrid}>
            <Chart r={r} select={select} />
            {r.selected ? (
              <Details p={r.selected} r={r} select={select} />
            ) : (
              <p>当前运输方案暂无对应候选。请选择图中其他点查看。</p>
            )}
          </div>
        )}
      </section>
      <Reading r={r} />
    </>
  )
}
