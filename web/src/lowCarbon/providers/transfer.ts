import type { FleetData, Order, TransportActivity, ScenarioResult } from '../contracts'
import { close } from '../facade'
import type { MatchingRow } from './matching'

// Check the upstream assignment against vehicle capacity, recorded stops and the service level.
// No routing, matching or emissions are recomputed here.
export function deliveryFindings(
  data: FleetData,
  plan: ScenarioResult,
  order: Order,
  legs: TransportActivity[],
) {
  const first = legs[0],
    last = legs[legs.length - 1]
  const issues: string[] = []
  const vehicle = data.vehicles.find((v) => v.id === first.vehicleId)
  if (
    !vehicle ||
    order.volumeM3 > vehicle.capacityM3 ||
    order.weightKg > vehicle.capacityKg ||
    order.requiredClass === 'unknown' ||
    order.requiredEnergy === 'unknown' ||
    vehicle.vehicleClass !== order.requiredClass ||
    vehicle.energy !== order.requiredEnergy
  )
    issues.push(order.id + ' 车型、能源或额定载重与容积不符')
  const pickup = first.enterS - order.pickupServiceS
  const within =
    pickup >= order.earliestPickup &&
    pickup <= order.latestPickup &&
    last.leaveS <= order.latestDelivery &&
    last.leaveS >= order.earliestDelivery
  if (plan.onTimeIds.includes(order.id) !== within) issues.push(order.id + ' 准时交付声明与取送时窗不符')
  return issues
}

export function transferFindings(
  data: FleetData,
  order: Order,
  first: TransportActivity,
  match: MatchingRow,
) {
  const issues: string[] = []
  const vehicle = data.vehicles.find((v) => v.id === first.vehicleId)!
  const before = data.routes.find((route) => route.id === match.before)
  const after = data.routes.find((route) => route.id === match.after)
  if (!before || !after) return ['缺少插单前后路线']
  const activities = (route: string) =>
    data.activities.filter((a) => a.routeId === route).sort((a, b) => a.enterS - b.enterS)
  const original = activities(before.id)
  const current = activities(after.id)
  const approach = current.filter((a) => a.leaveS <= first.enterS && a.state !== 'wait').at(-1)
  const waits = current.filter(
    (a) =>
      a.state === 'wait' &&
      a.start === order.pickup &&
      a.enterS >= (approach?.leaveS ?? after.departureS) &&
      a.leaveS <= first.enterS,
  )
  const at = approach?.leaveS ?? after.departureS
  const wait = waits.reduce((s, a) => s + a.durationS, 0)
  if (match.arrivalC !== at || match.waitS !== wait || !close(at + wait + order.pickupServiceS, first.enterS))
    issues.push(order.id + ' 到站、等待与取货服务时刻不一致')
  // The return is available after unloading the outbound order, not at the beginning of the round trip.
  const outbound = current
    .filter((a) => a.state === 'loaded' && a.end === vehicle.origin && a.leaveS <= first.enterS)
    .at(-1)
  const drop = data.orders.find((o) => o.id === outbound?.orderId)
  const start = outbound?.leaveS ?? after.departureS
  const back = current.find((a) => a.enterS >= start && a.start === vehicle.origin && a.state !== 'wait')
  if (
    !back ||
    back.enterS < vehicle.availableAt ||
    back.enterS < start + (drop?.dropServiceS ?? 0) ||
    after.stops.at(-1) !== vehicle.depot ||
    before.stops.at(-1) !== vehicle.depot
  )
    issues.push(vehicle.id + ' 返程出发早于可用或卸货时间，或回场不符')
  const detour = (rows: TransportActivity[]) => rows.reduce((s, a) => s + a.detourM, 0)
  if (match.extraM === null || !close(detour(current) - detour(original), match.extraM))
    issues.push(order.id + ' 相对原路线的新增绕行与行驶活动不符')
  if (
    original.some(
      (a) => a.state === 'loaded' && !current.some((c) => c.state === 'loaded' && c.orderId === a.orderId),
    )
  )
    issues.push(vehicle.id + ' 插单后未保留原有运输任务')
  return issues
}
