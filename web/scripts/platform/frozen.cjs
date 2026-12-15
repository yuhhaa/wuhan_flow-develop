// Run the original harness in its own resolution context. Redirect only its report.
const fs = process.getBuiltinModule('fs')
const path = process.getBuiltinModule('path')
const { Module } = process.getBuiltinModule('module')
const original = path.resolve(__dirname, '../../../docs/optimization/universal-od-research/phase2-2-routing-quality/frozen-check.cjs')
const source = fs.readFileSync(original, 'utf8')
const target = "path.join(__dirname,'frozen-check.json')"
if (source.split(target).length !== 2) throw Error('Unexpected harness output contract')
const harness = new Module(original, module)
harness.filename = original
harness.paths = Module._nodeModulePaths(path.dirname(original))
const report = path.resolve(__dirname, '../../../docs/development/platform-integration/evidence/frozen.json')
harness._compile(source.replace(target, JSON.stringify(report)), original)
const { differences, scenarioResults, solverBundleMatchesFrozen } = JSON.parse(fs.readFileSync(report))
if (scenarioResults !== 1152 || differences.length || !solverBundleMatchesFrozen) throw Error('Frozen scenario or solver mismatch')

