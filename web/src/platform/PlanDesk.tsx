import {FieldMenu} from '../components/FieldMenu'
import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import type { Map as GLMap, MapMouseEvent } from 'maplibre-gl'
import {
  api,
  clearReport,
  frame,
  hms,
  routePoints,
  setJourney,
  sides,
  useJourney,
  type Coord,
  type Endpoint,
  type Pick,
  type Request24,
  type Report,
  type Side,
} from './engine'
import { highlightStops, line, point } from './drawing'
import { Results } from './Results'
import { completeReport, reportNotice } from './routeEvidence'
import locations from '../map/nature/views.json'
import { accessLabel, planningNotice, requestNotice, roadType } from './planningText'

const blank = () => ({ list: [] as Pick[], choice: -1, confirmed: false, diagnosis: '' })
const title = { origin: '起点', destination: '终点' }
function key(c: Pick) {
  return c.name || roadType(c.highway)
}
// The pick API returns coordinates in driving order, including reverse directions.
function heading(c: Pick) {
  const a = c.coordinates[0],
    b = c.coordinates.at(-1)
  if (!a || !b || (a[0] === b[0] && a[1] === b[1])) return '方向待核对'
  const angle = Math.atan2(b[1] - a[1], (b[0] - a[0]) * Math.cos((a[1] * Math.PI) / 180))
  return (
    '向' +
    ['东', '东北', '北', '西北', '西', '西南', '南', '东南'][(Math.round((angle * 4) / Math.PI) + 8) % 8] +
    '行驶'
  )
}
function seconds(t: string) {
  return t.split(':').reduce((a, b, i) => a + Number(b) * [3600, 60, 1][i], 0)
}
function parse(t: string, places: Map<string, Coord>): Coord {
  const place = places.get(t.trim())
  if (place) return place
  if (/[\u4e00-\u9fff]/.test(t)) throw Error('未匹配本地地点')
  const [a, b, ...more] = t
    .trim()
    .split(/[,， ]+/)
    .map(Number)
  if (more.length || !(a > 110 && a < 119 && b > 26 && b < 35))
    throw Error('请输入经度、纬度，或在地图上取点')
  return [a, b]
}
async function roads(q: Request24, ep: Endpoint, signal: AbortSignal) {
  const { data } = await api<{ options: Pick[]; diagnosis: string }>(
    'pick',
    { point: ep.point, mode: q.mode, vehicle: q.vehicle, massT: q.massT },
    signal,
  )
  return {
    list: data.options,
    choice: data.options.findIndex((c) => c.sid === ep.sid && c.direction === ep.direction),
    confirmed: false,
    diagnosis: data.diagnosis,
  }
}
export function PlanDesk({ open, map, notice }: { open: boolean; map: GLMap | null; notice: string }) {
  const [id, setId] = useState('OD1167'),
    [q, update] = useState<Request24>()
  const [ends, setEnds] = useState({ origin: blank(), destination: blank() })
  const [editingPoint, edit] = useState<Side>()
  const [coords, setCoords] = useState({ origin: '', destination: '' })
  const [status, message] = useState(''),
    [waiting, busy] = useState(false)
  const target = useJourney((s) => s.target),
    live = useJourney((s) => s.live),
    controller = useRef<AbortController | null>(null)
  const [advanced, setAdvanced] = useState(false),
    [draft, setDraft] = useState('')
  const [places, setPlaces] = useState(
    () => new Map(locations.slice(1).map((v) => [v.label, v.center as Coord])),
  )
  useEffect(() => {
    if (!open) return
    const c = new AbortController()
    fetch('/geo/labels.geojson', { signal: c.signal })
      .then((r) => r.json())
      .then((data) => {
        if (c.signal.aborted) return
        const points = new Map<string, Coord>()
        for (const v of data.features) {
          if (v.geometry.type === 'Point') points.set(v.properties.name, v.geometry.coordinates)
        }
        setPlaces((prev) => new Map([...prev, ...points]))
      })
      .catch(() => {}) // City views and manual coordinates remain available offline.
    return () => c.abort()
  }, [open])
  const [view, setView] = useState<Coord[]>([])
  function reset() {
    controller.current?.abort()
    clearReport()
    message(live ? '条件已改变，原路线已清除，请重新计算。' : '')
    busy(false)
    setJourney({ target: undefined, show: true })
  }
  function begin() {
    reset()
    const c = new AbortController()
    controller.current = c
    busy(true)
    return c.signal
  }
  function patch(p: Partial<Request24>) {
    reset()
    if (q) update({ ...q, ...p })
  }
  function editPoint(k: Side, text: string) {
    if (!q) return
    reset()
    setCoords({ ...coords, [k]: text })
    setEnds({ ...ends, [k]: blank() })
    update({ ...q, [k]: { point: q[k].point } })
    message(text ? '点击“查找”或按回车键，再选择方向。' : title[k] + '已清除，请重新选点。')
  }
  function swap() {
    if (!q) return
    reset()
    update({ ...q, origin: q.destination, destination: q.origin })
    setCoords({ origin: coords.destination, destination: coords.origin })
    setEnds({
      origin: { ...ends.destination, confirmed: false },
      destination: { ...ends.origin, confirmed: false },
    })
    message('起终点已互换，未自动反转方向。请重新核对两端道路与方向。')
  }
  async function reload(
    source: string | Request24,
    mode: Request24['mode'],
    locate = false,
    initial = false,
  ) {
    const signal = begin()
    setEnds({ origin: blank(), destination: blank() })
    try {
      const v =
        typeof source === 'string'
          ? (await api<Request24>('case', { id: source.trim().toUpperCase(), mode }, signal)).data
          : { ...source, mode }
      if (signal.aborted) return
      update(v)
      setAdvanced(false)
      if (initial) {
        setCoords({ origin: '', destination: '' })
        message('请先选起点和终点，再核对行驶方向。')
        return
      }
      const inputs =
        typeof source === 'string'
          ? { origin: v.origin.point.join(','), destination: v.destination.point.join(',') }
          : coords
      setCoords(inputs)
      const [origin, destination] = await Promise.all(
        sides.map((k) => (inputs[k] === v[k].point.join(',') ? roads(v, v[k], signal) : blank())),
      )
      if (signal.aborted) return
      setEnds({ origin, destination })
      if (locate) setView([v.origin.point, v.destination.point])
      const blocked = [origin, destination].some(
        (end) => end.list.length && !end.list.some((v) => v.selectable),
      )
      message(
        blocked
          ? '未能确认货车能否通行，请换条路或核对车型。'
          : sides.some((k) => inputs[k] !== v[k].point.join(','))
            ? '请选好起终点，核对行驶方向。'
            : sides.some((k) => v[k].sid === undefined)
              ? '请核对起点和终点的道路方向。'
              : '请核对起点和终点的方向，分别点击“确认”。',
      )
    } catch (e) {
      if (!signal.aborted) message(requestNotice(e))
    } finally {
      if (!signal.aborted) busy(false)
    }
  }
  const initialLoad = useRef(reload)
  useEffect(() => {
    void initialLoad.current('OD1167', 'strict', false, true)
    return () => controller.current?.abort()
  }, [])
  useEffect(() => {
    if (!map || !open || !view.length) return
    // The comparison table changes the map height. Fit the committed viewport once.
    map.resize()
    frame(map, view)
    setView([])
  }, [view, map, open])
  async function lookup(k: Side, p?: Coord) {
    if (!q) return
    const signal = begin()
    setEnds((prev) => ({ ...prev, [k]: blank() }))
    try {
      const ep = { point: p ?? parse(coords[k], places) }
      if (!p) setView([ep.point])
      setCoords((prev) => ({ ...prev, [k]: ep.point.join(',') }))
      update({ ...q, [k]: ep })
      const result = await roads(q, ep, signal)
      if (!signal.aborted) {
        setEnds((prev) => ({ ...prev, [k]: result }))
        message(
          result.list.some((v) => v.selectable)
            ? '请选择道路和行驶方向，点击“确认”。'
            : result.list.length
              ? '附近没有符合条件的道路，请更换位置或核对车型。'
              : planningNotice(result.diagnosis),
        )
      }
    } catch (e) {
      if (!signal.aborted) message(requestNotice(e))
    } finally {
      if (!signal.aborted) busy(false)
    }
  }
  useEffect(() => {
    if (!map || !target || !open) return
    const pick = (e: MapMouseEvent) => void lookup(target, [e.lngLat.lng, e.lngLat.lat])
    map.getCanvas().style.cursor = 'crosshair'
    map.on('click', pick)
    return () => {
      map.off('click', pick)
      map.getCanvas().style.cursor = ''
    }
  })
  useEffect(() => {
    if (!map || !open || live || !q) return
    const candidates = sides.map((k) => ends[k].list[ends[k].choice])
    highlightStops(
      map,
      sides.flatMap((k, i) =>
        coords[k] === q[k].point.join(',')
          ? [point(candidates[i]?.snapped ?? q[k].point, i ? '#ffb368' : '#4ce4c0')]
          : [],
      ),
      candidates.flatMap((c) => (c ? [line(c.coordinates, '#ffc875', 6)] : [])),
    )
  }, [map, open, q, ends, live, coords])
  function select(k: Side, choice: number, confirmed = false) {
    if (!q) return
    reset()
    const c = ends[k].list[choice]
    setEnds((prev) => ({ ...prev, [k]: { ...prev[k], choice, confirmed: confirmed && !!c?.selectable } }))
    message(
      !c
        ? '请选择道路及方向。'
        : !c.selectable
          ? planningNotice(c.roadAccessEvidence)
          : !confirmed
            ? '请确认' + title[k] + '的行驶方向。'
            : ends[k === 'origin' ? 'destination' : 'origin'].confirmed
              ? '方向已确认，请核对车型和出发时间。'
              : title[k] + '已确认，请继续选择' + (k === 'origin' ? '终点' : '起点') + '并确认方向。',
    )
    update({ ...q, [k]: { point: q[k].point, ...(c ? { sid: c.sid, direction: c.direction } : {}) } })
  }
  async function run() {
    if (!q) return
    const signal = begin()
    try {
      const { data, raw } = await api<Report>('plan', q, signal)
      if (signal.aborted) return
      if (!completeReport(data, q)) {
        message(planningNotice('verification_failed'))
        return
      }
      setJourney({ live: data, raw, plan: 'S1', show: true })
      message(data.status === 'evaluated' ? '路线已生成，可在地图下方比较方案。' : reportNotice(data))
      setView(Object.values(data.scenarios).flatMap((v) => routePoints(v.routes[0])))
    } catch (e) {
      if (!signal.aborted) message(requestNotice(e))
    } finally {
      if (!signal.aborted) busy(false)
    }
  }
  if (!open) return null
  const canPlan = q && !advanced && !waiting && sides.every((k) => ends[k].confirmed)
  const rule = q?.rules[0]
  const blankDesk = !coords.origin && !coords.destination
  const missing = sides.find((k) => !coords[k])
  const blockedSide = sides.find((k) => ends[k].list.length && !ends[k].list.some((v) => v.selectable))
  function instructions() {
    if (target)
      return ['在地图上点选' + title[target], '请尽量点在要行驶的道路上。点击“取消取点”可保留原选择。']
    if (waiting) return ['正在检查路线条件', '请稍候，完成后可以继续操作。']
    if (advanced) return ['请先应用或取消限行设置', '编辑中的规则尚未生效。']
    if (blockedSide)
      return [title[blockedSide] + '附近没有符合条件的道路', '换一个靠近道路的位置，或检查车型和车货总重。']
    if (blankDesk)
      return ['从哪里出发，要去哪里？', '点“地图取点”，再点地图上的道路。想先看效果，可以试用模拟路线。']
    if (missing) return ['继续选择' + title[missing], '可输入地名后查找道路，也可以在地图上选点。']
    if (canPlan)
      return [
        '起点和终点已确认',
        '核对车型和出发时间后，点击“' +
          (q?.mode === 'simulation' ? '规划模拟路线' : '规划路线') +
          '”查看方案。',
      ]
    return [
      '核对起点和终点的行驶方向',
      '绿色标记是起点，橙色标记是终点。选好每处的行驶方向后，分别点击“确认”。',
    ]
  }
  const [guidance, hint] = instructions()
  return (
    <>
      <aside className="wf-desk">
        <div className="wf-desk-fields">
          <header>
            <h2>运输规划</h2>
            <button
              className="wf-example"
              disabled={waiting}
              onClick={() => {
                setId('OD1154')
                void reload('OD1154', 'simulation', true)
              }}
            >
              试用模拟路线
            </button>
          </header>
          {!q && !waiting && (
            <button onClick={() => void reload('OD1167', 'strict', false, true)}>重新加载</button>
          )}
          {q && (
            <>
              <div className="wf-row wf-step">
                <h3>
                  <span>1</span>选择起点和终点
                </h3>
                <button disabled={waiting || blankDesk} onClick={swap}>
                  互换起终点
                </button>
              </div>
              <p>
                {q.mode === 'simulation' && ends.origin.choice >= 0 && ends.destination.choice >= 0
                  ? '确认两端的行驶方向后，点击下方“规划模拟路线”。'
                  : '输入地名后点“查找”，也可以直接在地图上选点。'}
              </p>
              <datalist id="wf-places">
                {[...places.keys()].map((name) => (
                  <option value={name} key={name} />
                ))}
              </datalist>
              {sides.map((k) => {
                const item = ends[k],
                  c = item.list[item.choice]
                const resolved = coords[k] === q[k].point.join(',')
                const caption =
                  resolved && editingPoint !== k
                    ? c
                      ? key(c)
                      : ([...places].find(([, point]) => point.join(',') === coords[k])?.[0] ??
                        q[k].point.map((x) => x.toFixed(5)).join(', '))
                    : coords[k]
                const blocked = !!item.list.length && !item.list.some((v) => v.selectable)
                return (
                  <section className={'wf-end ' + k} key={k}>
                    <div className="wf-row">
                      <b>{title[k]}</b>
                      <div className="wf-location">
                        <input
                          aria-label={title[k] + '坐标'}
                          list="wf-places"
                          placeholder="地名或经纬度"
                          title={resolved ? coords[k] : undefined}
                          value={caption}
                          onFocus={(e) => {
                            edit(k)
                            const input = e.currentTarget
                            requestAnimationFrame(() => {
                              if (document.activeElement === input) input.select()
                            })
                          }}
                          onBlur={() => edit(undefined)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                              e.currentTarget.blur()
                              void lookup(k)
                            }
                          }}
                          onChange={(e) => editPoint(k, e.target.value)}
                        />
                        {coords[k] && (
                          <button
                            aria-label={'清除' + title[k]}
                            title={'清除' + title[k]}
                            onClick={() => editPoint(k, '')}
                          >
                            ×
                          </button>
                        )}
                      </div>
                      <button disabled={!coords[k].trim() || waiting} onClick={() => void lookup(k)}>
                        查找
                      </button>
                      <button
                        disabled={!map || waiting}
                        aria-pressed={target === k}
                        onClick={() => {
                          reset()
                          setJourney({ target: target === k ? undefined : k })
                          if (target === k) message('已取消地图取点，保留原选择。')
                        }}
                      >
                        {target === k ? '取消取点' : '地图取点'}
                      </button>
                    </div>
                    <div className="wf-row wf-direction" hidden={!item.list.length}>
                      <FieldMenu
                        aria-label={title[k] + '候选道路'}
                        value={item.choice}
                        onChange={(e) => select(k, Number(e.target.value))}
                      >
                        <option value="-1">选择道路和行驶方向</option>
                        {item.list.map((v, j) => (
                          <option value={j} key={j}>
                            {key(v)} · {heading(v)} · 距选点 {v.meters.toFixed(0)} 米
                            {!v.selectable ? '（不可选）' : ''}
                          </option>
                        ))}
                      </FieldMenu>
                      <button
                        className="wf-ok"
                        aria-label={'确认' + title[k] + '方向'}
                        disabled={!c?.selectable || item.confirmed}
                        onClick={() => select(k, item.choice, true)}
                      >
                        {item.confirmed ? '已确认 ✓' : '确认'}
                      </button>
                    </div>
                    {blocked && (
                      <small className="wf-stop-note">附近没有可选道路，请换个位置或检查车型。</small>
                    )}
                    {!item.list.length && item.diagnosis && <small>{planningNotice(item.diagnosis)}</small>}
                    {c && (
                      <details className="wf-road-note">
                        <summary>道路详情{!blocked && !c.selectable ? ' · 当前方向不可选' : ''}</summary>
                        <small>
                          {roadType(c.highway)} · {heading(c)} · 距选点 {c.meters.toFixed(1)} 米
                          {c.bridge && c.bridge !== 'no' ? ' · 桥梁' : ''}
                          {c.tunnel && c.tunnel !== 'no' ? ' · 隧道' : ''}
                          <br />
                          {accessLabel(c.roadAccessEvidence)}
                          <br />
                          选点坐标 {coords[k]}
                        </small>
                      </details>
                    )}
                  </section>
                )
              })}
              <div className="wf-row wf-step">
                <h3>
                  <span>2</span>选择车辆和出发时间
                </h3>
              </div>
              <div className="wf-pair">
                <label>
                  车型
                  <FieldMenu
                    value={q.vehicle}
                    onChange={(e) => void reload({ ...q, vehicle: e.target.value }, q.mode)}
                  >
                    <option value="light">轻型货车</option>
                    <option value="medium">中型货车</option>
                    <option value="heavy">重型货车</option>
                  </FieldMenu>
                </label>
                <label>
                  能源
                  <FieldMenu value={q.energy} onChange={(e) => patch({ energy: e.target.value })}>
                    <option value="fuel">燃油</option>
                    <option value="electric">纯电（模拟免限行）</option>
                  </FieldMenu>
                </label>
                <label>
                  发车日期
                  <input
                    type="date"
                    value={q.date}
                    onChange={(e) =>
                      patch({
                        date: e.target.value,
                        rules: q.rules.map((v) =>
                          v.from === q.date && v.to === q.date
                            ? { ...v, from: e.target.value, to: e.target.value }
                            : v,
                        ),
                      })
                    }
                  />
                </label>
                <label>
                  出发时间（北京时间）
                  <input
                    type="time"
                    step="1"
                    value={hms(q.depart)}
                    onChange={(e) => patch({ depart: seconds(e.target.value) })}
                  />
                </label>
              </div>
              <div className="wf-row wf-step">
                <h3>
                  <span>3</span>选择规划方式
                </h3>
              </div>
              <div className="wf-pair wf-modes">
                {(['strict', 'simulation'] as const).map((m) => (
                  <button
                    key={m}
                    disabled={waiting}
                    aria-pressed={q.mode === m}
                    onClick={() => {
                      if (q.mode !== m) void reload(q, m)
                    }}
                  >
                    {m === 'strict' ? '检查货车通行' : '模拟试算'}
                  </button>
                ))}
              </div>
              <p className={q.mode === 'strict' ? '' : 'wf-risk'}>
                {q.mode === 'strict'
                  ? '只选已确认允许该车型通行的道路。'
                  : '模拟路线可能经过通行条件不明的道路，请勿用于实际导航。'}
              </p>
              <details className="wf-settings">
                <summary>
                  更多设置 ·{' '}
                  {rule
                    ? '模拟限行 ' + hms(rule.start).slice(0, 5) + '–' + hms(rule.end).slice(0, 5)
                    : '未设限行'}
                  、送达时间和绕行
                </summary>
                {rule && (
                  <small>
                    模拟限行规则 {q.rules.length} 条，以下时间仅调整第一条。
                    {rule.mode === 'occupancy' ? '限行时段内不能在区域内行驶。' : '限行时段内不能进入区域。'}
                  </small>
                )}
                <div className="wf-pair">
                  <label>
                    车货总重（吨）
                    <input
                      type="number"
                      min="0"
                      step=".1"
                      value={q.massT ?? ''}
                      onChange={(e) =>
                        void reload({ ...q, massT: e.target.value ? Number(e.target.value) : null }, q.mode)
                      }
                    />
                  </label>
                  <label>
                    路线偏好
                    <FieldMenu
                      value={q.objective}
                      onChange={(e) => patch({ objective: e.target.value as Request24['objective'] })}
                    >
                      <option value="distance">最短里程</option>
                      <option value="time">最短驾驶时间</option>
                    </FieldMenu>
                  </label>
                  {(['window', 'deadline', 'maxDetour'] as const).map((k, i) => (
                    <label key={k}>
                      {['最多等待（秒）', '送达时限 · 秒', '绕行上限 · %'][i]}
                      <input
                        type="number"
                        min={k === 'deadline' ? 1 : 0}
                        value={q[k]}
                        onChange={(e) => patch({ [k]: Number(e.target.value) })}
                      />
                    </label>
                  ))}
                  {rule &&
                    (['start', 'end', 'margin'] as const).map((k, i) => (
                      <label key={k}>
                        {['限行开始', '限行结束', '放行余量 · 秒'][i]}
                        <input
                          type={i === 2 ? 'number' : 'time'}
                          step={1}
                          value={i === 2 ? rule[k] : hms(rule[k])}
                          onChange={(e) =>
                            patch({
                              rules: [
                                {
                                  ...rule,
                                  [k]: i === 2 ? Number(e.target.value) : seconds(e.target.value),
                                },
                                ...q.rules.slice(1),
                              ],
                            })
                          }
                        />
                      </label>
                    ))}
                </div>
                <label>
                  <input
                    type="checkbox"
                    checked={q.avoid}
                    onChange={(e) => patch({ avoid: e.target.checked })}
                  />{' '}
                  全程避开限行区
                </label>
                <button
                  onClick={() => {
                    reset()
                    message(advanced ? '已取消编辑，保留原政策。' : '正在编辑政策。应用或取消后请重新计算。')
                    setAdvanced(!advanced)
                    setDraft(JSON.stringify(q.rules, null, 2))
                  }}
                >
                  {advanced ? '取消编辑' : '编辑多区规则（高级）'}
                </button>
                {advanced && (
                  <>
                    <textarea
                      aria-label="政策 JSON"
                      rows={6}
                      value={draft}
                      onChange={(e) => setDraft(e.target.value)}
                    />
                    <button
                      onClick={() => {
                        try {
                          const rules = JSON.parse(draft)
                          if (
                            !Array.isArray(rules) ||
                            rules.some(
                              (v) =>
                                !v ||
                                typeof v.id !== 'string' ||
                                !v.geometry ||
                                !Number.isFinite(v.start) ||
                                !Number.isFinite(v.end) ||
                                !Number.isFinite(v.margin),
                            )
                          )
                            throw Error()
                          patch({ rules })
                          setAdvanced(false)
                        } catch {
                          message('政策格式有误，新规则未生效。请检查编号、区域、起止时间和放行余量。')
                        }
                      }}
                    >
                      应用政策
                    </button>
                  </>
                )}
              </details>
            </>
          )}
          <details className="wf-cases">
            <summary>按编号载入样例与批量工具</summary>
            <form
              className="wf-row wf-load"
              onSubmit={(e) => {
                e.preventDefault()
                void reload(id, q?.mode ?? 'strict', true)
              }}
            >
              <input
                title="样例编号，例如 OD1167"
                aria-label="原始 OD 编号"
                maxLength={6}
                value={id}
                onChange={(e) => setId(e.target.value.toUpperCase())}
              />
              <button type="submit" disabled={waiting || !id.trim()}>
                载入起终点
              </button>
              <button
                type="button"
                onClick={() =>
                  map?.fitBounds(
                    [
                      [113.68, 29.95],
                      [115.1, 31.38],
                    ],
                    { padding: 30, duration: 0 },
                  )
                }
              >
                全市
              </button>
            </form>
            <Link to="/routing?engine=classic">打开批量规划工具 →</Link>
          </details>
        </div>
        <footer>
          <p role="status">
            {waiting
              ? '正在检查道路和通行条件…'
              : target
                ? '请点击地图选择' + title[target]
                : status || '请确认两端道路及行驶方向'}
          </p>
          {notice && <p role="alert">{notice}</p>}
          <div className="wf-row">
            {live && (
              <button
                onClick={() => {
                  reset()
                  message('已清除路线，保留起终点和设置。')
                }}
              >
                清除路线
              </button>
            )}
            <button className="wf-primary" disabled={!canPlan} onClick={() => void run()}>
              {q?.mode === 'simulation' ? '规划模拟路线' : '规划路线'}
            </button>
          </div>
        </footer>
      </aside>
      <Results map={map} guidance={guidance} hint={hint} />
    </>
  )
}
