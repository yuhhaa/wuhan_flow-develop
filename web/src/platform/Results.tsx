import {FieldMenu} from '../components/FieldMenu'
import { edgeCsv, reportNotice } from './routeEvidence'
import { useEffect, useState } from 'react'
import type { Map as GLMap } from 'maplibre-gl'
import { Link } from 'react-router-dom'
import {
  api,
  cleared,
  conflict,
  current,
  frame,
  metric,
  moment,
  plans,
  report,
  routePoints,
  setJourney,
  useJourney,
  type Report,
  type Route,
} from './engine'
import { accessLabel, planningNotice, roadType, routeLabel, ruleLabel } from './planningText'

function Playback({ route }: { route: Route }) {
  const t = useJourney((s) => s.elapsed),
    playing = useJourney((s) => s.running),
    end = route.wait + route.drive
  useEffect(() => {
    if (!playing) return
    let last = performance.now()
    const id = setInterval(() => {
      if (!useJourney.getState().running || current(useJourney.getState()) !== route) return
      const now = performance.now(),
        elapsed = Math.min(end, useJourney.getState().elapsed + ((now - last) * end) / 16000)
      setJourney({ elapsed, running: elapsed < end })
      last = now
    }, 80)
    return () => clearInterval(id)
  }, [playing, end, route])
  return (
    <div className="wf-row">
      <button onClick={() => setJourney({ running: !playing, elapsed: t >= end ? 0 : t })}>
        {playing ? '暂停' : '路线回放'}
      </button>
      <input
        aria-label="路线回放秒数"
        type="range"
        min={0}
        max={end}
        step="any"
        value={t}
        onChange={(e) => setJourney({ elapsed: Number(e.target.value), running: false })}
      />
      <small>
        {t < route.wait ? '起点等待' : t >= end ? '到达' : '行驶'} {Math.floor(t)} s
      </small>
    </div>
  )
}
export function Results({ map, guidance, hint }: { map: GLMap | null; guidance: string; hint: string }) {
  const result = useJourney(report),
    route = useJourney(current),
    live = useJourney((s) => s.live),
    past = useJourney((s) => s.past)
  const plan = useJourney((s) => s.plan),
    idx = useJourney((s) => s.edge),
    rank = useJourney((s) => s.rank)
  const error = useJourney((s) => s.error)
  const [pending, set] = useState(false)
  const [expanded, setExpanded] = useState(false)
  if (!live || !result)
    return (
      <div className="wf-instructions">
        <b>{guidance}</b>
        <p>{hint}</p>
      </div>
    )
  const q = result.request,
    base = plan === 'S0' ? route : result.scenarios.S0?.routes[0],
    section = result.scenarios[plan],
    proof = section?.quality
  const edge = idx === null ? undefined : route?.edges[idx]
  const hits = base?.policyConflicts ?? []
  const held = route?.audit?.gates ?? []
  const risk = route?.edges
    .flatMap((e) => e.zones)
    .find((z) => {
      const rule = q.rules.find((v) => v.id === z.rule)
      return (
        plan !== 'S0' &&
        rule &&
        z.active &&
        z.decision === '放行' &&
        (z.enter - rule.end - rule.margin + 172800) % 86400 < 60
      )
    })
  async function compare() {
    set(true)
    try {
      let archived = useJourney.getState().archive
      if (!archived) {
        const { data } = await api<{ available: boolean; report?: Report }>('comparison', live!.request)
        archived = data.report
      }
      if (useJourney.getState().live !== live) return
      if (!archived) {
        setJourney({ error: '历史库中没有相同请求，无法对照。请重放原始起终点并保留原参数。' })
        return
      }
      if (!useJourney.getState().archive)
        frame(map, [
          ...routePoints(live?.scenarios[plan]?.routes[0]),
          ...routePoints(archived.scenarios[plan]?.routes[0]),
        ])
      setJourney({ ...cleared, archive: archived, past: !past, error: '' })
    } catch {
      if (useJourney.getState().live !== live) return
      setJourney({ error: '历史记录读取失败，当前方案无法对照。请检查规划服务后重试。' })
    } finally {
      set(false)
    }
  }
  function download(csv = false) {
    if (!result || report(useJourney.getState()) !== result) return
    const body = csv
      ? edgeCsv(result, plan, rank, past)
      : past
        ? JSON.stringify(result)
        : useJourney.getState().raw
    if (!body) return
    const a = document.createElement('a')
    a.href = URL.createObjectURL(
      new Blob([body], { type: csv ? 'text/csv;charset=utf-8' : 'application/json' }),
    )
    a.download =
      'WF-' +
      (past ? '2.2-' : '2.4-') +
      result.requestSha256.slice(0, 12) +
      (csv ? '-' + plan + '-' + rank + '.csv' : '.json')
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 2000)
  }
  function focus(i: number) {
    if (i < 0) return setJourney({ edge: null })
    const e = route?.edges[i]
    if (e) {
      setJourney({ edge: i })
      frame(map, e.coordinates, 130)
    }
  }
  const zone = hits[0] && base && conflict(base, hits[0])
  return (
    <>
      <div className="wf-reason" data-open={expanded || !!edge} key={plan + '-' + rank} data-plan={plan}>
        <button
          className="wf-map-summary"
          aria-expanded={expanded || !!edge}
          onClick={() => {
            if (edge) setJourney({ edge: null })
            setExpanded(!edge && !expanded)
          }}
        >
          {edge ? (
            '收起路段详情'
          ) : expanded ? (
            '收起路线说明'
          ) : (
            <>
              {plan} · {routeLabel[plan]}
              <span>{hits.length ? '基准受限 · ' : ''}详情</span>
            </>
          )}
        </button>
        <div className="wf-reason-body">
          <div className="wf-route-key">
            {route && <span>当前路线</span>}
            {plan !== 'S0' && base && <span className="base-key">基准虚线</span>}
            {q.rules.length > 0 && <span className="area-key">政策区</span>}
            {zone && <span className="conflict-key">受限段</span>}
          </div>
          <b>
            {past ? '历史对照' : '当前规划'}　{routeLabel[plan]}
            {rank > 0 && ' · 备选 ' + rank} ·{' '}
            {plan === 'S2' ? '排放优先' : q.objective === 'time' ? '驾驶时间优先' : '里程优先'}
          </b>
          {!route && (
            <p className="wf-risk">
              {result.status === 'evaluated'
                ? planningNotice(section?.quality.termination ?? '', section?.status)
                : reportNotice(result)}
              {base && '灰色虚线仅为基准对照。'}
            </p>
          )}
          {plan === 'S0' && route && <p className="wf-risk">无政策对照，仅供比较，不可据此通行。</p>}
          {!!route?.wait && (
            <p>
              起点等待 {route.wait} 秒，{moment(q.depart + route.wait)} 发车。
            </p>
          )}
          {route && base && plan !== 'S0' && (
            <p>
              相对基准　{(route.meters - base.meters).toFixed(1)} m　驾驶{' '}
              {(route.drive - base.drive).toFixed(1)} s
            </p>
          )}
          {zone && (
            <>
              <p>
                基准 {zone.e.name || '无名路'} 在 {moment(hits[0].enter)} 触发{' '}
                {ruleLabel(q.rules, hits[0].rule)}。红线为受限区间。{route && '实线为当前方案。'}
              </p>
              <button onClick={() => frame(map, zone.segment, 90)}>定位受限段 · 查看地图</button>
            </>
          )}
          {route && !hits.length && plan !== 'S0' && (
            <p>
              {q.avoid
                ? '按请求全程避开区域'
                : plan === 'S2'
                  ? '按行驶 CO₂ 估算排序，驾驶与里程受限'
                  : base
                    ? '基准首选路线未遇到禁行时段'
                    : '无基准路线，无法计算绕行差值'}
            </p>
          )}
          {!!held.length && (
            <p className="wf-risk">研究假设允许通过 {held.length} 处门禁，实际货车权限未知。请出车前核实。</p>
          )}
          {risk && (
            <p className="wf-risk">通行时距放行边界不足一分钟，路况波动可能影响通行。请核对放行余量。</p>
          )}
          {edge && route && (
            <div className="wf-segment">
              <b>
                {edge.name || '未命名道路'} · way/{edge.way} · 段 {edge.sid}
              </b>
              <p>
                行驶方向 {edge.direction === 1 ? '顺向' : '逆向'} · {roadType(edge.highway)} ·{' '}
                {edge.bridge && edge.bridge !== 'no'
                  ? '桥'
                  : edge.tunnel && edge.tunnel !== 'no'
                    ? '隧道'
                    : '普通'}{' '}
                · 层 {edge.layer || '未标'}
                {edge.level && ' · 楼层 ' + edge.level}
              </p>
              <p>
                {moment(edge.enter)} → {moment(edge.leave)} · 等待 {idx === 0 ? route.wait : 0} 秒
              </p>
              <p>
                {edge.zones
                  .map(
                    (z) =>
                      ruleLabel(q.rules, z.rule) +
                      ' ' +
                      moment(z.enter) +
                      '–' +
                      moment(z.leave) +
                      ' ' +
                      z.decision,
                  )
                  .join('，') || '未占用政策区域'}{' '}
                · {accessLabel(edge.roadAccessEvidence)}
              </p>
              <p>
                {edge.meters.toFixed(2)} m（{((100 * edge.meters) / (route.meters || 1)).toFixed(2)}%）　CO₂{' '}
                {(edge.kg * 1000).toFixed(2)} g（{((100 * edge.kg) / (route.kg || 1)).toFixed(2)}%）
              </p>
              <button onClick={() => setJourney({ edge: null })}>收起路段</button>
            </div>
          )}
        </div>
      </div>
      <section className="wf-results" data-plan={plan}>
        <div className="wf-row">
          <b>
            {past ? '2.2 历史对照' : '运输方案'} ·{' '}
            {q.mode === 'strict' ? '严格核验' : '研究模拟，实际许可未知'}
          </b>
          <Link to="/workspace">同图查看</Link>
          <button disabled={pending} onClick={() => void compare()}>
            {past ? '返回当前规划' : '查看历史对照'}
          </button>
          <button onClick={() => download()}>{past ? '导出历史记录' : '导出核验记录'}</button>
          {route && <button onClick={() => download(true)}>导出当前逐段 CSV</button>}
        </div>
        {error && <small role="alert">{error}</small>}
        {result.status !== 'evaluated' ? (
          <p>{reportNotice(result)}</p>
        ) : (
          <>
            <div className="wf-plan-table" role="region" aria-label="三种运输方案对照" tabIndex={0}>
              <table>
                <thead>
                  <tr>
                    {[
                      '目标',
                      '发车',
                      '驾驶 s',
                      '等待 s',
                      '到达',
                      '里程 km',
                      '估算能耗',
                      'CO₂ kg',
                      '政策',
                      '最优性',
                    ].map((s) => (
                      <th key={s}>{s}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {plans.map((s) => {
                    const res = result.scenarios[s],
                      p = s === plan ? route : res?.routes[0]
                    return (
                      <tr
                        key={s}
                        data-plan={s}
                        aria-selected={s === plan}
                        onClick={() => setJourney({ ...cleared, plan: s, show: true })}
                      >
                        <td>
                          <button>
                            <span className="wf-code">{s}</span>
                            {routeLabel[s]} ·{' '}
                            {s === 'S2' ? '排放' : q.objective === 'distance' ? '距离' : '时间'}
                          </button>
                        </td>
                        {p ? (
                          <>
                            <td>{moment(q.depart + p.wait)}</td>
                            <td>{p.drive.toFixed(2)}</td>
                            <td>{p.wait}</td>
                            <td>{moment(q.depart + p.wait + p.drive)}</td>
                            <td>{(p.meters / 1000).toFixed(3)}</td>
                            <td>{metric(p, q)}</td>
                            <td>{p.kg.toFixed(3)}</td>
                            <td>
                              {s === 'S0'
                                ? '基准冲突 ' + p.policyConflicts.length
                                : past
                                  ? '历史记录'
                                  : '模型逐段核验通过'}
                            </td>
                            <td>
                              {(s !== plan || rank === 0) && res?.quality.provedInScope
                                ? '模型内已证明'
                                : '尚未证明'}
                            </td>
                          </>
                        ) : (
                          <td colSpan={9}>{planningNotice(res?.quality.termination ?? '', res?.status)}</td>
                        )}
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
            {route && (
              <>
                <div className="wf-row">
                  <FieldMenu
                    aria-label="方案备选"
                    value={rank}
                    onChange={(e) => setJourney({ ...cleared, rank: Number(e.target.value) })}
                  >
                    {section?.routes.map((r, i) => (
                      <option key={i} value={i}>
                        {i ? '备选 ' + i : '首选'} · {(r.meters / 1000).toFixed(3)} km
                      </option>
                    ))}
                  </FieldMenu>
                  <button onClick={() => frame(map, routePoints(route))}>全线</button>
                  <FieldMenu
                    aria-label="逐段证据"
                    value={idx ?? -1}
                    onChange={(e) => focus(Number(e.target.value))}
                  >
                    <option value={-1}>逐段证据 · {route.edges.length} 段</option>
                    {route.edges.map((e, i) => (
                      <option key={i} value={i}>
                        {i + 1} · {e.name || roadType(e.highway)} · {moment(e.enter)}
                      </option>
                    ))}
                  </FieldMenu>
                  <Playback route={route} />
                </div>
                <details>
                  <summary>
                    核验详情 · 最优性仅限当前模型、方向和时限 · 权限待核{' '}
                    {(route.pendingMeters / 1000).toFixed(2)} km
                  </summary>
                  <small>
                    方案编号 {plan} ·{' '}
                    {rank
                      ? '备选 ' + rank + '，尚未证明最优'
                      : '首选目标下界 / 上界 ' +
                        (proof?.lower?.toFixed(4) ?? '—') +
                        ' / ' +
                        (proof?.upper?.toFixed(4) ?? '—') +
                        ' ' +
                        section?.unit}{' '}
                    · 重复路段 {route.repeatedSegments} 个
                    {!!held.length && ' · 研究门禁编号 ' + held.join('、')}
                    {zone &&
                      ' · 规则编号 ' + hits[0].rule + ' · 基准受限段 ' + hits[0].sid + ' · way/' + zone.e.way}
                  </small>
                </details>
              </>
            )}
          </>
        )}
      </section>
    </>
  )
}
