import type { palette } from './network'

// Visual interpolation only. The existing pooled quintiles remain the control points.
const ramp = ['#519bff', '#30c9c4', '#f2d777', '#fc9247', '#f45253']
export function thermalScale(base: ReturnType<typeof palette>) {
  const { stops } = base
  const inks = stops.map((_, i) => ramp[stops.length === 1 ? 1 : Math.round((i * 4) / (stops.length - 1))])
  const rgb = inks.map((hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)))
  function paint(v: number) {
    const j = stops.findIndex((stop) => stop >= v)
    if (j < 0) return inks.at(-1) ?? '#627c92'
    if (j === 0 || v === stops[j]) return inks[j]
    const t = (v - stops[j - 1]) / (stops[j] - stops[j - 1])
    return (
      '#' +
      rgb[j]
        .map((b, i) =>
          Math.round(rgb[j - 1][i] * (1 - t) + b * t)
            .toString(16)
            .padStart(2, '0'),
        )
        .join('')
    )
  }
  return { stops, inks, paint }
}

// Activity count, never mass or vehicle speed. One scale for every scenario.
export const volumeStops = [1, 25, 100, 400] as const
export const weight = (count: number) => 1 + Math.log2(Math.max(1, count)) * 0.23
export const offset = (z: number) =>
  z <= 10 ? 0 : z < 14 ? (z - 10) * 0.625 : z < 17 ? 2.5 + ((z - 14) * 2.5) / 3 : 5
export function vector(ax: number, ay: number, bx: number, by: number, shift: number) {
  const length = Math.hypot(bx - ax, by - ay)
  if (!length || !Number.isFinite(length)) return
  const dx = (bx - ax) / length,
    dy = (by - ay) / length
  return { x: ax - dy * shift, y: ay + dx * shift, dx, dy, length }
}
