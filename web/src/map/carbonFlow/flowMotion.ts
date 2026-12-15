import type { Map as GLMap } from 'maplibre-gl'
import type { Report } from './useNetwork'
import { clock } from '../../timeline/clock'
import { offset, vector } from './flowVisual'

type Run = NonNullable<ReturnType<typeof vector>> & { id: number; selected: boolean; phase: number }
type Frame = Pick<Report, 'n' | 'stats' | 'k'>
// Densities control only instructional arrows. All count-bearing streets remain in MapLibre.
export function directionOverlay(map: GLMap, source: string) {
  const host = map.getContainer(),
    canvas = document.createElement('canvas')
  const media = window.matchMedia('(prefers-reduced-motion: reduce)')
  canvas.setAttribute('aria-hidden', 'true')
  canvas.dataset.flowArrows = 'true'
  canvas.style.cssText = 'position:absolute;inset:0;pointer-events:none;width:100%;height:100%'
  map.getCanvasContainer().appendChild(canvas)
  const ctx = canvas.getContext('2d')!
  let frame: Frame | undefined,
    animated = true,
    runs: Run[] = [],
    raf = 0,
    last = 0,
    depth = 0,
    slow = 0,
    low = false
  let terrainTimer = 0
  let dead = false,
    moving = false,
    awaiting = false
  const cancel = () => {
    if (raf) cancelAnimationFrame(raf)
    raf = 0
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    runs = []
    delete host.dataset.wfFlow
  }
  const draw = (now: number) => {
    raf = 0
    if (dead || !runs.length || document.hidden || moving) return
    const high = clock.playing && clock.speed >= 60
    const animate = animated && !media.matches
    const fast = high && clock.speed >= 900
    const step = low ? 90 : fast ? 70 : high ? 55 : 34
    if (animate) raf = requestAnimationFrame(draw)
    if (animate && now - last < step - 2) return
    if (last && now - last > step + 32) slow++
    else slow = Math.max(0, slow - 0.25)
    if (slow >= 4) low = true
    last = now
    const budget = low ? 10 : fast ? 14 : high ? 22 : 48
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    for (let i = 0; i < Math.min(budget, runs.length); i++) {
      const { x, y, dx, dy, length, phase, selected } = runs[i]
      if (!animate && !selected) continue
      ctx.save()
      ctx.translate(x, y)
      ctx.rotate(Math.atan2(dy, dx))
      const size = selected ? Math.min(6, length * 0.18) : Math.min(depth ? 3.5 : 2.8, length * 0.14)
      if (selected) {
        // Bright end caps are tied to the actual segment endpoints.
        for (const u of [0, length]) {
          ctx.beginPath()
          ctx.arc(u, 0, 4, 0, Math.PI * 2)
          ctx.fillStyle = '#0b2537'
          ctx.fill()
          ctx.strokeStyle = '#faffff'
          ctx.lineWidth = 1.8
          ctx.stroke()
        }
      }
      const spacing = selected ? 112 : 128
      const n = Math.max(1, Math.round(length / spacing)),
        span = length / n
      const f = animate ? (now / (selected ? 1700 : 2300) + phase) % 1 : 0.64
      ctx.globalAlpha =
        (selected ? 1 : frame?.k === -1 ? 0.87 : 0.38) * (animate ? Math.min(1, 6 * f, 6 * (1 - f)) : 1)
      ctx.lineCap = 'round'
      for (let j = 0; j < n; j++) {
        const tip = span * (j + f),
          tail = Math.max(j * span, tip - (selected ? 32 : 15))
        if (tip - tail < size) continue
        const band = ctx.createLinearGradient(tail, 0, tip, 0)
        band.addColorStop(0, 'rgba(247,255,255,0)')
        band.addColorStop(1, '#fff')
        ctx.lineWidth = selected ? 3.2 : 1.8
        ctx.strokeStyle = band
        ctx.beginPath()
        ctx.moveTo(tail, 0)
        ctx.lineTo(tip, 0)
        ctx.stroke()
        ctx.beginPath()
        ctx.moveTo(tip - size, -size * 0.76)
        ctx.lineTo(tip, 0)
        ctx.lineTo(tip - size, size * 0.76)
        ctx.strokeStyle = '#fff'
        ctx.lineWidth = selected ? 2.7 : 1.5
        ctx.stroke()
      }
      ctx.restore()
    }
  }
  function project() {
    cancel()
    if (!frame || dead || document.hidden || moving || awaiting || !map.style) return
    const { n, stats, k } = frame
    const w = host.clientWidth,
      h = host.clientHeight,
      dpr = Math.min(1.5, devicePixelRatio)
    if (!w || !h) return
    if (canvas.width !== Math.round(w * dpr)) canvas.width = Math.round(w * dpr)
    if (canvas.height !== Math.round(h * dpr)) canvas.height = Math.round(h * dpr)
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    const z = map.getZoom(),
      box = map.getBounds(),
      shift = offset(z),
      cell = w < 760 ? 62 : 90
    depth = map.getPitch()
    const tiles = new Map<number, Run>()
    function add(i: number) {
      const a = n.p.arc[i]
      if (!a || !stats.counts[i]) return
      if (i !== k) {
        if (!animated || media.matches) return
        if (!box.contains(a.a) && !box.contains(a.b)) return
        // Cull sub-pixel geometry before the expensive terrain projection.
        if (n.distances[i] * 1000 < (8 * 67000) / 2 ** z) return
      }
      // Apply the directional separation on the map plane before pitching it.
      // This keeps the near end and far end at their respective perspective scales.
      let east = 0,
        north = 0
      if (depth && shift) {
        const cos = Math.cos(((a.a[1] + a.b[1]) * Math.PI) / 360)
        const dx = (a.b[0] - a.a[0]) * cos,
          dy = a.b[1] - a.a[1]
        const normal = vector(0, 0, dx, -dy, (shift * 360) / (512 * 2 ** z))
        if (!normal) return
        east = normal.x
        north = -normal.y * cos
      }
      const start = map.project([a.a[0] + east, a.a[1] + north]),
        end = map.project([a.b[0] + east, a.b[1] + north])
      const v = vector(start.x, start.y, end.x, end.y, depth ? 0 : shift)
      if (!v) return
      const x = (start.x + end.x) / 2,
        y = (start.y + end.y) / 2
      const run = { ...v, id: i, selected: i === k, phase: (i * 0.61803399) % 1 }
      if (i === k) {
        runs.push(run)
        return
      }
      if (v.length < 12 || x < 0 || y < 0 || x > w || y > h) return
      const key = Math.floor(x / cell) + Math.floor(y / cell) * 1000
      const old = tiles.get(key)
      if (!old || old.length < v.length) tiles.set(key, run)
    }
    if (k >= 0) add(k)
    if (animated && !media.matches) for (let i = 0; i < n.p.arc.length; i++) if (i !== k) add(i)
    runs.push(...[...tiles.values()].sort((a, b) => b.length - a.length).slice(0, w < 760 ? 16 : 48))
    host.dataset.wfFlow = JSON.stringify({
      scenario: stats.scenario,
      period: stats.range,
      selected: k,
      samples: runs.length,
      first: runs[0]?.id,
      animated: animated && !media.matches,
      pitch: depth,
    })
    last = 0
    draw(performance.now())
  }
  function waiting() {
    if (!dead && awaiting && map.style && map.getSource(source) && map.isSourceLoaded(source)) {
      awaiting = false
      map.off('render', waiting)
      project()
    }
  }
  // A DEM tile can settle after moveend. Reproject once per burst, never on each render.
  function elevation() {
    if (dead || moving || !frame) return
    clearTimeout(terrainTimer)
    terrainTimer = window.setTimeout(project, 125)
  }
  function tile(e: { sourceId: string }) {
    if (e.sourceId === map.getTerrain()?.source) elevation()
  }
  function start() {
    clearTimeout(terrainTimer)
    moving = true
    cancel()
  }
  function end() {
    moving = false
    project()
  }
  function destroy() {
    if (dead) return
    dead = true
    cancel()
    clearTimeout(terrainTimer)
    map.off('terrain', elevation)
    map.off('sourcedata', tile)
    canvas.remove()
    map.off('movestart', start)
    map.off('moveend', end)
    map.off('resize', end)
    map.off('render', waiting)
    map.off('remove', destroy)
    document.removeEventListener('visibilitychange', project)
    media.removeEventListener('change', project)
  }
  document.addEventListener('visibilitychange', project)
  media.addEventListener('change', project)
  map.on('terrain', elevation)
  map.on('sourcedata', tile)
  map.on('movestart', start)
  map.on('moveend', end)
  map.on('resize', end)
  map.on('remove', destroy)
  return {
    update(next: Frame, visible: boolean, motion: boolean) {
      const changed = frame?.stats !== next.stats
      frame = visible ? next : undefined
      animated = motion
      if (changed && !awaiting) {
        awaiting = true
        map.on('render', waiting)
        map.triggerRepaint()
      }
      project()
    },
    destroy,
  }
}
