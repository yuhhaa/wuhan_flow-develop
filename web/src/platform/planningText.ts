import { reasons } from './engine'

const roads: Record<string, string> = {
  motorway: '高速公路', trunk: '干线公路', primary: '主要道路', secondary: '次要道路',
  tertiary: '一般道路', unclassified: '普通道路', residential: '居住区道路', service: '内部服务道路',
  living_street: '人车共用街道', pedestrian: '步行街', footway: '人行道', cycleway: '自行车道',
  path: '小径', track: '农林道路', steps: '台阶', construction: '施工道路', road: '等级待核',
}

export function roadType(value: string) {
  const base = value.replace(/_link$/, '')
  if (!Object.hasOwn(roads, base)) return '道路等级待核'
  return roads[base] + (base === value ? '' : '匝道')
}

export function ruleLabel(rules: { id: string }[], id: string) {
  const index = rules.findIndex((rule) => rule.id === id)
  return index < 0 ? '限行规则' : '限行规则 ' + (index + 1)
}

export function accessLabel(code: string) {
  if (code === 'vehicle_positive') return '有该车型的准入依据'
  if (code === 'node_constraint') return '路口通行条件待核'
  if (code === 'outside_motor_profile') return '不在机动车路网内'
  return Object.hasOwn(reasons, code) ? reasons[code] : '通行权限待核'
}

const guidance: Record<string, string> = {
  direction_or_road_data_missing: '取点附近道路方向或数据缺失，无法吸附。请重新取点。',
  vehicle_not_admitted: '附近候选道路均不适用当前车辆。请核对车型或改选接入点。',
  permission_unverified: '附近道路的车辆准入证据不足。请核对通行条件或改选接入点。',
  level_confirmation_required: '附近存在不同层级的道路，请核对桥隧与方向。',
  directed_disconnected: '所选方向的道路不连通，无法规划。请核对两端行驶方向或重新取点。',
  fastest_exceeds_deadline: '最快路线也超出送达时限，当前方案不可行。请核对发车时间与期限。',
  fixed_origin_policy_conflict: '发车时起点处于限行时段，车辆无法出发。请核对政策或更换发车时刻。',
  fixed_destination_policy_conflict: '抵达终点时仍限行，无法按计划送达。请核对政策和发车时间。',
  full_window_exterior_infeasible: '全程限行，绕行路线不通或超出上限。请核对限行范围和绕行要求。',
  infeasible_in_scope: '当前条件下没有可行路线。请核对方向、限行时段和送达时限。',
  budget_unknown: '搜索已达到计算上限，能否通行仍未知。请核对条件后重试。',
  verification_failed: '路线未通过逐段核验，已停止展示。请核对道路与政策后重新计算。',
  zone_side_ambiguous: '候选道路与取点分处政策边界两侧，无法确认位置。请在目标道路上重新取点。',
  no_record_within_1km: '附近一公里内没有道路记录，无法选路。请放大地图后重新取点。',
  outside_75m: '取点周围 75 米内没有候选道路，无法确认方向。请靠近道路重新取点。',
  candidate_ambiguous: '多条道路符合条件，暂不能计算。请在列表中选择道路并确认方向。',
  confirmation_required: '道路方向尚未确认，暂不能计算。请核对并确认两端方向。',
}

export function planningNotice(code: string, status = '') {
  for (const key of [code, status]) {
    if (Object.hasOwn(guidance, key)) return guidance[key]
    if (Object.hasOwn(reasons, key)) return accessLabel(key) + '，当前选点不可用。请核对车型或重选道路。'
  }
  return '未获得可核验的路线结果，无法判断是否可行。请核对起终点和限行条件后重试。'
}

export function requestNotice(error: unknown) {
  const text = error instanceof Error ? error.message : ''
  if (text === '未匹配本地地点') return '本地地名中没有这个地点，请从列表选择，或在地图上取点。'
  if (text.includes('经度、纬度')) return '坐标格式或范围有误，无法查找道路。请按经度、纬度输入，或在地图上取点。'
  if (text.includes('检查原始 OD')) return '请求参数未通过检查，本次操作未完成。请核对起终点编号、坐标、车型、日期和政策。'
  if (text.includes('未能完成核验')) return '路线核验未完成，本次未输出路线。请检查路网服务后重试。'
  return '未能读取规划服务的有效响应，本次操作未完成。请检查服务连接后重试。'
}

export const routeLabel = { S0: '无政策基准', S1: '执行限行', S2: '低排放方案' } as const
