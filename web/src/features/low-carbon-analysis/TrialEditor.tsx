import {FieldMenu} from '../../components/FieldMenu'
import { Link } from 'react-router-dom'
import { useRef, useState, useEffect } from 'react'
import { type Template, conditions, type Draft, timeText } from '../../lowCarbon/trial/input'
import { carbonHold, resetTrial, runTrial, type Run } from '../../lowCarbon/trial/session'
import type { Passage } from '../../lowCarbon/trial/types'
import { truckClass, fuel, permission, validation } from './language'
import css from './trial.module.css'
import base from './analysis.module.css'
import demo from './ReturnDemo.module.css'

export const stages = [
  '选择物流园',
  '选择货运方向',
  '选择准备返程的货车',
  '选择待配送订单',
  '核对车辆能否承接',
  '查看调整后的路线',
  '查看整个车队运输效果',
]
export function TrialNotice({ run }: { run: Run }) {
  const r = run.result
  return (
    <>
      <b>
        {run.input.vehicle_id} / {run.input.order_id} · {verdict[r.match_status]}
      </b>
      <span>{r.reasons[0]}</span>
      仅供模拟，原减排结论已过期。已暂停原回放和碳流。
    </>
  )
}
const verdict = {
  matchable: '符合模拟接单条件',
  conditional: '需确认附加条件',
  rejected: '不能接单',
  unknown: '暂无法判断',
}
const checked = { passed: '通过', failed: '未通过', unknown: '依据不足' }
function showTime(n: number | null) {
  return n === null ? '待核对' : timeText(n)
}
export function StartTrial({ source }: { source: Template }) {
  return (
    <div className={css.launch}>
      <button type="button" onClick={() => runTrial(source, source.draft)}>
        修改条件并试算
      </button>
      <small>当前为原始模拟样例。试算将暂停展示原减排结果。</small>
    </div>
  )
}

function Controls({ run }: { run: Run }) {
  const { source: t, draft: f } = run
  const edit = (key: keyof Draft, value: string) => runTrial(t, { ...f, [key]: value })
  const numeric = (key: 'weight' | 'volume' | 'detour' | 'extra', label: string) => (
    <label>
      {label}
      <input
        type="number"
        aria-label={label}
        min={0}
        step={key === 'detour' || key === 'extra' ? 1 : 'any'}
        value={f[key]}
        onChange={(e) => edit(key, e.currentTarget.value)}
      />
    </label>
  )
  const time = (k: 'pickupStart' | 'pickupEnd' | 'deliveryStart' | 'deliveryEnd', label: string) => {
    const next = f[k].startsWith('+1日 ')
    return (
      <div>
        <label>
          {label}
          <input
            type="time"
            aria-label={label}
            step={1}
            value={f[k].replace('+1日 ', '')}
            onChange={(e) => edit(k, (next ? '+1日 ' : '') + e.currentTarget.value)}
          />
        </label>
        <FieldMenu
          aria-label={label + '日期'}
          value={next ? 'next' : 'today'}
          onChange={(e) => edit(k, (e.target.value === 'next' ? '+1日 ' : '') + f[k].replace('+1日 ', ''))}
        >
          <option value="today">当天</option>
          <option value="next">次日</option>
        </FieldMenu>
      </div>
    )
  }
  return (
    <>
      <div className={css.grid}>
        {numeric('weight', '货物重量 (kg)')}
        {numeric('volume', '货物体积 (m³)')}
        <label>
          订单要求车型
          <FieldMenu aria-label="订单要求车型" value={f.truck} onChange={(e) => edit('truck', e.target.value)}>
            {Object.entries(truckClass).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </FieldMenu>
        </label>
        <label>
          订单要求能源
          <FieldMenu aria-label="订单要求能源" value={f.energy} onChange={(e) => edit('energy', e.target.value)}>
            {Object.entries(fuel).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </FieldMenu>
        </label>
        {time('pickupStart', '最早取货')}
        {time('pickupEnd', '取货截止')}
        {time('deliveryStart', '最早送达')}
        {time('deliveryEnd', '送达截止')}
        {numeric('detour', '最大绕行距离 (m)')}
        {f.condition === 'alternate' && numeric('extra', '回场延长 (m)')}
        <label className={css.full}>
          道路情况
          <FieldMenu
            aria-label="道路情况"
            value={f.condition}
            onChange={(e) => edit('condition', e.target.value)}
          >
            {Object.entries(conditions).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </FieldMenu>
        </label>
      </div>
      <details className={css.variation}>
        <summary>调整模拟货车的车型与能源</summary>
        <p>仅改变试算车型与能源。保留原车余量和路段用时，按同一套模拟限行规则复核。</p>
        <div className={css.grid}>
          <label>
            货车车型
            <FieldMenu
              aria-label="货车车型"
              value={f.vehicleType}
              onChange={(e) => edit('vehicleType', e.target.value)}
            >
              {Object.entries(truckClass).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </FieldMenu>
          </label>
          <label>
            货车能源
            <FieldMenu
              aria-label="货车能源"
              value={f.vehicleEnergy}
              onChange={(e) => edit('vehicleEnergy', e.target.value)}
            >
              {Object.entries(fuel).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </FieldMenu>
          </label>
        </div>
      </details>
      <div className={css.actions}>
        <button type="button" onClick={() => runTrial(t, f)}>
          重新计算匹配
        </button>
        <button type="button" className={css.reset} onClick={resetTrial}>
          恢复原始样例
        </button>
      </div>
    </>
  )
}

function Legs({ legs, title }: { legs: Passage[]; title: string }) {
  if (!legs.length) return null
  return (
    <div className={css.legs}>
      <h3>
        {title} · {legs[0].from_node} → {legs.map((l) => l.to_node).join(' → ')}
      </h3>
      {legs.map((l, n) => (
        <details key={n}>
          <summary>
            <b>
              {l.from_node} → {l.to_node}
            </b>{' '}
            <time>
              {showTime(l.entry_time)} – {showTime(l.exit_time)}
            </time>{' '}
            <span>{Number.isFinite(l.meters) ? l.meters + ' m' : '待核对'}</span>
            {!!l.notes.length && <em>{l.notes.join(' ')}</em>}
          </summary>
          道路 {l.road_segment_id} · {l.direction === 'forward' ? '正向' : '反向'} ·{' '}
          {permission[l.restriction_status]}
          <br />
          规则 {l.rule_id ?? '缺少依据'} · 路段来源 {l.evidence_ref || '未提供'}
        </details>
      ))}
    </div>
  )
}
function Routes({ run }: { run: Run }) {
  const { input: i, result: r } = run
  if (!r.after_route.length) return <p>缺少有效时间或路段，无法列出行程。请修正订单条件。</p>
  return (
    <div className={css.routes} data-testid="trial-routes">
      <p>北京时间 · 逐段进入和驶出时刻。候选行程仅供核对，禁行或复核失败时不可采用。</p>
      <Legs title="原路线" legs={r.before_route} />
      <Legs title="插单试排" legs={r.after_route} />
      <p>
        保留 {i.original_order_id} 去程，{showTime(i.available_at)} 卸货完成。
        <br />
        到达取货点 {showTime(r.pickup_arrival)}，取货用时 {i.pickup_service_s} 秒。
        <br />
        到达送货点 {showTime(r.delivery_arrival)}，交付用时 {i.delivery_service_s} 秒。
      </p>
    </div>
  )
}
function Result({ run }: { run: Run }) {
  const r = run.result
  return (
    <div
      className={css.result}
      data-ok={r.match_status === 'matchable'}
      data-testid="trial-result"
      role="status"
    >
      <b>{verdict[r.match_status]}</b> · 第 {r.request_seq} 次试算
      {r.reasons.map((v, i) => (
        <p key={i}>{v}</p>
      ))}
      {r.additional_distance_m !== null && (
        <p>
          新增绕行 {r.additional_distance_m} m · 多驾驶 {r.additional_driving_duration_s} 秒<br />
          取货 {showTime(r.pickup_actual_time)} · 送达 {showTime(r.delivery_actual_time)}
          <br />
          取送等待共 {r.wait_s} 秒
        </p>
      )}
      <p>
        模拟逐段复核{checked[r.simulation_review]}
        <br />
        原路线{permission[r.baseline_permission_status]}，插单后{permission[r.road_permission_status]}。<br />
        {validation[r.independent_review_status]}，不能据此派车。
      </p>
      <details>
        <summary>查看试算编号和依据</summary>
        {r.match_id} · {r.match_status}
        <br />
        {r.reason_codes.join(' / ')}
        <br />
        {r.evidence_refs.join(' · ')}
        <br />
        道路 {run.input.network_version} · 限行 {run.input.policy_version}
      </details>
    </div>
  )
}
function Hold({ run }: { run: Run }) {
  return (
    <div className={css.hold} data-testid="carbon-hold">
      <b>原减排结论已过期</b>
      <p>{carbonHold(run)}本次尚未重新生成全车队活动和碳排放，暂不比较减排量与成本。</p>
    </div>
  )
}

export function Editor({ run, dispatch = false }: { run: Run; dispatch?: boolean }) {
  const { v, o, date } = run.source
  return (
    <section className={css.editor} aria-label="返程条件试算">
      <h2>
        {o.id} · {o.pickup} → {o.delivery}　模拟试算
      </h2>
      <p>
        {v.id} · {truckClass[run.input.vehicle_type]} · {fuel[run.input.energy_type]} · 余量 {v.freeKg} kg /{' '}
        {v.freeM3} m³
        <br />
        {date} 北京时间，修改后自动重算。
      </p>
      <Controls run={run} />
      <Result run={run} />
      {dispatch && <Routes run={run} />}
      <Hold run={run} />
      {dispatch && (
        <Link to="/assessment?view=low-carbon" state={{ trial: true }}>
          查看本次低碳分析 →
        </Link>
      )}
    </section>
  )
}

export function TrialAnalysis({ run }: { run: Run }) {
  const [page, setPage] = useState(4)
  const panel = useRef<HTMLElement>(null)
  useEffect(() => {
    panel.current?.scrollIntoView({ block: 'nearest' })
  }, [page])
  return (
    <div className={base.root} data-testid="trial-analysis">
      <header className={base.batch}>
        <div className={base.title}>
          <h1>返程接单试算</h1>
          <span>
            模拟运输批次 · {run.input.vehicle_id} / {run.input.order_id}
          </span>
        </div>
        <Link className={css.return} to="/dispatch">
          返回协同调度
        </Link>
      </header>
      <div className={base.paper}>
        <section className={demo.demo} ref={panel} aria-label="返程接单演示">
          <ol className={demo.progress}>
            {stages.map((s, n) => (
              <li key={s} aria-current={n === page ? 'step' : undefined}>
                {n + 1} {s}
              </li>
            ))}
          </ol>
          {page === 4 ? (
            <Editor run={run} />
          ) : (
            <div className={css.editor}>
              <h2>{page === 5 ? '逐段核对行程' : '全车队运输效果待核算'}</h2>
              <Result run={run} />
              {page === 5 && <Routes run={run} />}
              <Hold run={run} />
            </div>
          )}
          <div className={demo.actions}>
            {page > 4 && (
              <button className={demo.back} onClick={() => setPage(page - 1)}>
                上一步
              </button>
            )}
            {page < 6 ? (
              <button className={demo.cta} onClick={() => setPage(page + 1)}>
                {stages[page + 1]}
              </button>
            ) : (
              <button className={demo.back} onClick={resetTrial}>
                恢复原始样例
              </button>
            )}
          </div>
        </section>
      </div>
    </div>
  )
}
