import {chromium,expect} from '@playwright/test';import fs from 'node:fs';import path from 'node:path';
const out=path.resolve('../docs/screenshots/policy-regional'),browser=await chromium.launch({channel:'msedge',headless:true,args:['--enable-webgl','--ignore-gpu-blocklist','--use-angle=d3d11']});
const page=await browser.newPage({viewport:{width:1440,height:900}}),samples=[];
try{
 await page.goto('http://127.0.0.1:5180/workspace');await expect(page.getByTestId('vehicles')).toHaveText('168',{timeout:60000});
 await page.waitForFunction(()=>document.querySelector('.map-canvas')?.__wuhanMap.getLayer('query-road-core'));
 await page.evaluate(()=>{const e=document.querySelector('.map-canvas');e.__wuhanClock.pause();e.__wuhanClock.seek(200);e.__wuhanApp.getState().setStyle({roadLightingMode:'manual',particles:true,particleFollowMap:true,particleDisplayScale:1,colorBy:'energy'});});
 for(const [label,zoom] of [['far',14.2],['middle',15.4],['near',16.6]]){
   await page.evaluate(z=>document.querySelector('.map-canvas').__wuhanMap.jumpTo({center:[114.2945,30.5865],zoom:z,pitch:0,bearing:0}),zoom);await page.waitForTimeout(650);
   samples.push(await page.evaluate(()=>{const e=document.querySelector('.map-canvas'),s=e.__wuhanApp.getState(),m=e.__wuhanMap,
     heads=e.__wuhanOverlay._deck.props.layers.find(l=>l.id==='traffic-heads'),p=heads.props.data.find(h=>h.id==='SYN-OD-01'),at=heads.props.getPosition(p),r=heads.props.getRadius,a=m.project(at),b=m.project([at[0]+r/95700,at[1]]);
     return {zoom:m.getZoom(),time:e.__wuhanClock.time,query:s.snapshot.query_id,stats:s.snapshot.stats,radius:r,units:heads.props.radiusUnits,min:heads.props.radiusMinPixels,billboard:heads.props.billboard,projectedRadius:Math.hypot(b.x-a.x,b.y-a.y),position:at};}));
   await page.screenshot({path:path.join(out,'scale-'+label+'.png')});
 }
 for(let i=0;i<samples.length;i++){expect(samples[i].units).toBe('meters');expect(samples[i].min).toBe(0);expect(samples[i].position).toEqual(samples[0].position);expect(samples[i].query).toBe(samples[0].query);expect(samples[i].stats).toEqual(samples[0].stats);if(i)expect(samples[i].projectedRadius).toBeGreaterThan(samples[i-1].projectedRadius);}
 await page.evaluate(()=>document.querySelector('.map-canvas').__wuhanMap.jumpTo({zoom:15.8,pitch:50,bearing:15}));await page.waitForTimeout(500);await page.screenshot({path:path.join(out,'scale-oblique.png')});
 fs.writeFileSync(path.join(out,'scale-report.json'),JSON.stringify(samples,null,2));
}finally{await browser.close();}
