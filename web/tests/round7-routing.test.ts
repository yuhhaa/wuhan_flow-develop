import { describe, expect, it } from 'vitest'
import { type Edge, type Report, type Request24, type Route } from '../src/platform/engine'
import { completeReport, edgeCsv, reportNotice } from '../src/platform/routeEvidence'
import { planningNotice } from '../src/platform/planningText'

const q: Request24 = {
  mode: 'simulation', massT: null, avoid: false, vehicle: 'heavy', energy: 'fuel',
  date: '2026-12-12', depart: 86390, deadline: 180, window: 100, maxDetour: 60, objective: 'distance',
  origin: { sid: 11, direction: 1, point: [114, 30] },
  destination: { sid: 11, direction: -1, point: [114.0003, 30] }, rules: [],
}

function witness(hash: string, wait: number): Route {
  const origin = q.depart + wait
  const forward: Edge = {
    sid: 11, direction: 1, way: 14, name: '模拟,"出口"', layer: '-1', bridge: '', tunnel: 'yes',
    highway: 'primary_link', roadAccessEvidence: 'truck_positive_missing',
    coordinates: [[114, 30], [114.001, 30]], from: 1, to: 2,
    meters: 100, kg: 0.1, enter: origin, leave: origin + 10, zones: [],
  }
  const reverse: Edge = {
    ...forward, direction: -1, from: 2, to: 1, meters: 70, kg: 0.07,
    coordinates: [[114.001, 30], [114.0003, 30]], enter: origin + 10, leave: origin + 17,
  }
  return {
    edges: [forward, reverse], wait, drive: 17, meters: 170, kg: 0.17, hash, witnessSha256: hash,
    pendingMeters: 170, repeatedSegments: 1, revisitedNodes: 0, policyConflicts: [],
    audit: { edges: 2, gates: [], unknownMeters: 170 },
  }
}

function sample(): Report {
  const quality = { upper: 170, lower: 170, provedInScope: true, termination: 'static_bound_attained' }
  const section = { quality, status: 'verified_feasible', unit: 'm', policyCheck: 'independently_verified' }
  return {
    status: 'evaluated', version: 'synthetic-test', request: structuredClone(q), requestSha256: 'test',
    scenarios: {
      S0: { ...section, policyCheck: 'counterfactual_replay', routes: [witness('base', 0)] },
      S1: { ...section, routes: [witness('fixed', 0)] },
      S2: { ...section, routes: [witness('green', 60), witness('alternative', 20)] },
    },
  }
}

describe('第七轮 · 仅展示与所提交条件一致的完整研究路线', () => {
  it('跨午夜出发，S2 允许起点等待，S0 允许显示反事实冲突', () => {
    const data = sample()
    data.scenarios.S0!.routes[0].policyConflicts = [{ sid: 11, rule: 'test', enter: 86400, leave: 86401 }]
    expect(completeReport(data,q)).toBe(true)
    expect(completeReport(data,{ ...q, depart: q.depart - 1 })).toBe(false)
    expect(completeReport(data,{ ...q, energy: 'electric' })).toBe(false)
  })
  it('失去独立审核记录、边数不符、未成功或审核类型不符均拒绝', () => {
    const data = sample(), section = data.scenarios.S1!, r = section.routes[0]
    section.status = 'verification_failed'
    expect(completeReport(data,q)).toBe(false)
    section.status = 'verified_feasible'
    section.policyCheck = 'no_witness'
    expect(completeReport(data,q)).toBe(false)
    section.policyCheck = 'independently_verified'
    r.audit!.edges = 1
    expect(completeReport(data,q)).toBe(false)
    delete r.audit
    expect(completeReport(data,q)).toBe(false)
  })
  it('S2 备选的政策冲突也会阻止整个响应进入当前路线', () => {
    const data = sample(), r = data.scenarios.S2!.routes[1]
    r.policyConflicts.push({ sid: 11, rule: 'test', enter: 86420, leave: 86421 })
    expect(completeReport(data,q)).toBe(false)
    r.policyConflicts = []
    r.edges[1].zones.push({ rule: 'test', enter: 86420, leave: 86421, active: true, decision: '基准冲突' })
    expect(completeReport(data,q)).toBe(false)
  })
  it('权限未知只能保留在研究模拟，不能转为可通行', () => {
    const data = sample()
    data.request.mode = 'strict'
    expect(completeReport(data,data.request)).toBe(false)
    data.request.mode = 'simulation'
    data.scenarios.S1!.routes[0].edges[0].roadAccessEvidence = 'denied'
    expect(completeReport(data,q)).toBe(false)
  })
  it('同坐标不同节点、方向错误、时刻或汇总不连续均拒绝', () => {
    const data = sample(), r = data.scenarios.S1!.routes[0]
    for (const delta of [{from: 3}, {direction: 1}, {enter: 86401}, {meters: 75}, {kg: 0.11}]) {
      const bad = structuredClone(data)
      Object.assign(bad.scenarios.S1!.routes[0].edges[1],delta)
      expect(completeReport(bad,q)).toBe(false)
    }
    r.edges[1].coordinates[0] = [114.00101, 30]
    expect(completeReport(data,q)).toBe(false)
  })
  it('请求不可达和无有效候选时保留真实原因，不伪造政策判定', () => {
    const data = { ...sample(), status: 'directed_disconnected', scenarios: {} }
    expect(completeReport(data,q)).toBe(true)
    for (const [stage,text] of Object.entries({ physical:'不同路网分量',direction:'单行',turns:'转向',access:'准入' })) {
      const layers = {physical:true,direction:true,turns:true,access:true,[stage]:false}
      expect(reportNotice({...data,connectivity:{layers}})).toContain(text)
    }
    expect(planningNotice('outside_75m')).toContain('75 米')
    expect(planningNotice('no_record_within_1km')).toContain('没有道路记录')
    expect(planningNotice('direction_or_road_data_missing')).toContain('数据缺失')
  })
})

describe('第七轮 · 逐段 CSV 不拼接或静默回退其他路线', () => {
  it('遵循所选备选方向、绝对秒和原始层级，等待仅首段记一次，不能继承首选证明', () => {
    const data = sample()
    const rows = edgeCsv(data,'S2',1,false).trimEnd().split('\r\n')
    expect(rows).toHaveLength(3)
    expect(rows[1]).toContain('"alternative"')
    expect(rows[1]).toContain('"尚未证明"')
    expect(rows[1]).toContain('"模拟,""出口"""')
    expect(rows[1]).toContain('"yes","-1"')
    expect(rows[1]).toContain(',20,86410,86420,100,0.1,')
    expect(rows[2]).toContain(',0,86420,86427,70,0.07,')
    expect(rows[2]).toContain(',-1,2,1,')
    expect(() => edgeCsv(data,'S2',2,false)).toThrow()
  })
  it('同段发生掉头时，午夜冲突只出现在后一次经过的行', () => {
    const data = sample()
    data.scenarios.S0!.routes[0].policyConflicts = [{sid:11,rule:'midnight', enter:86400,leave:86401}]
    const rows = edgeCsv(data,'S0',0,false).trimEnd().split('\r\n')
    expect(rows[1]).not.toContain('midnight')
    expect(rows[2]).toContain('midnight')
  })
  it('历史路线使用自身指纹并标注历史对照，防止道路名称被表格识别成公式', () => {
    const data = sample(), r = data.scenarios.S0!.routes[0]
    r.witnessSha256 = 'old-hash'
    r.edges[0].name = '=1+2'
    const csv = edgeCsv(data,'S0',0,true)
    expect(csv).toContain('"历史对照"')
    expect(csv).toContain('"old-hash"')
    expect(csv).toContain("\"'=1+2\"")
  })
})
