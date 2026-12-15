import { routeLabel } from './planningText'
import { current, report, useJourney } from './engine'
export function RouteContext() {
  const route = useJourney(current),
    r = useJourney(report),
    plan = useJourney((s) => s.plan),
    past = useJourney((s) => s.past)
  if (!r || !route) return null
  const base = r.scenarios.S0?.routes[0]
  return (
    <details>
      <summary>查看{routeLabel[plan]}说明</summary>
      <p>
        {past ? '历史 2.2' : '研究 2.4'} ·{' '}
        {plan === 'S2' ? '排放优先' : r.request.objective === 'distance' ? '里程优先' : '驾驶时间优先'}。
        {base &&
          '相对基准变化 ' +
            (route.meters - base.meters).toFixed(1) +
            ' m，基准冲突 ' +
            base.policyConflicts.length +
            ' 处。'}
        等待 {route.wait} 秒，行驶估算 {route.kg.toFixed(3)} kg CO₂。权限待核{' '}
        {(route.pendingMeters / 1000).toFixed(2)} km。模型结果不能替代实际通行许可。路线仅在本地解读。
      </p>
    </details>
  )
}
