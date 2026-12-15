import { mergeConfig } from 'vite'
import base from '../../vite.config.ts'

// These are the two unconditional writers in the original test suite. Route
// both mkdirSync and writeFileSync to the new run, leaving assertions intact.
const reports = [
  ['/tests/od-demo.test.ts', '../docs/screenshots/aerial-od', 'schedule-report.json'],
  ['/tests/glow-emissions.test.ts', '../docs/samples', 'demo-emission-results.json'],
]
const evidence = '../docs/development/个人开发记录/袁欣雨/第一轮/evidence'

export default mergeConfig(base, {
  test: {
    // Disable optional historical report writers even in a recording shell.
    env: {
      WF_RECORD_EXPERIMENT: '',
      WF_WRITE_CORRECTION_ORACLE: '',
      WF_WRITE_FIRST_ROUND: '',
      P0_EVIDENCE: '',
      FLOW_MEASURE: '',
    },
  },
  plugins: [
    {
      name: 'isolate-round-one-reports',
      enforce: 'pre',
      transform(code, id) {
        const file = id.replaceAll('\\', '/').split('?')[0]
        const report = reports.find(([suffix]) => file.endsWith(suffix))
        if (!report) return
        const [, oldDir, name] = report
        if (code.split(oldDir).length !== 3 || !code.includes(oldDir + '/' + name)) {
          throw Error('Review changed test report paths before running ' + file)
        }
        return code.replaceAll(oldDir, evidence)
      },
    },
  ],
})
