import {FieldMenu} from '../components/FieldMenu'
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { recallBatch } from '../lowCarbon/handoff'
import type { Scenario } from '../lowCarbon/contracts'
import type { Snapshot } from '../lowCarbon/providers'
import { readScenario } from '../lowCarbon/facade'
import { explain, pct, usage } from '../lowCarbon/explain'
import {
  comparisonAdvice,
  fuel,
  truckClass,
  matchAdvice,
  permission,
  validation,
} from '../features/low-carbon-analysis/language'
import { amount, clock, km, names, source } from '../features/low-carbon-analysis/view'
import { useDispatchMap } from './Replay'
import s from './dispatch.module.css'

const analysis = '/assessment?view=low-carbon'

// Use provider-joined results only. The comparison covers every vehicle, not just the selected truck.
export function FleetCheck({ snapshot, scenario }: { snapshot: Snapshot; scenario: Scenario }) {
  const { data } = snapshot
  if (!data) return null
  const check = snapshot.assessment(scenario)
  const plan = readScenario(data, scenario)
  if (!check.comparable || !plan) return <p role="status">{comparisonAdvice(snapshot, check.reasons)}</p>
  const base = readScenario(data, 'BASE')
  const facts = explain(data, plan, base)
  const { carbon, scenario: result } = plan
  return (
    <div className={s.balance} data-testid="fleet-check">
      <div className={s.heading}>
        <h2>全车队 · {names[scenario]}</h2>
        <strong>{amount(carbon.kgCO2e, 'kg CO₂e')}</strong>
      </div>
      <p>
        {km(carbon.totalM)} · {usage(carbon)} · {amount(result.costCny, '元')}
        <br />
        完成 {result.completedIds.length} / {result.orderIds.length} 单 · 准时率 {pct(result.punctuality)}
      </p>
      {facts.delta !== null && base && (
        <>
          <b>
            {facts.delta === 0
              ? '车队排放不变'
              : (facts.delta < 0 ? '比独立派车少排放 ' : '比独立派车多排放 ') +
                amount(Math.abs(facts.delta), 'kg CO₂e')}
          </b>
          <p>
            空驶 {km(base.carbon.emptyM)} → {km(carbon.emptyM)} · 成本 {amount(base.scenario.costCny, '元')} →{' '}
            {amount(result.costCny, '元')}
          </p>
          <details>
            <summary>查看排放变化和履约代价</summary>
            <p>{facts.text}</p>
            {facts.attr?.detourIncludedKg != null && (
              <p>
                其中绕行排放 {amount(facts.attr.detourIncludedKg, 'kg CO₂e')} 已计入行驶排放，不重复加总。
              </p>
            )}
            <p>
              基准完成 {base.scenario.completedIds.length} 单，准时率 {pct(base.scenario.punctuality)}
              。等待活动单列在停留站点。
            </p>
          </details>
        </>
      )}
    </div>
  )
}

function BatchRecords({ snapshot, scenario }: { snapshot: Snapshot; scenario: Scenario }) {
  const { data, reports } = snapshot
  const matches = reports.matching.value?.rows ?? []
  const [selected, choose] = useState(matches[0]?.id ?? '')
  if (!data) return null
  const match = matches.find((m) => m.id === selected)
  const order = data.orders.find((o) => o.id === match?.orderId)
  const vehicle = data.vehicles.find((v) => v.id === match?.vehicleId)
  const roads = reports.road.value?.rows.filter((r) => r.scenario === scenario) ?? []
  return (
    <>
      <h2>返程接单记录</h2>
      {scenario !== 'COOP' && (
        <p>以下为协同方案的插单记录。下方车队与道路数据沿用所选的{names[scenario]}。</p>
      )}
      {match && order && vehicle ? (
        <>
          <label>
            选择订单与货车　
            <FieldMenu aria-label="选择订单与货车" value={selected} onChange={(e) => choose(e.target.value)}>
              {matches.map((row) => (
                <option key={row.id} value={row.id}>
                  {row.orderId} · {row.vehicleId}
                </option>
              ))}
            </FieldMenu>
          </label>
          <p>
            {order.pickup} → {order.delivery} · {order.weightKg} kg / {order.volumeM3} m³
            <br />
            货车可用 {vehicle.freeKg} kg / {vehicle.freeM3} m³ · 最大绕行 {km(vehicle.maxExtraM)}
            <br />
            取货 {clock(order.earliestPickup)}–{clock(order.latestPickup)} · 送达{' '}
            {clock(order.earliestDelivery)}–{clock(order.latestDelivery)}
          </p>
          <div className={s.notice}>
            <strong>
              {permission[match.access]} · {validation[match.validation_status]}
            </strong>
            <p>{matchAdvice(match, snapshot.assessment('COOP').comparable)}</p>
          </div>
          <details open>
            <summary>核对匹配记录中的路线</summary>
            <p>
              订单要求 {truckClass[order.requiredClass]} · {fuel[order.requiredEnergy]}，货车为{' '}
              {truckClass[vehicle.vehicleClass]} · {fuel[vehicle.energy]}。<br />
              记录的取货时间{' '}
              {match.arrivalC == null || match.waitS == null ? '待核验' : clock(match.arrivalC + match.waitS)}
              ，送达时间 {match.arrivalD == null ? '待核验' : clock(match.arrivalD)}。<br />
              新增绕行 {match.extraM == null ? '待核验' : km(match.extraM)} · 多驾驶{' '}
              {amount(match.extraDriveS, '秒', 0)}
            </p>
            {(
              [
                ['原路线', match.before],
                ['调整记录', match.after],
                ['原独立任务', match.replaces],
              ] as const
            ).map(([title, id]) => {
              // adaptMatching has already checked the exact route, vehicle, network and scenario.
              const route = data.routes.find((r) => r.id === id)
              return (
                <p key={title}>
                  <b>{title}</b>{' '}
                  {route ? (
                    <>
                      {route.id} · {km(route.meters)}
                      <br />
                      {route.stops.join(' → ')}
                    </>
                  ) : (
                    '待补充'
                  )}
                </p>
              )
            })}
          </details>
        </>
      ) : (
        <p>尚无本批返程匹配记录。请核对订单与车辆，并补充对应的匹配结果。</p>
      )}
      <FleetCheck snapshot={snapshot} scenario={scenario} />
      <details>
        <summary>道路记录 · {roads.length} 条</summary>
        {!roads.length && <p>暂未收到当前方案的可用路段记录，请核对道路版本与行驶活动。</p>}
        {roads.map((r) => (
          <p key={r.id}>
            {r.roadId} · {amount(r.kgCO2e, 'kg CO₂e')} · {amount(r.kgPerKm, 'kg CO₂e/km')}
            <br />
            {clock(r.startS)}–{clock(r.endS)} · {r.vehicles.join('、')} · 行驶活动 {r.activityIds.join('、')}
          </p>
        ))}
        <p>仅列出有行驶记录的路段。等待活动归属站点。</p>
      </details>
      <details>
        <summary>查看批次依据</summary>
        <p>
          道路 {snapshot.meta?.network_version} · 限行 {snapshot.meta?.policy_version}
          <br />
          核算范围 {snapshot.meta?.boundary_id} · 因子 {snapshot.meta?.factor_version}
          <br />
          核算引用 {reports.carbon.value?.evidence[scenario]?.join('、') || '待接入'}
        </p>
      </details>
    </>
  )
}

// External batches, including synthetic ones with familiar IDs, have no admitted map geometry.
export function ReviewBoard({ token }: { token: unknown }) {
  useDispatchMap()
  const [batch, setBatch] = useState(() => recallBatch(token))
  useEffect(() => {
    if (!batch) return
    const refresh = () => setBatch(recallBatch(token))
    const delay = Math.min(2147483000, Math.max(0, batch.snapshot.expires - Date.now() + 1))
    const timer = setTimeout(refresh, delay)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [batch, token])
  const meta = batch?.snapshot.meta
  return (
    <div className={s.rail}>
      <div className={s.key}>仅展示武汉底图 · 本批没有经核验的道路几何，未绘线或跟拍</div>
      <section className={s.board} aria-label="本批调度核对">
        <div className={s.heading}>
          <h1>调度核对</h1>
          <small>仅查阅 · 不派车</small>
        </div>
        {batch && meta ? (
          <>
            <p>
              {batch.mode === 'file' ? '本地文件' : '业务接口'} · {source[meta.source_type]} · {meta.batch_id}
            </p>
            <BatchRecords snapshot={batch.snapshot} scenario={batch.scenario} />
            <Link className={s.link} to={analysis} state={{ batchRef: token }}>
              返回本批低碳分析 →
            </Link>
          </>
        ) : (
          <>
            <p role="alert">
              批次已过期、被替换或页面已刷新。为避免混用其他结果，已停止展示。请重新读取批次。
            </p>
            <Link className={s.link} to={analysis} state={{ batchRef: null }}>
              重新读取批次 →
            </Link>
          </>
        )}
        <Link className={s.link} to="/dispatch">
          切换到内置模拟调度
        </Link>
      </section>
    </div>
  )
}
