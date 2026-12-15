import {open,init,save} from './browser.mjs'
import assert from 'node:assert/strict'
const browser=await open()
const r={browser:browser.version()}
try{
 const lite=await init(browser,5257,false)
 await lite.p.locator('.wf-flat polygon').first().waitFor()
 await lite.p.locator('.map-error').getByText('重试地图').click()
 await lite.p.locator('.wf-flat polygon').first().waitFor()
 await lite.nav('运输规划')
 await lite.p.locator('.wf-desk').waitFor()
 await lite.p.waitForFunction(()=>document.querySelector('.wf-end select')?.options.length>1)
 r.noWebgl={fallback:true,retry:true,coordinates:true,errors:lite.errors}
 await lite.p.close()
 const {p,ready,errors,markers}=await init(browser)
 await ready()
 await p.route('**/geo/city-v1/sim/**',route=>route.fulfill({status:503,body:''}))
 await p.getByLabel('切换二维/三维',{exact:true}).click()
 await p.getByText(/沙盘资源不可用/).first().waitFor()
 await p.waitForFunction(()=>!m.getLayer('wuhan-city-landmarks')&&!m.getTerrain()&&!m.getSource('city-v1-sim'))
 r.after503=await markers()
 await p.unroute('**/geo/city-v1/sim/**')
 await p.getByLabel('切换二维/三维',{exact:true}).click()
 await p.waitForFunction(()=>!!m.getLayer('wuhan-city-landmarks')&&!!m.getSource('city-v1-sim')&&m.isSourceLoaded('city-v1-sim'))
 r.recovery=await markers()
 r.errors=errors
 assert.deepEqual(lite.errors,[])
 assert.deepEqual(errors,[])
 console.log('fallback passed')
}finally{save('fallback',r);await browser.close()}
