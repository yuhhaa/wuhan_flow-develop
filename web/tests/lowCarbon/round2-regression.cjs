// Node 24. Replay the same assertions in place, redirecting only report paths in memory.
const fs = process.getBuiltinModule('fs')
const path = process.getBuiltinModule('path')
const { pathToFileURL } = process.getBuiltinModule('url')
const { registerHooks } = process.getBuiltinModule('module')
const mode = process.argv[2]
if (mode !== 'frozen' && mode !== 'smoke') throw Error('Expected frozen or smoke')
process.chdir(path.resolve(__dirname, '../..'))

const current = 'development/个人开发记录/袁欣雨/第二轮/evidence/'
const archived = 'development/个人开发记录/袁欣雨/第一轮/evidence/'
const entry = pathToFileURL(
  path.resolve(__dirname, mode === 'frozen' ? 'frozen.cjs' : 'platform-smoke.mjs'),
)
const browser = pathToFileURL(path.resolve('scripts/platform/browser.mjs'))
fs.mkdirSync('../docs/' + current, { recursive: true })

// Synchronous hooks cover both the CommonJS harness and the ESM browser test.
registerHooks({
  load(url, context, next) {
    if (url !== entry.href && url !== browser.href) return next(url, context)
    const text = fs.readFileSync(new URL(url), 'utf8')
    const old = url === entry.href ? archived : 'development/platform-integration/evidence/'
    if (text.split(old).length !== 2) throw Error('Review output path in ' + url)
    const format = url.endsWith('.cjs') ? 'commonjs' : 'module'
    return { format, shortCircuit: true, source: text.replace(old, current) }
  },
})
import(entry.href).catch((error) => {
  console.error(error)
  process.exitCode = 1
})
