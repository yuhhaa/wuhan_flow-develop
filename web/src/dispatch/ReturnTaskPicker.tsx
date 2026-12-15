import { useLayoutEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Marker } from 'maplibre-gl'
import { assemble, demoPackets } from '../lowCarbon/providers'
import { useJourney } from '../platform/engine'
import { useApp } from '../stores/app'
import { useTrial } from '../lowCarbon/trial/session'
import { returnTask, taskReference } from './trip'
import { time } from './StopCard'
import s from './task.module.css'

export default function ReturnTaskPicker() {
  const map = useJourney((x) => x.map)
  const editing = useTrial((x) => !!x.active)
  const [selected, select] = useState(false)
  const snapshot = useMemo(() => {
    try {
      return assemble(demoPackets())
    } catch {
      return null
    }
  }, [])
  const task = snapshot && returnTask(snapshot)
  const ref = snapshot && taskReference(snapshot, 'BASE', false)
  const point = task && snapshot?.data?.context.stops[task.vehicle.origin]
  const id = task && task.vehicle.id
  useLayoutEffect(() => {
    if (!map || !point || !id || !selected) return
    map.stop()
    const view = {
      center: map.getCenter(),
      zoom: map.getZoom(),
      bearing: map.getBearing(),
      pitch: map.getPitch(),
    }
    const el = document.createElement('span')
    el.className = s.pin
    el.textContent = id + ' · 模拟卸货站'
    const pin = new Marker({ element: el, anchor: 'bottom' }).setLngLat(point).addTo(map)
    map.jumpTo({ center: point, zoom: 13, pitch: 0 })
    return () => {
      pin.remove()
      map.jumpTo(view)
    }
  }, [map, point, id, selected])
  if (!task || !ref || !snapshot?.data)
    return <p role="status">模拟任务资料不完整，暂不能定位。请重新加载样例。</p>
  const { vehicle: v, before } = task
  return (
    <div className={s.task}>
      <p>
        {snapshot.data.context.date} · 返程模拟
        <br />
        与城市车流独立，站点仅为示意。
      </p>
      <button aria-pressed={selected} onClick={() => select(!selected)}>
        {selected ? '收起任务' : '定位返程货车'} {v.id}
      </button>
      {selected && (
        <>
          <p>
            {snapshot.data.context.corridor}
            <br />
            {before.route.stops.join(' → ')} · {time(v.availableAt)} 卸货后返程
            <br />
            可载 {v.freeKg} kg · {v.freeM3} m³
          </p>
          {!map && <p>地图暂不可用，可先查看任务。</p>}
          <Link to="/dispatch" state={{ returnTask: ref }} onClick={() => useApp.setState({ drawer: null })}>
            {editing ? '继续当前试算' : '进入调度选单'} →
          </Link>
        </>
      )}
    </div>
  )
}
