import type { EnergyType, Permission, Vehicle } from '../../lowCarbon/contracts'
import type { MatchingRow } from '../../lowCarbon/providers/matching'
import type { ModuleId, Snapshot } from '../../lowCarbon/providers'

// Display wording only. The providers decide eligibility, comparability and verification.
export const truckClass: Record<Vehicle['vehicleClass'], string> = {
  light: '轻型货车',
  medium: '中型货车',
  heavy: '重型货车',
  unknown: '车型待确认',
}
export const fuel: Record<EnergyType, string> = {
  diesel: '柴油',
  electric: '纯电动',
  fuel: '燃油',
  unknown: '能源类型待确认',
}
export const permission: Record<Permission, string> = {
  verified: '已核实通行条件',
  prohibited: '禁止通行',
  conditional: '符合指定条件才可通行',
  unknown: '缺少通行依据',
  unverified: '尚未核实通行条件',
}
export const validation: Record<MatchingRow['validation_status'], string> = {
  verified: '路线已通过独立核验',
  failed: '路线核验未通过',
  pending: '路线正在等待核验',
  unknown: '尚未收到路线核验结果',
  unverified: '路线尚未通过独立核验',
}

export function matchAdvice(row: MatchingRow, canCompare: boolean) {
  if (row.validation_status === 'failed')
    return '路线核验未通过，请检查路线和限行条件。核验通过前不能按此路线派车。'
  if (row.access === 'prohibited') return '这条路线禁止该车通行。请更换车辆或调整路线，再核对取货和送达时间。'
  if (row.access === 'conditional')
    return '这辆车需满足指定条件才能通行。请先核对车型、载重和通行时段，再决定能否接单。'
  if (row.status === 'rejected') return row.reason + '。本单暂不能交给这辆车，请更换车辆或调整取送安排。'
  if (row.status === 'conditional') return row.reason + '。请确认附加条件和取送时间，再决定是否接单。'
  if (row.status === 'unknown') {
    if (row.reasonCodes.includes('ACCESS_UNKNOWN') || row.reason.includes('通行依据'))
      return '道路通行条件尚未核实，暂时无法判断这辆车能否接单。请核对车型与沿途限行规定。'
    return row.reason + '。暂时无法判断能否接单，请核对订单要求、车辆余量和两端的取送时间。'
  }
  if (row.executable && canCompare)
    return row.reason + '。' + validation[row.validation_status] + '，请在派车前确认现场情况。'
  if (row.source_type === 'synthetic' && row.simulationEligible)
    return (
      (canCompare ? '按模拟条件，这辆车可以接单。' : '模拟匹配记录显示车辆满足接单条件。') +
      '道路通行条件尚未核实，当前仅支持模拟试算。' +
      validation[row.validation_status] +
      '，不能据此派车。'
    )
  return (
    permission[row.access] +
    '，' +
    validation[row.validation_status] +
    '。暂不派车，请核对这批订单的路线和通行记录。'
  )
}

const moduleNames: Record<ModuleId, string> = {
  fleet: '订单与车辆',
  matching: '返程匹配',
  scenario: '运输方案',
  carbon: '排放核算',
  road: '路段排放',
}

// Keep IDs, backend diagnostics and field names inside the technical disclosure.
export function batchAdvice(snap: Snapshot) {
  for (const key of Object.keys(moduleNames) as ModuleId[]) {
    const { check, status, issues } = snap.reports[key]
    const name = moduleNames[key]
    if (check && !check.checks.contract)
      return name + '的文件版本与当前平台不兼容，无法一起分析。请重新导出同一版本的数据。'
    if (status === 'stale') return name + '的结果已过期，暂时不能比较减排结果。请重新计算并读取最新批次。'
    if (check && !check.comparable) {
      const c = check.checks
      if (!c.time) return name + '的计算时间或有效期不一致。请核对时区，重新读取同时生成的结果。'
      if (!c.units) return name + '使用的计量单位不同。请先统一里程、时长、能耗及排放单位。'
      if (!c.network || !c.route || !c.policy)
        return (
          name +
          '使用的' +
          (!c.network ? '路网版本不一致' : !c.route ? '路线版本不一致' : '限行规则版本不一致') +
          '，暂时不能比较减排结果。请使用相同的道路和限行条件重新计算。'
        )
      if (!c.method || !c.factor || !c.boundary)
        return '排放计算的方法、因子或统计范围不一致，暂时不能比较。请按同一口径重新核算。'
      if (!c.source) return '数据来源不一致，暂时不能比较减排结果。请检查是否混用了模拟和实际运输记录。'
      return '当前订单、车辆和运输结果不属于同一批次，暂时不能比较减排结果。请重新选择同一批次的文件。'
    }
    if (status === 'invalid' && !check)
      return name + '缺少批次信息，暂时无法与其他数据合并。请重新导出含批次编号和计算时间的文件。'
    if (key === 'fleet' && status === 'invalid') {
      if (issues.some((x) => /批次|订单集合|需求/.test(x)))
        return '当前订单、车辆和运输结果不属于同一批次，暂时不能比较减排结果。请核对批次编号和运输需求。'
      return '订单、车辆或路线记录未通过核验，无法展示本批结果。请检查文件中的站点、车辆和取送时间。'
    }
    if (key === 'fleet' && status === 'pending') {
      if (issues.some((x) => x.includes('读取失败')))
        return '未能读取本批订单和车辆。请检查网络和批次编号后重试，或选择模拟批次。'
      return '尚未收到本批订单和车辆信息，无法查看运输方案。请检查批次编号后重试，或选择模拟批次。'
    }
  }
  return ''
}

export function comparisonAdvice(snap: Snapshot, reasons: string[], row?: MatchingRow) {
  const batch = batchAdvice(snap)
  if (batch) return batch
  const { matching, carbon, scenario } = snap.reports
  const details = reasons.join(' ')
  if (row && (row.status !== 'matchable' || row.validation_status === 'failed'))
    return matchAdvice(row, false)
  if (/准时率下降|准时交付|取送时窗/.test(details))
    return '准时率下降或取送时间与订单记录不符，暂不比较减排效果。请核对实际取送时间及订单要求。'
  if (/完成订单|履约订单|承运活动|未保留原有/.test(details))
    return '两种方案的订单完成情况不一致，暂不比较减排效果。请核对每笔订单的签收和承运记录。'
  if (/容积|额定载重|车型/.test(details))
    return '车辆规格与订单要求不符，暂时无法比较。请核对车型、能源、载重和容积。'
  if (/等待与取货|可用或卸货/.test(details))
    return '取货时间与车辆实际到站或卸货记录不符，无法确认接单安排。请核对装卸、等待和返程时间。'
  if (/禁止通行或权限/.test(details))
    return '沿途有路段禁止通行或尚未核实通行条件，暂不比较。请检查车辆准入要求并重新核验路线。'
  if (/返程承接|省去任务|绕行|插单路线/.test(details) || matching.status === 'invalid') {
    if (matching.status === 'pending')
      return '缺少返程接单记录，无法确认省去了哪趟运输。请补充这批订单的车辆匹配结果。'
    return '接单记录与调整前后的行程未能相互印证，暂时无法比较。请核对承运车辆、取送时刻和原派车任务。'
  }
  if (scenario.status === 'pending')
    return '还没有本批运输方案，无法对比车队表现。请先提供同一批订单的独立派车和协同运输结果。'
  if (scenario.status === 'invalid')
    return '运输方案中有记录未通过核验。请检查同一批订单的完成情况和行程，再比较排放。'
  if (snap.reports.road.status === 'invalid')
    return '路段排放与本批行驶记录不符，暂时不能比较。请核对车辆、路段与行驶时段。'
  if (/等待能耗/.test(details))
    return '缺少车辆在站点等待时的能耗记录，暂不能算出完整排放。请补充等待能耗及其来源。'
  if (!carbon.value || /核算|排放|因子/.test(details))
    return '部分排放计算依据缺失，暂不能给出完整减排结论。请核对行驶、等待期间的能耗记录和排放因子。'
  return '两种运输方案暂时无法比较。请查看数据核验明细，补齐同一批次的记录。'
}
