// Preserve the frozen schedule report when replaying the original suite.
import {mergeConfig} from 'vite'
import base from '../../vite.config.ts'
const oldReport='../docs/screenshots/aerial-od/schedule-report.json'
const newReport='../docs/development/platform-integration/evidence/test-schedule.json'
export default mergeConfig(base,{
  plugins:[{
    name:'isolate-schedule-report',enforce:'pre',
    transform(code,id){
      if(!id.replaceAll('\\','/').endsWith('/tests/od-demo.test.ts'))return
      if(code.split(oldReport).length!==2)throw Error('Check schedule report output before running')
      return code.replace(oldReport,newReport)
    }
  }]
})
