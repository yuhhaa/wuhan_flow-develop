import { close, measured, sameSet } from '../../lowCarbon/facade'
import type { RoadRow } from '../../lowCarbon/providers/road'
import { amount, clock, names, origin, quality, type Review } from './view'
import css from './RoadLedger.module.css'

function confirmedSum(values: (number | null)[], expected: number | null) {
  if (!values.length || !measured(expected) || !values.every(measured)) return null
  const sum = values.reduce((n, v) => n + v, 0)
  return close(sum, expected) ? sum : null
}

function Segment({ row, label }: { row: RoadRow; label: string }) {
  const energy = row.energyUsage
  return (
    <li className={css.segment} data-road-id={row.roadId}>
      <div className={css.identity}>
        <b>{label}</b>
        <span>
          {clock(row.startS)}–{clock(row.endS)} · 路长 {amount(row.lengthM, 'm', 0)}
        </span>
      </div>
      <div className={css.flow}>
        <b>
          {row.passes} 车次 · {row.vehicleCount} 辆
        </b>
        <span>
          载货 {row.loadedVehicles} 辆 · 空驶 {row.emptyVehicles} 辆
        </span>
      </div>
      <div>
        <span>路段排放</span>
        <b>{amount(row.kgCO2e, 'kg CO₂e')}</b>
      </div>
      <div>
        <span>单位路长排放</span>
        <b>{amount(row.kgPerKm, 'kg CO₂e/km')}</b>
      </div>
      <div className={css.details}>
        <span>
          载货 {amount(row.loadedM, 'm', 0)} · 空驶 {amount(row.emptyM, 'm', 0)} · 其中绕行{' '}
          {amount(row.detourM, 'm', 0)}
        </span>
        <span>
          柴油 {amount(energy.dieselL, 'L')} · 用电 {amount(energy.electricKWh, 'kWh')}
        </span>
        <span>
          车辆 {row.vehicles.join('、')} · {quality[row.quality]}
        </span>
        <details>
          <summary>查看路段来源与原始编号</summary>
          <p>
            {row.network} / {row.roadId} · {row.osmWayId ? 'OSM way ' + row.osmWayId : '无 OSM 映射'} · 活动{' '}
            {row.activityIds.join('、')}
          </p>
        </details>
      </div>
    </li>
  )
}

export function RoadLedger({ r }: { r: Review }) {
  const snap = r.snapshot
  if (!snap) return null
  const id = r.view.active
  const road = snap.reports.road
  const rows = road.value?.rows.filter((row) => row.scenario === id) ?? []
  const activities = r.data.activities.filter((a) => a.scenario === id)
  const moving = activities.filter((a) => a.state !== 'wait')
  const stops = activities.filter((a) => a.state === 'wait')
  const carbon = r.current?.carbon
  const refs = rows.flatMap((row) => row.activityIds)
  const covered = new Set(refs)
  const verified = moving.filter((a) => covered.has(a.id)).length
  // One road row can cover several traversals. Validate the partition, not just the row count.
  const complete =
    !!carbon &&
    !!snap.meta &&
    road.meta?.batch_id === snap.meta.batch_id &&
    rows.every(
      (row) =>
        row.network === snap.meta?.network_version &&
        row.source_type === snap.meta?.source_type &&
        row.quality !== 'unknown',
    ) &&
    moving.every((a) => a.quality !== 'unknown' && measured(a.kgCO2e)) &&
    sameSet(
      refs,
      moving.map((a) => a.id),
    )
  const driving =
    carbon && complete
      ? confirmedSum(
          rows.map((row) => row.kgCO2e),
          carbon.driveKg,
        )
      : null
  const waiting =
    carbon && stops.every((a) => a.quality !== 'unknown')
      ? confirmedSum(
          stops.map((a) => a.kgCO2e),
          carbon.waitKg,
        )
      : null
  const noWait = !!carbon && !stops.length && carbon.waitS === 0 && carbon.waitKg === 0

  return (
    <section className={css.ledger} aria-label="道路碳流">
      <h3>道路碳流 · {names[id]}</h3>
      <div className={css.summary}>
        <div>
          道路行驶排放合计<b data-testid="road-total">{amount(driving, 'kg CO₂e')}</b>
        </div>
        <div>
          站点等待排放<b data-testid="road-wait">{noWait ? '无等待活动' : amount(waiting, 'kg CO₂e')}</b>
        </div>
        <div>
          行驶活动覆盖
          <b data-testid="road-coverage">
            {moving.length ? verified + ' / ' + moving.length + ' 条' : '待核验'}
          </b>
        </div>
        <div>
          道路数据来源<b>{road.meta ? origin[road.meta.source_type] : '待接入'}</b>
        </div>
      </div>
      {driving === null && (
        <p role="status" className={css.issue}>
          {rows.length
            ? '部分行驶记录或排放依据不完整，暂停汇总。请核对各段行程、能耗和排放。'
            : '道路汇总待接入。请补充本批路段明细，缺失值不能按零计算。'}
        </p>
      )}
      {stops.map((a) => (
        <p key={a.id}>
          站点 {a.start} · {a.vehicleId} · {clock(a.enterS)}–{clock(a.leaveS)} · {amount(a.kgCO2e, 'kg CO₂e')}
        </p>
      ))}
      {rows.length > 0 && (
        <>
          <p className={css.note}>
            仅统计行驶活动，等待在站点单列。绕行已计入行驶距离。单位路长排放按各段排放除以该段物理长度计算。
          </p>
          <ul className={css.list} aria-label="分路段计量">
            {rows.map((row, i) => {
              const leg = moving.find((a) => a.id === row.activityIds[0])
              const label =
                leg && row.activityIds.length === 1 ? leg.start + ' → ' + leg.end : '路段 ' + (i + 1)
              return <Segment row={row} label={label} key={row.id} />
            })}
          </ul>
        </>
      )}
    </section>
  )
}
