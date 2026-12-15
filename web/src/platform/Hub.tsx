import {FieldMenu} from '../components/FieldMenu'
import {GlassTabs} from '../vendor/liquid-glass/glass-tabs'
import {GlassButton} from '../vendor/liquid-glass/glass-button'
import { routeLabel } from './planningText'
import { Link, useNavigate } from 'react-router-dom'
import {
  Compass,
  Truck,
  Route,
  Leaf,
  ChartNoAxesCombined,
  Database,
  ArrowRight,
  ArrowUpRight,
  Columns3,
  Map as CityMap,
  Mountain,
  ScanLine,
  MapPinned,
} from 'lucide-react'
import { useState } from 'react'
import { useDemoWindow } from '../simulation/prebuiltReplay'
import { frameTime } from '../traffic/continuity'
import { clock } from '../timeline/clock'
import { stateAt } from '../demo/DemoOdSchedule'
import { useApp } from '../stores/app'
import { report, current, setJourney, useJourney, moment } from './engine'
import './platform.css'
import atlas from './wuhan.svg'
import riverfront from './riverfront.svg'

const areas = [
  { to: '/routing', name: '运输规划', body: '选择起终点，比较路线与限行代价', icon: Route },
  { to: '/dispatch', name: '协同调度', body: '核对返程接单条件，跟拍模拟货车', icon: Truck },
  {
    to: '/assessment?view=low-carbon',
    name: '低碳运输分析',
    body: '对照车队能耗、履约与减排来源',
    icon: Leaf,
  },
]
function OverviewArea() {
  const { regions, filter, setFilter, focus } = useApp()
  const choices = [...new Map(regions.map(({ properties: p }) => [p.code, p.name])).entries()]
  const selected = filter.regions
  return (
    <FieldMenu
      aria-label="总览分析范围"
      value={selected.length > 1 ? 'multiple' : (selected[0] ?? '')}
      disabled={!choices.length}
      onChange={(event) => {
        const code = event.target.value
        setFilter({ regions: code ? [code] : [] })
        focus(code || '__coverage')
      }}
    >
      <option value="">{choices.length ? '全部区域' : '暂无分区'}</option>
      {selected.length > 1 && (
        <option value="multiple" disabled>
          {selected.length} 个区域
        </option>
      )}
      {choices.map(([id, name]) => (
        <option value={id} key={id}>
          {name}
        </option>
      ))}
    </FieldMenu>
  )
}

export default function Hub() {
  const [missing, setMissing] = useState(false)
  const [night,setNight] = useState(false)
  const [showMap, setShowMap] = useState(false)
  const active = useApp((s) => s.active),
    snapshot = useApp((s) => (['loading', 'blocked', 'error'].includes(s.status) ? undefined : s.snapshot))
  const q = useJourney(report),
    route = useJourney(current),
    plan = useJourney((s) => s.plan)
  const planName = routeLabel[plan]
  const vehicles = active?.localObservations ? [] : (active?.odSchedule?.vehicles ?? [])
  return (
    <main className="page wf-hub">
      <div className="atlas-wrap">
        <section className="atlas-cover" data-scene={showMap?"map":night?"night":"summary"}>
          <div className="atlas-art" data-view={showMap ? 'map' : 'skyline'}>
            <img src={riverfront} alt="" />
          </div>
          <div className="atlas-copy">
            <div className="atlas-kicker">武汉 · 城市货运数字孪生</div>
            <h1>城市总览</h1>
            <p>{active?.name || '正在准备数据'}</p>
            <small>
              {active?.localObservations ? '本地观测 · 本页不显示车辆身份' : '合成演示 · 不代表实际交通量'}
            </small>
            <div className="atlas-actions">
              <GlassButton asChild><Link to="/workspace">
                <Compass size={18} /> 打开地图工作台 <ArrowRight size={17} />
              </Link></GlassButton>
              <GlassTabs className="wf-scenes" size="sm" aria-label="城市视图"
                value={showMap?'map':night?'night':'summary'}
                onValueChange={v=>{setNight(v==='night');setShowMap(v==='map')}}
                options={[{value:'summary',label:'数据总览'},{value:'night',label:'武汉夜景',icon:<Mountain size={15}/>},{value:'map',label:'路网示意',icon:<CityMap size={15}/>}]} />
            </div>
          </div>
          {!showMap && !night && <dl className="native-figure">          <div>
            <dt>
              <Truck />
              {active?.localObservations ? '本地车辆身份' : '合成车队规模'}
            </dt>
            <dd>
              {active?.localObservations
                ? '不展示'
                : vehicles.length
                  ? <>{vehicles.length.toLocaleString()}<small>辆</small></>
                  : '—'}
            </dd>
          </div></dl>}
          {showMap &&
            (missing ? (
              <figure className="atlas-map" role="status">
                <figcaption>中心城区示意图未能载入。仍可打开地图工作台，或刷新页面重试。</figcaption>
              </figure>
            ) : (
              <figure className="atlas-map">
                <img src={atlas} alt="武汉中心城区道路和水系示意图" onError={() => setMissing(true)} />
                <b className="hankou">汉 口</b>
                <b className="hanyang">汉 阳</b>
                <b className="wuchang">武 昌</b>
                <i>长 江</i>
                <figcaption>中心城区路网示意　© OpenStreetMap contributors</figcaption>
              </figure>
            ))}
        </section>
        <dl className="atlas-stats">

          <div>
            <dt>
              <ScanLine />
              当前查询车辆
            </dt>
            <dd>
              {snapshot?.stats.vehicles.value?.toLocaleString() ?? (
                <Link to="/workspace">
                  去地图查询 <ArrowUpRight size={15} />
                </Link>
              )}
            </dd>
          </div>
          <div>
            <dt>
              <MapPinned />
              分析范围
            </dt>
            <dd>
              <OverviewArea />
            </dd>
          </div>
          <div>
            <dt>
              <Route />
              研究路线 · {planName}
            </dt>
            <dd>
              {route ? (
                (route.meters / 1000).toFixed(2) + ' km'
              ) : (
                <Link to="/routing">
                  去规划路线 <ArrowUpRight size={15} />
                </Link>
              )}
            </dd>
          </div>
        </dl>
        {route && q && (
          <div className="atlas-last">
            <b>当前方案 · {planName}</b>
            <span>
              {q.request.mode === 'simulation' ? '研究模拟，实际许可未知' : '严格核验'}　发车{' '}
              {moment(q.request.depart + route.wait)}　估算 CO₂ {route.kg.toFixed(3)} kg。未绑定实际车辆。
            </span>
            <Link to="/routing">返回运输规划 →</Link>
          </div>
        )}
        <div className="atlas-heading">
          <h2>运输决策</h2>
          <span>返程接单仅做模拟试算，不能据此派车</span>
        </div>
        <div className="atlas-jobs">
          {areas.map((a) => (
            <Link key={a.to} to={a.to}>
              <span>
                <a.icon size={23} strokeWidth={1.8} />
              </span>
              <div>
                <h3>{a.name}</h3>
                <p>{a.body}</p>
              </div>
              <ArrowUpRight size={18} />
            </Link>
          ))}
        </div>
        <div className="atlas-tools">
          <b>评估与管理</b>
          <Link to="/assessment">
            <ChartNoAxesCombined size={16} />
            节能减排评估
          </Link>
          <Link to="/compare">
            <Columns3 size={16} />
            对比分析
          </Link>
          <Link to="/datasets">
            <Database size={16} />
            数据管理
          </Link>
        </div>
      </div>
    </main>
  )
}

// This legacy locator intentionally uses replay IDs, never synthetic order vehicle IDs.
export function ReplayLocator() {
  // Capture the workspace clock and its matching window before dispatch borrows the clock.
  const [origin] = useState(() => {
    const w = useDemoWindow.getState()
    const config = useApp.getState().active
    return w.configId === config?.id
      ? { at: frameTime(clock.time, w.retained), schedule: w.schedule }
      : { at: clock.time, schedule: config?.odSchedule }
  })
  const { at } = origin
  const nav = useNavigate()
  const active = useApp((s) => s.active),
    filter = useApp((s) => s.filter)
  const vehicles = active?.localObservations ? [] : (origin.schedule?.vehicles ?? [])
  const rows = vehicles.flatMap((v) => {
    const item = stateAt(v, at)
    return item &&
      filter.energies.includes(item.segment.energy) &&
      filter.classes.includes(item.segment.vehicle_class) &&
      filter.operations.includes(item.segment.operation)
      ? [item]
      : []
  })
  const focus = (id: string) => {
    setJourney({ vehicle: id, locate: useJourney.getState().locate + 1 })
    nav('/workspace')
  }
  return (
    <section>
      <h2>工作台回放时刻　·　{moment(at % 86400)}</h2>
      <p>以下为独立的车流模拟数据，与返程订单无关。按工作台筛选列出前 12 辆可定位车辆。</p>
      <div className="wf-cars">
        {rows.slice(0, 12).map((s) => (
          <button key={s.id} onClick={() => focus(s.id)}>
            <Truck size={16} />
            {s.id}　定位 →
          </button>
        ))}
      </div>
      {!rows.length && (
        <Link to="/workspace">当前回放时段或筛选条件下没有可定位的模拟车辆，去工作台调整 →</Link>
      )}
    </section>
  )
}
