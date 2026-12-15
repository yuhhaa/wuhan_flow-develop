import { Link, useInRouterContext } from 'react-router-dom'
import { returnTask, taskReference } from '../../dispatch/trip'
import { ReturnDemo, RuleSummary } from './ReturnDemo'
import caseCSS from './ReturnDemo.module.css'
import { Trace } from './Linkage'
import type { Snapshot } from '../../lowCarbon/providers'
import { useState, type ReactNode } from 'react'
import type { FleetData, Scenario } from '../../lowCarbon/contracts'
import { measured, type Summary } from '../../lowCarbon/facade'
import { explain, fixed, pct, usage } from '../../lowCarbon/explain'
import { Attribution } from './Attribution'
import { Budget } from './Budget'
import { Sources } from './Sources'
import {
  amount,
  clock,
  comparable,
  initialView,
  km,
  linkedRoutes,
  names,
  restoreView,
  review,
  source,
  type Patch,
  type Review,
} from './view'
import css from './analysis.module.css'

function Batch({
  r,
  change,
  controls,
  demo,
  toggle,
  builtIn,
}: {
  builtIn: boolean
  r: Review
  change: Patch
  controls?: ReactNode
  demo: boolean
  toggle: () => void
}) {
  const routed = useInRouterContext()
  const pointOnly = r.view.pick && !r.selected?.scenario
  const ref = routed && builtIn && !demo && !pointOnly && !r.blocked.length && r.snapshot
    ? taskReference(r.snapshot, r.view.active) : undefined
  const { context: ctx } = r.data
  const routes = linkedRoutes(r.data, r.current)
  const vehicles = new Set(routes.map((t) => t.vehicleId)).size
  const time = r.current?.time
  return (
    <header className={css.batch}>
      <div>
        <div className={css.title}>
          <h1>{ctx.corridor.replace(' 至', ' → ')}</h1>
          <span data-source={ctx.source_type}>{source[ctx.source_type]}</span>
        </div>
        <div className={css.meta}>
          <span>
            {ctx.date.replaceAll('-', '.')}
            {time ? '   ' + clock(time.start) + ' – ' + clock(time.finish) : ''}
          </span>
          <span>{ctx.orderSet.length} 笔订单</span>
          {builtIn && <span>原始模拟样例 · 不含条件试算</span>}
          <span>{demo ? '模拟返程任务' : vehicles ? vehicles + ' 辆车' : '用车待核验'}</span>
        </div>
        <div className={caseCSS.controlLine}>
            {controls}
            {ref && <Link className={caseCSS.open} to="/dispatch" state={{returnTask:ref}}>
              地图查看 {ref.vehicle} 路线
            </Link>}
            {builtIn &&
            r.snapshot?.meta?.source_type === 'synthetic' &&
            r.snapshot.meta.batch_id === 'DEMO-COOP' && (
              <button className={caseCSS.open} type="button" onClick={toggle}>
                {demo ? '退出演示' : '返程接单演示'}
              </button>
            )}
        </div>
      </div>
      {!demo && (
        <div className={css.switcher} role="group" aria-label="车队运输方案">
          {r.scenarioData.map(({ id }) => (
            <button
              type="button"
              key={id}
              aria-pressed={id === r.view.active}
              onClick={() => change({ active: id, pick: '' })}
            >
              {names[id]}
            </button>
          ))}
        </div>
      )}
    </header>
  )
}

function delta(current: number | null, base: number | null, unit: string, d = 1, moreIsBetter = false) {
  if (!measured(base) || !measured(current)) return '待核验'
  const diff = Number((current - base).toFixed(d))
  if (diff === 0) return '不变'
  return (
    <span className={diff > 0 === moreIsBetter ? css.good : css.risk}>
      {diff > 0 ? '+' : '−'}
      {fixed(Math.abs(diff), d)} {unit}
    </span>
  )
}
function fuelDelta(a: Summary, b: Summary) {
  const one = a.carbon,
    two = b.carbon
  if (usage(one) === '待接入' || usage(two) === '待接入') return '待核验'
  if (!one.electricKWh && !two.electricKWh) return delta(one.dieselL, two.dieselL, 'L', 2)
  if (!one.dieselL && !two.dieselL) return delta(one.electricKWh, two.electricKWh, 'kWh', 2)
  return (
    <>
      {delta(one.dieselL, two.dieselL, 'L', 2)} / {delta(one.electricKWh, two.electricKWh, 'kWh', 2)}
    </>
  )
}

function Metrics({ r, current: t, primary = false }: { r: Review; current: Summary; primary?: boolean }) {
  const b = r.base
  const allowed = !r.blocked.length && comparable(b, t)
  const ratio = (s: Summary | null) => (s?.emptyRate == null ? null : s.emptyRate * 100)
  const punctual = (s: Summary | null) =>
    s?.scenario.punctuality == null ? null : s.scenario.punctuality * 100
  const rows: [string, (s: Summary) => string, React.ReactNode][] = [
    [
      '总行驶里程',
      (s) => km(s.carbon.totalM),
      b && delta(t.carbon.totalM / 1000, b.carbon.totalM / 1000, 'km'),
    ],
    [
      '空驶里程',
      (s) => km(s.carbon.emptyM),
      b && delta(t.carbon.emptyM / 1000, b.carbon.emptyM / 1000, 'km'),
    ],
    ['空驶率', (s) => pct(s.emptyRate), delta(ratio(t), ratio(b), '个百分点')],
    ['能源消耗', (s) => usage(s.carbon), b && fuelDelta(t, b)],
    [
      '完成订单',
      (s) => s.scenario.completedIds.length + ' / ' + s.scenario.orderIds.length + ' 单',
      b && delta(t.scenario.completedIds.length, b.scenario.completedIds.length, '单', 0, true),
    ],
    ['准时率', (s) => pct(s.scenario.punctuality), delta(punctual(t), punctual(b), '个百分点', 1, true)],
    [
      '运输成本',
      (s) => amount(s.scenario.costCny, '元'),
      b && delta(t.scenario.costCny, b.scenario.costCny, '元', 2),
    ],
  ]
  const priority = new Set(['空驶里程', '完成订单', '准时率'])
  if (primary)
    return (
      <dl className={css.headlines} aria-label="车队服务与空驶变化">
        {rows.filter(([name]) => priority.has(name)).map(([name, show, diff]) => (
          <div key={name}>
            <dt>{name}</dt>
            <dd>
              {show(t)}
              <small>传统 {b ? show(b) : '待核验'}</small>
              <small>变化 {allowed ? diff : '不可比'}</small>
            </dd>
          </div>
        ))}
      </dl>
    )
  return (
    <table className={css.metrics} aria-label="运输指标对比">
      <thead>
        <tr>
          <th>运输指标</th>
          <th>传统运输</th>
          <th>当前方案</th>
          <th>变化</th>
        </tr>
      </thead>
      <tbody>
        {rows.filter(([name]) => !priority.has(name)).map(([name, show, diff]) => (
          <tr key={name}>
            <th scope="row">{name}</th>
            <td>{b ? show(b) : '待核验'}</td>
            <td>{show(t)}</td>
            <td>{allowed ? diff : '不可比'}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}
function Outcome({ r }: { r: Review }) {
  const {
    current,
    base,
    view: { active },
  } = r
  if (!current)
    return (
      <p className={css.empty} role="status">
        该情景核算待接入。缺少完整运输记录，暂时无法展示本方案指标。请核对订单、派车任务和里程。
      </p>
    )
  const c = current.carbon
  const ready = !r.blocked.length && comparable(base, current)
  const change = ready ? explain(r.data, current, base).delta : null
  const baseline = base?.carbon.kgCO2e ?? null
  const kg = c.kgCO2e
  const diff = change === null ? null : Number(change.toFixed(5))
  const rate =
    diff !== null && measured(baseline) && baseline > 0 && diff !== 0 ? pct(Math.abs(diff) / baseline) : null
  const compare = active !== 'BASE' && ready
  const max = Math.max(compare ? (baseline ?? 0) : 0, kg ?? 0)
  const bars: [string, number | null][] = [[names[active], kg]]
  if (compare) bars.unshift([names.BASE, baseline])
  return (
    <section className={css.outcome} aria-label="核心结果对比" data-testid="overview" aria-live="polite">
      <div className={css.hero}>
        <h2>
          {compare ? '相较传统独立运输' : names[active]} · {compare ? '排放变化' : '总排放'}
        </h2>
        <div
          className={css.number}
          data-direction={diff === null || diff === 0 ? 'same' : diff < 0 ? 'down' : 'up'}
        >
          {diff !== null && diff !== 0 && <span>{diff < 0 ? '少排放' : '多排放'}</span>}
          <strong>{diff === null ? fixed(kg) : fixed(Math.abs(diff))}</strong>
          <span>kg CO₂e</span>
          {rate && (
            <b>
              {diff! < 0 ? '↓' : '↑'} {rate}
            </b>
          )}
        </div>
        <p>
          {r.blocked.length
            ? '当前结果仅供单独查看，暂停对比。'
            : !comparable(base, current)
              ? '两种方案完成的订单或排放统计范围不同，暂停对比。请按相同范围重新核算。'
              : !measured(kg) || !measured(baseline)
                ? '排放因子或核算数据不足，不能把缺失的排放当作零。请核对本批能耗和计算依据。'
                : active === 'BASE'
                  ? '各车独立配送，作为本批订单的对照方案。'
                  : !current.scenario.completedIds.length
                    ? '暂无已完成订单，准时率待核验。'
                    : current.scenario.punctuality === 1 && current.scenario.completion === 1
                      ? current.scenario.completedIds.length +
                        ' 笔订单均按时送达。' +
                        (base && c.emptyM < base.carbon.emptyM
                          ? '空驶里程减少 ' + km(base.carbon.emptyM - c.emptyM) + '。'
                          : '')
                      : '请同时核对完成订单数和准时率。'}
        </p>
      </div>
      <Metrics r={r} current={current} primary />
      <div className={css.carbonBars}>
        <h3>车队总排放 · kg CO₂e</h3>
        <div className={css.bars}>
          {bars.map(([name, value]) => (
            <div key={name}>
              <span>{name}</span>
              <div>
                <i style={{ width: (max && measured(value) ? (value / max) * 100 : 0) + '%' }} />
              </div>
              <b>{fixed(value)}</b>
            </div>
          ))}
        </div>
        <small>CO₂e 为二氧化碳当量，用于统一表示温室气体排放。</small>
      </div>
      <Metrics r={r} current={current} />
    </section>
  )
}

export function Analysis({
  data,
  snapshot,
  controls,
  builtInDemo = false,
  dispatchDemo,
  remember,
  inspect,
}: {
  data: FleetData
  snapshot?: Snapshot
  controls?: ReactNode
  builtInDemo?: boolean
  dispatchDemo?: Scenario
  remember?: (choice: Scenario) => void
  inspect?: (scenario: Scenario) => void
}) {
  // Store controls only, scoped to this batch in this tab. No order, route or activity payloads.
  const key = [
    'wf.fleet.ui',
    snapshot?.meta?.batch_id ?? 'legacy',
    data.context.source_type,
    snapshot?.meta?.route_version,
    snapshot?.meta?.policy_version,
    snapshot?.meta?.order_set_id,
    snapshot?.meta?.vehicle_set_id,
    snapshot?.meta?.factor_version,
    data.context.version,
    data.context.network,
    data.context.date,
    snapshot?.meta?.boundary_id,
    snapshot?.meta?.carbon_method_version,
    snapshot ? '' : data.context.orderSet.join(','),
    ...(inspect ? ['external', snapshot?.meta?.calculation_timestamp] : []),
  ].join('/')
  const [view, setView] = useState(() => {
    let saved
    try {
      saved = restoreView(data, sessionStorage.getItem(key))
    } catch {
      saved = initialView(data)
    }
    if (inspect && dispatchDemo) return { ...saved, active: dispatchDemo, pick: '' }
    return builtInDemo &&
      dispatchDemo &&
      snapshot?.meta?.batch_id === 'DEMO-COOP' &&
      data.context.source_type === 'synthetic'
      ? { ...saved, active: dispatchDemo, pick: '' }
      : saved
  })
  const change: Patch = (patch) => {
    const next = { ...view, ...patch }
    setView(next)
    remember?.(next.active)
    try {
      sessionStorage.setItem(key, JSON.stringify(next))
    } catch {
      /* Storage is optional. */
    }
  }
  const [demo, setDemo] = useState(false)
  const r = review(data, demo ? { ...view, active: 'COOP', pick: '' } : view, snapshot)
  const summary =
    !demo && builtInDemo && !r.blocked.length && snapshot && r.current?.scenario.id === 'COOP' &&
    (!r.view.pick || r.selected?.scenario === 'COOP')
      ? returnTask(snapshot)
      : undefined
  return (
    <div className={css.root} data-testid="fleet-analysis">
      <Batch
        r={r}
        change={change}
        controls={
          <>
            {controls}
            {inspect && (
              <button className={caseCSS.open} type="button" onClick={() => inspect(r.view.active)}>
                在调度台核对本批
              </button>
            )}
          </>
        }
        demo={demo}
        toggle={() => setDemo(!demo)}
        builtIn={builtInDemo}
      />
      <div className={css.paper}>
        {demo ? (
          <ReturnDemo
            r={r}
            builtInDemo={builtInDemo}
            finish={() => {
              change({ active: 'COOP', pick: '' })
              setDemo(false)
              requestAnimationFrame(() =>
                document.querySelector('[data-testid="fleet-analysis"]')?.scrollIntoView({ block: 'start' }),
              )
            }}
          />
        ) : (
          <>
            <Outcome key={r.view.active} r={r} />
            {r.blocked.length > 0 && <Trace r={r} />}
            {builtInDemo && snapshot?.meta?.batch_id === 'DEMO-COOP' && !r.blocked.length && (
              <Attribution r={r} change={change} />
            )}
            {r.current && <Sources r={r} current={r.current} />}
            {!r.blocked.length && <Trace r={r} />}
            <Budget r={r} change={change} />
            {summary && (
              <div className={caseCSS.demo}>
                <RuleSummary c={summary} compact />
              </div>
            )}
            {builtInDemo && r.view.pick && !r.selected?.scenario && (
              <p role="status">此候选只有汇总数据，未提供车辆路线。请切换到有完整行程的车队方案再查看地图。</p>
            )}
          </>
        )}
      </div>
      <footer className={css.footer}>这里比较整批订单的车队结果。单次运输的路线方案另行核算。</footer>
    </div>
  )
}
