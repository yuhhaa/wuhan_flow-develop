// Same harness and module resolution as scripts/platform/frozen.cjs.
// Only the output path changes. The archived code and evidence stay read-only.
const fs = process.getBuiltinModule('fs')
const path = process.getBuiltinModule('path')
const { Module } = process.getBuiltinModule('module')
const original = path.resolve(
  __dirname,
  '../../../docs/optimization/universal-od-research/phase2-2-routing-quality/frozen-check.cjs',
)
const source = fs.readFileSync(original, 'utf8')
const target = "path.join(__dirname,'frozen-check.json')"
if (source.split(target).length !== 2) throw Error('Unexpected harness output contract')
const harness = new Module(original, module)
harness.filename = original
harness.paths = Module._nodeModulePaths(path.dirname(original))
const report = path.resolve(
  __dirname,
  '../../../docs/development/个人开发记录/袁欣雨/第一轮/evidence/frozen.json',
)
fs.mkdirSync(path.dirname(report), { recursive: true })
harness._compile(source.replace(target, JSON.stringify(report)), original)
const { counts, differences, scenarioResults, solverBundleMatchesFrozen } = JSON.parse(
  fs.readFileSync(report),
)
if (
  counts.archive !== 192 ||
  counts['explicit-v3'] !== 192 ||
  scenarioResults !== 1152 ||
  differences.length ||
  !solverBundleMatchesFrozen
) {
  throw Error('Frozen scenario or solver mismatch')
}
