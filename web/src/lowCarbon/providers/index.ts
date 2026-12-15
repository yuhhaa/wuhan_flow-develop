import type { FleetData, Scenario } from '../contracts'
import { scenarios, readScenario, sameSet, close } from '../facade'
import { createDemo } from '../mockAdapter'
import { type BatchMeta, type BatchCheck, validateBatch, demoMeta, record } from './batch'
import { adaptFleet, adaptScenarios } from './fleet'
import { deliveryFindings, transferFindings } from './transfer'
import { adaptMatching, matchingInput } from './matching'
import { adaptCarbon, carbonInput } from './carbon'
import { adaptRoad, roadInput } from './road'

export const modules = ['fleet', 'matching', 'carbon', 'road', 'scenario'] as const
export type ModuleId = (typeof modules)[number]
export type Packets = Partial<Record<ModuleId, unknown>>
export type Status = 'mock' | 'connected' | 'partial' | 'pending' | 'invalid' | 'stale'
export interface ModuleState {
  status: Status
  issues: string[]
  check?: BatchCheck
  meta?: BatchMeta
}
export type Reader = () => unknown | Promise<unknown>
export type Readers = Partial<Record<ModuleId, Reader>>
type ProviderResult<T> = ModuleState & { value?: T }
class Unavailable {
  constructor(readonly message: string) {}
}
export function provider<T>(
  id: ModuleId,
  decode: (input: unknown, meta: BatchMeta, data: FleetData) => T,
  problems: (value: T) => string[],
) {
  return {
    id,
    async read(reader?: Reader) {
      if (!reader) return null
      try {
        return await reader()
      } catch {
        return new Unavailable('读取失败，未使用其他批次补齐')
      }
    },
    parse(
      packet: unknown,
      expected: BatchMeta | null,
      data: FleetData | null,
      now: number,
    ): ProviderResult<T> {
      if (packet == null || packet instanceof Unavailable)
        return {
          status: 'pending',
          issues: [packet instanceof Unavailable ? packet.message : '模块尚未提供数据'],
        }
      if (!record(packet) || !record(packet.meta)) return { status: 'invalid', issues: ['缺少批次元数据'] }
      const check = validateBatch(expected, packet.meta, now)
      if (!check.comparable) return { status: check.stale ? 'stale' : 'invalid', issues: check.issues, check }
      const meta = packet.meta as unknown as BatchMeta
      if (packet.payload == null || (Array.isArray(packet.payload) && packet.payload.length === 0))
        return { meta, check, status: 'pending', issues: ['模块结果为空'] }
      if (id !== 'fleet' && (!data || !expected))
        return { meta, check, status: 'partial', issues: ['缺少有效车队批次，未合并'] }
      try {
        const value = decode(packet.payload, meta, data!)
        const issues = [...new Set(problems(value))]
        return {
          meta,
          check,
          value,
          status: issues.length ? 'partial' : meta.source_type === 'synthetic' ? 'mock' : 'connected',
          issues,
        }
      } catch (err) {
        return {
          meta,
          check,
          status: 'invalid',
          issues: [err instanceof Error && !(err instanceof TypeError) ? err.message : '数据结构无效'],
        }
      }
    },
  }
}

export const FleetProvider = provider('fleet', adaptFleet, (f) => (f.routes.length ? [] : ['暂无路线']))
export const MatchingProvider = provider(
  'matching',
  (p, m, d) => adaptMatching(p, d, m),
  (v) => v.issues,
)
export const CarbonAccountingProvider = provider(
  'carbon',
  (p, m, d) => adaptCarbon(p, d, m),
  (v) => Object.values(v.issues).flat(),
)
export const RoadCarbonProvider = provider(
  'road',
  (p, m, d) => adaptRoad(p, d, m),
  (v) => v.issues,
)
export const ScenarioProvider = provider(
  'scenario',
  (p, m, d) => adaptScenarios(p, d, m),
  (v) => [
    ...Object.values(v.issues).flat(),
    ...v.candidateWarnings,
    ...(v.candidates.length ? [] : ['无候选方案']),
  ],
)
const providers = [
  FleetProvider,
  MatchingProvider,
  CarbonAccountingProvider,
  RoadCarbonProvider,
  ScenarioProvider,
]

export async function readPackets(readers: Readers): Promise<Packets> {
  return Object.fromEntries(
    await Promise.all(providers.map(async (p) => [p.id, await p.read(readers[p.id])])),
  )
}
// Each endpoint supplies its own metadata. Never infer module availability from HTTP status.
export function moduleReaders(batch: string, signal: AbortSignal): Readers {
  return Object.fromEntries(
    modules.map((id) => [
      id,
      async () => {
        const response = await fetch('/api/low-carbon/v1/batches/' + encodeURIComponent(batch) + '/' + id, {
          signal,
          cache: 'no-store',
          redirect: 'error',
          headers: { Accept: 'application/json' },
        })
        if (response.status === 204 || response.status === 404) return null
        if (!response.ok) throw Error()
        if (!response.headers.get('content-type')?.includes('application/json')) return {}
        try {
          return (await response.json()) ?? {}
        } catch {
          return {}
        }
      },
    ]),
  )
}

export function demoPackets(data = createDemo(), pending = false) {
  const { orders, vehicles, scenarios, candidates, attributions } = data
  const context = pending ? { ...data.context, orderSet: ['O02', 'O09'] } : data.context
  const routes = pending ? data.routes.filter((t) => t.id === 'BASE-V01') : data.routes
  const fleet = { context, orders: orders.filter((o) => context.orderSet.includes(o.id)), vehicles, routes }
  const sample = { ...data, ...fleet }
  const meta = demoMeta(sample)
  if (pending) meta.batch_id = 'DEMO-ACCESS'
  const pack = <T>(payload: T) => ({ meta: structuredClone(meta), payload })
  return {
    fleet: pack(fleet),
    matching: pack(matchingInput(sample, meta)),
    scenario: pending ? null : pack({ scenarios, candidates, attributions }),
    carbon: pending ? null : pack(carbonInput(sample, meta)),
    road: pending ? null : pack(roadInput(sample, meta)),
  }
}

export function assemble(raw: Packets, now = Date.now(), requested?: string) {
  const fleet = FleetProvider.parse(raw.fleet, null, null, now)
  if (requested && fleet.meta && fleet.meta.batch_id !== requested) {
    fleet.status = 'invalid'
    fleet.issues = ['返回批次与请求编号不一致']
    fleet.value = undefined
  }
  const meta = fleet.value ? fleet.meta! : null
  const data: FleetData | null = fleet.value
    ? {
        ...fleet.value,
        matches: [],
        activities: [],
        carbon: [],
        factors: [],
        roads: [],
        scenarios: [],
        candidates: [],
        attributions: [],
      }
    : null
  const matching = MatchingProvider.parse(raw.matching, meta, data, now)
  const scenario = ScenarioProvider.parse(raw.scenario, meta, data, now)
  if (data) {
    data.matches = matching.value?.matches ?? []
    if (scenario.value) {
      const v = scenario.value
      data.scenarios = v.scenarios
      data.candidates = v.candidates
      data.attributions = v.attributions
    }
  }
  const carbon = CarbonAccountingProvider.parse(raw.carbon, meta, data, now)
  if (data && carbon.value) {
    const v = carbon.value
    // Keep all raw records for inspection. Quarantine the entire affected scenario before joining.
    const safe = (id: Scenario) => !v.issues[id]?.length
    data.carbon = v.carbon.filter((c) => safe(c.scenario))
    data.activities = v.activities.filter((a) => safe(a.scenario))
    data.factors = v.factors
  }
  const road = RoadCarbonProvider.parse(raw.road, meta, data, now)
  if (data) data.roads = road.value?.roads ?? []
  const reports = { fleet, matching, carbon, road, scenario }
  const conflicts = modules.flatMap((k) => {
    const f: ModuleState = reports[k]
    return f.status === 'invalid' || f.status === 'stale' ? f.issues : []
  })
  const problems: Record<Scenario, string[]> = { BASE: [], POLICY: [], COOP: [] }
  for (const id of scenarios) {
    const p = problems[id]
    p.push(...conflicts, ...(scenario.value?.issues[id] ?? []), ...(carbon.value?.issues[id] ?? []))
    if (!scenario.value) p.push(...scenario.issues)
    if (!carbon.value) p.push(...carbon.issues)
    if (!data) continue
    const s = readScenario(data, id)
    if (!s?.time || s.carbon.kgCO2e === null) p.push('排放因子或核算数据不足，路线与活动须完整')
    if (s) {
      const completed = s.scenario.completedIds
      const activities = data.activities.filter((a) => a.scenario === id)
      const carried = [
        ...new Set(activities.flatMap((a) => (a.state === 'loaded' && a.orderId ? [a.orderId] : []))),
      ]
      if (!sameSet(carried, completed)) p.push('承运活动与完成订单不符')
      if (
        id !== 'BASE' &&
        !sameSet(completed, data.scenarios.find((x) => x.id === 'BASE')?.completedIds ?? [])
      )
        p.push('完成订单集合不一致')
      const base = data.scenarios.find((x) => x.id === 'BASE')
      if (
        id !== 'BASE' &&
        base?.punctuality != null &&
        s.scenario.punctuality != null &&
        s.scenario.punctuality < base.punctuality
      )
        p.push('准时率下降，暂停同等履约减排比较')
      for (const route of data.routes.filter((r) => r.scenario === id)) {
        if (
          route.access !== 'verified' &&
          !(route.access === 'unverified' && route.simulationEligible && route.source_type === 'synthetic')
        )
          p.push(route.id + ' 路线禁止通行或权限待核')
      }
      // Detect transfers from actual loaded legs even if the optional savedTask field was omitted.
      const transfers = new Set<string>()
      for (const orderId of completed) {
        const legs = activities
          .filter((a) => a.state === 'loaded' && a.orderId === orderId)
          .sort((a, b) => a.enterS - b.enterS)
        if (new Set(legs.map((a) => a.routeId)).size !== 1) {
          p.push(orderId + ' 承运路线缺失或重复')
          continue
        }
        const first = legs[0],
          last = legs[legs.length - 1]
        const order = data.orders.find((o) => o.id === orderId)!
        p.push(...deliveryFindings(data, s.scenario, order, legs))
        if (id !== 'COOP') continue
        const original = data.activities.find(
          (a) => a.scenario === 'BASE' && a.state === 'loaded' && a.orderId === orderId,
        )
        if (!original || original.vehicleId === first.vehicleId) continue
        transfers.add(original.routeId)
        const row = matching.value?.rows.find((row) => row.orderId === orderId)
        if (
          !row ||
          row.status !== 'matchable' ||
          row.after !== first.routeId ||
          row.vehicleId !== first.vehicleId ||
          row.replaces !== original.routeId ||
          row.arrivalC === null ||
          row.waitS === null ||
          !close(row.arrivalC + row.waitS + order.pickupServiceS, first.enterS) ||
          row.arrivalD !== last.leaveS ||
          (meta?.source_type !== 'synthetic' && !row.executable)
        )
          p.push(orderId + ' 返程承接路线、时刻或独立复核依据不足')
        else p.push(...transferFindings(data, order, first, row))
      }
      if (id === 'COOP' && s.scenario.savedTask && !transfers.has(s.scenario.savedTask))
        p.push('省去任务与实际承运变更不一致')
    }
  }
  // Check decomposition against the linked activities, not just the aggregate delta.
  if (data) {
    const amount = (id: Scenario, state: string) =>
      data.activities
        .filter((a) => a.scenario === id && a.state === state)
        .reduce((n, a) => n + (a.kgCO2e ?? NaN), 0)
    const warn = (msg: string) => {
      if (scenario.value) {
        scenario.status = 'partial'
        scenario.issues.push(msg)
      }
    }
    data.attributions = data.attributions
      .filter((row) => {
        const target = row.target
        const ok = (
          [
            ['empty', row.emptyDeltaKg],
            ['loaded', row.loadedDeltaKg],
            ['wait', row.waitDeltaKg],
          ] as const
        ).every(([kind, n]) => close(amount(target, kind) - amount('BASE', kind), n))
        if (!ok || !close(row.totalDeltaKg, row.emptyDeltaKg + row.loadedDeltaKg + row.waitDeltaKg)) {
          warn(target + ' 归因与活动排放不一致或活动缺失')
          return false
        }
        return true
      })
      .map((row) => {
        const detours = data.activities.filter((a) => a.scenario === row.target && a.isDetour)
        const amount = detours.reduce((n, a) => n + (a.kgCO2e ?? NaN), 0)
        const verified =
          row.detourIncludedKg !== null &&
          detours.every((a) => close(a.detourM, a.meters)) &&
          close(amount, row.detourIncludedKg)
        if (!verified && row.detourIncludedKg !== null) warn(row.target + ' 绕行排放缺少完整活动依据')
        // The current contract has no paired experiment references for independent interventions.
        if ([row.routeDeltaKg, row.shiftDeltaKg, row.energyDeltaKg].some((v) => v !== null))
          warn(row.target + ' 独立实验引用待接入')
        return {
          ...row,
          detourIncludedKg: verified ? row.detourIncludedKg : null,
          routeDeltaKg: null,
          shiftDeltaKg: null,
          energyDeltaKg: null,
        }
      })
  }
  const reasons = (id: Scenario) => [...new Set([...problems.BASE, ...problems[id]])]
  const assessment = (id: Scenario) => {
    const blocked = reasons(id)
    return { comparable: blocked.length === 0, reasons: blocked }
  }
  const expires = Math.min(
    ...modules
      .map((id) => Date.parse(reports[id].meta?.valid_until ?? ''))
      .filter((n) => Number.isFinite(n) && n > now),
  )
  return { raw, meta, data, reports, problems, reasons, assessment, expires }
}
export type Snapshot = ReturnType<typeof assemble>
