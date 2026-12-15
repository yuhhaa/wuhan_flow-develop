import { readableError } from '../components/terminology'

const impacts = {
  read: '文件未能读取',
  check: '草稿未通过校验',
  save: '配置未保存',
  load: '配置未能载入',
  activate: '新数据未能启用',
  attach: '配套数据未加入草稿',
}

export function importNotice(error: unknown, step: keyof typeof impacts) {
  const raw = error instanceof Error ? error.message : ''
  const impact = impacts[step]
  if (/超过.*限制|文件超过|文件过大/.test(raw))
    return '文件超过 32 MiB，' + impact + '。请选择较小的文件。'
  if (/未登记|未授权|授权已失效|登记不一致|样例引用不存在/.test(raw))
    return '未能核实文件授权或登记信息，' + impact + '。请重新选择已登记的样例或本机授权文件。'
  if (/SecurityError|QuotaExceededError/.test(error instanceof Error ? error.name : ''))
    return '浏览器无法使用本地存储，' + impact + '。请检查站点权限和可用空间后重试。'
  if (/Unexpected|JSON 语法|not valid JSON|invalid schema/i.test(raw))
    return '文件内容不符合格式要求，' + impact + '。请按样例核对文件后重试。'
  const reason = readableError(
    raw.replace(/^features\[(\d+)\]：/, (_, index) => '第 ' + (Number(index) + 1) + ' 个区域：')
      .replace('GeoJSON FeatureCollection', '地理要素集合')
      .replace('records 数组', '记录列表'),
    '未能取得有效数据',
  ).replace(/[。，；]+$/, '')
  return (reason || '未能取得有效数据') + '。' + impact + '，请核对来源、字段和单位后重试。'
}
