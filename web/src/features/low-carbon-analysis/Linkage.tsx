import {FieldMenu} from '../../components/FieldMenu'
import { comparisonAdvice, matchAdvice } from './language'
import { RoadLedger } from './RoadLedger'
import { useState } from 'react'
import { modules, type Snapshot, type Status, type ModuleId } from '../../lowCarbon/providers'
import { amount, clock, origin, type Review } from './view'
import { fixed, pct, usage } from '../../lowCarbon/explain'
import css from './analysis.module.css'

const status: Record<Status, string> = {
  mock: '模拟',
  connected: '数据校验通过',
  partial: '部分接入',
  invalid: '校验失败',
  pending: '待接入',
  stale: '已过期',
}
const labels: Record<ModuleId, string> = {
  fleet: '订单与车辆',
  matching: '返程匹配',
  carbon: '碳核算',
  road: '道路碳流',
  scenario: '方案',
}
export function IntakeStatus({ snap }: { snap: Snapshot }) {
  const [module, setModule] = useState<ModuleId>('fleet')
  const [show, setShow] = useState(false)
  const m = snap.meta
  return (
    <div className={css.intake}>
      {modules.map((k) => {
        const v = snap.reports[k]
        return (
          <div className={css.module} key={k} data-module={k} data-status={v.status}>
            <b>{labels[k]}</b>
            <span>{status[v.status]}</span>
            <span>{v.meta && origin[v.meta.source_type]}</span>
          </div>
        )
      })}
      <details onToggle={(e) => setShow(e.currentTarget.open)}>
        <summary>分模块查看原始数据</summary>
        {modules.map((k) =>
          snap.reports[k].issues.length ? (
            <p key={k}>
              {labels[k]} · {snap.reports[k].issues.join(' · ')}
            </p>
          ) : null,
        )}
        {m && (
          <p>
            批次 {m.batch_id} · 订单集 {m.order_set_id} · 车队 {m.vehicle_set_id} · 路线 {m.route_version} ·
            路网 {m.network_version} · 政策 {m.policy_version} · 核算 {m.carbon_method_version} · 因子{' '}
            {m.factor_version} · 边界 {m.boundary_id}
          </p>
        )}
        {m && (
          <p>
            {m.source_type === 'synthetic' ? '模拟快照生成' : '计算时间'} {m.calculation_timestamp}　有效至{' '}
            {m.valid_until}
          </p>
        )}
        <label>
          数据模块{' '}
          <FieldMenu
            aria-label="数据模块"
            value={module}
            onChange={(e) => setModule(e.target.value as ModuleId)}
          >
            {modules.map((k) => (
              <option key={k} value={k}>
                {labels[k]}
              </option>
            ))}
          </FieldMenu>
        </label>
        <p>以下为单个模块原始返回，未通过核验的数据仅供排查。</p>
        {show && <pre>{JSON.stringify(snap.raw[module] ?? null, null, 2) ?? '待接入'}</pre>}
      </details>
    </div>
  )
}
export function Trace({ r }: { r: Review }) {
  const [expanded, setExpanded] = useState(false)
  const snap = r.snapshot
  if (!snap) return null
  const id = r.view.active
  const { reports } = snap
  const match = reports.matching.value
  const coop = id === 'COOP'
  const s = r.current?.scenario
  const activities = r.data.activities.filter((a) => a.scenario === id)
  const cf = reports.carbon.value
  const coverage = modules.every((k) => ['mock', 'connected'].includes(reports[k].status))
  const canCompare = !r.blocked.length
  const blockedRow = coop
    ? match?.rows.find(
        (row) =>
          row.status !== 'matchable' &&
          r.blocked.some((message) => message.startsWith(row.orderId + ' 返程承接')),
      )
    : undefined
  const activeCO2 = cf?.issues[id]?.length ? '待核验' : status[reports.carbon.status]
  return (
    <section className={css.trace} aria-label="批次联动">
      <div className={css.summary} data-testid="batch-summary">
        <b className={canCompare ? css.good : css.risk}>
          {!canCompare ? '暂停比较' : id === 'BASE' ? '传统基准' : '同批可比'}
        </b>
        <span>完成率 {pct(s?.completion ?? null)}</span>
        <span>返程匹配 {coop ? status[reports.matching.status] : '不适用'}</span>
        <span>碳核算 {activeCO2}</span>
        <span>道路碳流 {status[reports.road.status]}</span>
        <span>{coverage && canCompare ? '批次记录齐全' : '部分数据待核'}</span>
      </div>
      {!canCompare && (
        <p role="status" className={css.risk}>
          {comparisonAdvice(snap, r.blocked, blockedRow)}
        </p>
      )}
      {coop && match && (
        <div data-testid="match-summary">
          <p>
            <b>返程订单</b>　{snap.meta?.source_type === 'synthetic' ? '模拟可承接' : '承接候选'}{' '}
            {match.counts.matchable} 单　有条件 {match.counts.conditional} 单　不能承接{' '}
            {match.counts.rejected} 单　暂无法判断 {match.counts.unknown} 单
          </p>
          {match.rows.map((x) => (
            <p key={x.id}>
              订单 {x.orderId} · 货车 {x.vehicleId}　
              {blockedRow === x ? '暂不能安排这笔运输，请先处理上方提示。' : matchAdvice(x, canCompare)}
            </p>
          ))}
          {canCompare && match.counts.matchable > 0 && (
            <p>
              承接车辆新增绕行 {amount(match.extraM, 'm', 0)}，预计多驾驶 {amount(match.extraDriveS, 's', 0)}
              。仅统计接单车辆，车队净变化见上表。
            </p>
          )}
        </div>
      )}
      <button
        type="button"
        aria-expanded={expanded}
        className={css.traceToggle}
        onClick={() => setExpanded(!expanded)}
      >
        数据核验与业务明细
      </button>
      {expanded && (
        <div>
          <IntakeStatus snap={snap} />
          {r.blocked.length > 0 && (
            <details>
              <summary>查看暂停对比的原始核验记录</summary>
              <p>{r.blocked.join(' · ')}</p>
            </details>
          )}
          {r.current && (
            <>
              <p>
                本方案完成订单 {r.current.scenario.completedIds.join('、') || '无'}　准时{' '}
                {r.current.scenario.onTimeIds.join('、') || '无'}
              </p>
              <p>核算引用 {cf?.evidence[id]?.join(' · ') || '待接入'}</p>
            </>
          )}
          <h3>本批运输需求</h3>
          {r.data.orders.map((o) => (
            <p key={o.id}>
              {o.id} · {o.pickup} → {o.delivery} · {o.weightKg} kg · {o.volumeM3} m³ · 取货{' '}
              {clock(o.earliestPickup)}–{clock(o.latestPickup)} · 送达 {clock(o.earliestDelivery)}–
              {clock(o.latestDelivery)}
            </p>
          ))}
          {r.current && (
            <>
              <h3>订单、车辆与运输活动</h3>
              <p>
                {(['loaded', 'empty', 'wait'] as const).map((type, i) => {
                  const rows = activities.filter((a) => a.state === type)
                  const kg =
                    rows.length && rows.every((a) => a.kgCO2e !== null)
                      ? rows.reduce((n, a) => n + a.kgCO2e!, 0)
                      : null
                  return (
                    <span key={type}>
                      {['载货', '空驶', '等待'][i]} {rows.length ? amount(kg, 'kg CO₂e') : '无此活动'}　
                    </span>
                  )
                })}
              </p>
              {activities.map((a) => (
                <p key={a.id}>
                  {a.id} · {a.routeId} · {a.vehicleId} · {a.orderId ?? (a.state === 'wait' ? '停留' : '空驶')}{' '}
                  · {a.state === 'wait' ? '站点 ' + a.start : '路段 ' + a.roadId} · {clock(a.enterS)}–
                  {clock(a.leaveS)} · {a.meters} m · {fixed(a.usage)} {a.unit} × {a.factorId ?? '因子待核'} ·{' '}
                  {fixed(a.kgCO2e)} kg CO₂e
                </p>
              ))}
              <RoadLedger r={r} />
            </>
          )}
        </div>
      )}
    </section>
  )
}

export function outcomeText(r: Review) {
  const s = r.snapshot,
    c = r.current,
    b = r.base
  if (!s || !b || !c || r.view.active === 'BASE' || r.blocked.length) return null
  const match = s.reports.matching.value
  const accepted =
    r.view.active === 'COOP'
      ? match?.rows.filter(
          (row) => row.status === 'matchable' && row.after && c.scenario.routeIds.includes(row.after),
        )
      : []
  const carry = accepted
    ?.map((row) => {
      const order = r.data.orders.find((o) => o.id === row.orderId)
      const saved = row.replaces && row.replaces === c.scenario.savedTask
      return (
        row.orderId +
        ' ' +
        row.reason +
        '。' +
        row.vehicleId +
        ' 返程经 ' +
        order?.pickup +
        ' 取货、' +
        order?.delivery +
        ' 配送' +
        (row.extraM === null ? '' : '，多行驶 ' + row.extraM + ' m') +
        '。' +
        (saved ? '原来需要单独派车的任务可以省去。' : '')
      )
    })
    .join(' ')
  const detail = (['loaded', 'empty', 'wait'] as const).flatMap((state, i) => {
    const rows = r.data.activities.filter(
      (a) => a.state === state && (a.scenario === r.view.active || a.scenario === 'BASE'),
    )
    if (!rows.length || rows.some((a) => a.usage === null)) return []
    return (['L', 'kWh'] as const).flatMap((unit) => {
      const change = rows
        .filter((a) => a.unit === unit)
        .reduce((n, a) => n + (a.scenario === 'BASE' ? -1 : 1) * a.usage!, 0)
      if (Math.abs(change) < 0.005) return []
      return [
        ['载货', '空驶', '等待'][i] + (change < 0 ? '少用 ' : '多用 ') + fixed(Math.abs(change)) + ' ' + unit,
      ]
    })
  })
  const a = c.carbon,
    ref = b.carbon
  const empty =
    a.emptyM < ref.emptyM ? '车队少空驶 ' + fixed((ref.emptyM - a.emptyM) / 1000, 1) + ' km。' : ''
  const wait = a.waitS !== ref.waitS ? '等待由 ' + ref.waitS + ' 秒变为 ' + a.waitS + ' 秒。' : ''
  return (
    <p>
      {carry}
      {empty}
      {wait}
      {detail.length > 0 && detail.join('，') + '。'}按行驶与等待活动汇总，能耗由 {usage(ref)} 变为 {usage(a)}
      ，再按每单位能源对应的排放量计算总排放。准时率 {pct(b.scenario.punctuality)} →{' '}
      {pct(c.scenario.punctuality)}。
    </p>
  )
}
