import { describe, expect, it } from 'vitest'
import { queryNotice, readableError, stateText } from '../src/components/terminology'
import { importNotice } from '../src/datasets/importNotice'
import { accessLabel, planningNotice, requestNotice, roadType, ruleLabel } from '../src/platform/planningText'

describe('面向用户的规划和数据提示', () => {
  it('道路等级译为中文，未收录的等级和权限保持待核', () => {
    expect(roadType('motorway_link')).toBe('高速公路匝道')
    expect(roadType('residential')).toBe('居住区道路')
    expect(roadType('unmapped_value')).toContain('待核')
    expect(accessLabel('truck_positive_missing')).toContain('待核')
    expect(accessLabel('denied')).toContain('禁止')
    expect(accessLabel('unmapped_value')).toBe('通行权限待核')
    expect(accessLabel('constructor')).toBe('通行权限待核')
  })

  it('限行规则按当前顺序显示，原始规则编号不暴露也不改写', () => {
    const rules = [{ id: 'daily-all' }, { id: 'daily-heavy' }]
    expect(ruleLabel(rules, 'daily-all')).toBe('限行规则 1')
    expect(ruleLabel(rules, 'daily-heavy')).toBe('限行规则 2')
    expect(ruleLabel(rules, 'unmapped_rule')).toBe('限行规则')
    expect(rules[0].id).toBe('daily-all')
  })

  it('预算不足不能判为不通，未复核的路线不能展示', () => {
    expect(planningNotice('transition_budget', 'budget_unknown')).toMatch(/计算上限.*未知.*请/)
    expect(planningNotice('verification_failed')).toMatch(/核验.*停止展示.*请/)
    expect(planningNotice('fastest_exceeds_deadline')).toMatch(/送达时限.*不可行.*请/)
    expect(planningNotice('directed_disconnected')).toMatch(/不连通.*无法规划.*请/)
    expect(planningNotice('no_record_within_1km')).toMatch(/没有道路记录.*无法选路.*请/)
  })

  it('服务异常不回显响应体，未知状态不直接输出接口枚举', () => {
    expect(requestNotice(new Error('请输入经度、纬度'))).toMatch(/坐标.*无法.*请/)
    expect(requestNotice(new Error('{"error":"机密内容"}'))).not.toContain('机密内容')
    expect(planningNotice('new_error_code')).toMatch(/无法判断.*请/)
    expect(stateText('new_error_code')).toBe('状态待确认')
    expect(stateText('__proto__')).toBe('状态待确认')
    expect(stateText('cancelled')).toBe('已取消')
  })

  it('区分统计失败、范围不足、无活动和筛选为空', () => {
    const notices = [
      queryNotice('error'),
      queryNotice('ready', 'no_coverage'),
      queryNotice('ready', 'zero_time'),
      queryNotice('empty', 'filtered_empty'),
      queryNotice('blocked'),
    ]
    expect(new Set(notices).size).toBe(notices.length)
    for (const notice of notices) expect(notice).toMatch(/。请/)
  })

  it('文件授权、大小、区域错误均交代影响与后续操作', () => {
    expect(importNotice(new Error('未登记的演示资产'), 'activate')).toMatch(/授权.*未能启用.*请/)
    expect(importNotice(new Error('文件超过32 MiB'), 'read')).toMatch(/32 MiB.*未能读取.*请/)
    const reason = importNotice(new Error('features[2]：面环未闭合'), 'attach')
    expect(reason).toMatch(/第 3 个区域.*面环未闭合.*未加入草稿.*请/)
    expect(reason).not.toContain('features')
    expect(importNotice(new SyntaxError('Unexpected token 用户内容'), 'read')).not.toContain('用户内容')
  })

  it('混有本地路径、后端字段或堆栈的异常回退到安全说明', () => {
    for (const message of [
      '读取失败 C:\\private\\sample.txt',
      '错误：vehicle_token',
      '远程连接 https://example.invalid/ 失败',
      '错误：TypeError: bad payload',
      '错误\n  at handler',
    ]) expect(readableError(message, '请重试')).toBe('请重试')
    expect(readableError('超出用户设定到达时限', '请重试')).toBe('超出用户设定到达时限')
  })
})
