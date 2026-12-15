import first from './round.config.mjs'

// Keep the original checks, disabled optional writers and both mkdir/write redirects.
const previous = first.plugins.find((p) => p.name === 'isolate-round-one-reports')
if (typeof previous?.transform !== 'function') throw Error('Review the previous report isolation plugin')
const archived = '../docs/development/个人开发记录/袁欣雨/第一轮/evidence'
const current = '../docs/development/个人开发记录/袁欣雨/第二轮/evidence'
const redirect = {
  ...previous,
  name: 'isolate-round-two-reports',
  transform(code, id) {
    const result = previous.transform(code, id)
    if (result === undefined) return
    if (result.split(archived).length !== 3) throw Error('Review report paths in ' + id)
    return result.replaceAll(archived, current)
  },
}
export default { ...first, plugins: first.plugins.map((p) => (p === previous ? redirect : p)) }
