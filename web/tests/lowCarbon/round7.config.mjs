import base from './round2.config.mjs'
import { resolve } from 'node:path'
import { mkdirSync } from 'node:fs'
const before = '../docs/development/个人开发记录/袁欣雨/第二轮/evidence'
const target = 'D:/school/前端2/docs/development/个人开发记录/袁欣雨/第七轮'
const out = target + '/evidence'
mkdirSync(out, { recursive: true })
const prior = base.plugins.find((p) => p.name === 'isolate-round-two-reports')
const plugin = {
  ...prior,
  name: 'isolate-round-seven-reports',
  transform(source, id) {
    const next = prior.transform(source, id)
    if (next === undefined) return
    if (next.split(before).length !== 3) throw Error('Check output path: ' + id)
    return next.replaceAll(before, out)
  },
}
export default {
  ...base,
  cacheDir: resolve(target, 'runtime/vitest'),
  plugins: base.plugins.map((p) => (p === prior ? plugin : p)),
}
