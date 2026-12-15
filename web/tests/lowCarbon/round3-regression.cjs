// Run on the local 5257 acceptance machine with Node 24. Keep the old modules read-only.
const fs = process.getBuiltinModule('fs')
const path = process.getBuiltinModule('path')
const { pathToFileURL } = process.getBuiltinModule('url')
const { registerHooks } = process.getBuiltinModule('module')
const mode = process.argv[2]
if (mode !== 'frozen' && mode !== 'smoke') throw Error('Expected frozen or smoke')
process.chdir(path.resolve(__dirname, '../..'))

const root = 'D:/school/前端2/docs/development/个人开发记录/袁欣雨/第三轮/'
const target = root + 'evidence/'
const archived = 'development/个人开发记录/袁欣雨/第一轮/evidence/'
for (const name of ['TEMP', 'TMP', 'TMPDIR']) process.env[name] = root + 'runtime'
process.env.PYTHONDONTWRITEBYTECODE = '1'
process.env.NODE_DISABLE_COMPILE_CACHE = '1'
for (const dir of [target, process.env.TEMP]) {
  if (!fs.statSync(dir).isDirectory()) throw Error('Missing acceptance directory ' + dir)
}

const entry = pathToFileURL(path.resolve(__dirname, mode === 'frozen' ? 'frozen.cjs' : 'platform-smoke.mjs'))
const browser = pathToFileURL(path.resolve('scripts/platform/browser.mjs'))
// Change only the destination literals in memory. The smoke test still reads archived CSVs.
const outputs = new Map([
  [entry.href, mode === 'frozen'
    ? ["'../../../docs/" + archived + "frozen.json'", target + 'frozen.json']
    : ["docs + '" + archived + "platform-smoke.json'", target + 'platform-smoke.json']],
  [browser.href, ["'../docs/development/platform-integration/evidence/'", target]],
])
registerHooks({
  load(url, context, next) {
    const pair = outputs.get(url)
    if (!pair) return next(url, context)
    const [old, destination] = pair
    const text = fs.readFileSync(new URL(url), 'utf8')
    if (text.split(old).length !== 2) throw Error('Review output path in ' + url)
    const format = url.endsWith('.cjs') ? 'commonjs' : 'module'
    return { format, shortCircuit: true, source: text.replace(old, JSON.stringify(destination)) }
  },
})
import(entry.href).catch((error) => {
  console.error(error)
  process.exitCode = 1
})
