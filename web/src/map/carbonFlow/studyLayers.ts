import type { Feature } from 'geojson'
import type { RegionFeature } from '../../contracts'
import type { Network } from './network'

export function studyZones(n: Network, regions: RegionFeature[]) {
  const base = regions.find((f) => f.properties.code === 'LT-01')
  const result: Feature[] = [
    {
      type: 'Feature',
      properties: {
        kind: 'zone',
        code: 'LT-01',
        name: base?.properties.name ?? '模拟限行区',
        group: '区域',
        color: '#c4cbd5',
      },
      geometry: n.p.zone,
    },
  ]
  const seen = new Set(['LT-01'])
  for (const {
    geometry,
    properties: { code, name },
  } of regions) {
    if (!code || seen.has(code) || !geometry) continue
    const group = /Polygon$/.test(geometry.type)
      ? '区域'
      : /LineString$/.test(geometry.type)
        ? '道路'
        : /Point$/.test(geometry.type)
          ? '位置'
          : ''
    if (!group) continue
    seen.add(code)
    const color = group === '区域' ? '#acb7cb' : '#c1baca'
    result.push({ type: 'Feature', geometry, properties: { kind: 'zone', code, name, group, color } })
  }
  return result
}
