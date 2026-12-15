import {execFileSync} from 'node:child_process';
import {writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {openRun,choose,snap,out} from './photograph.mjs';

const observations=[];
const quantile=(v,p)=>[...v].sort((a,b)=>a-b)[Math.ceil(v.length*p)-1];
for(const [index,order] of ['ABC','BCA','CAB'].entries()){
  for(const mode of order){
    const run=await openRun(),{page,browser}=run;
    try{
      await choose(page,mode);
      const readyMs=performance.now()-run.started;
      const paused=await snap(page);
      assert.deepEqual(paused.stats.slice(0,3),['2,000','375,865','18,154']);
      assert.equal(paused.clock,'28800');
      await page.getByLabel('播放回放',{exact:true}).click();
      const intervals=await page.evaluate(()=>new Promise((resolve,reject)=>{
        const map=window.siteMap,samples=[];let last;
        const timeout=setTimeout(()=>{map.off('render',tick);reject(Error('No map render'));},20000);
        const start=performance.now();
        function tick(){const now=performance.now();if(last!==undefined)samples.push(now-last);last=now;
          if(now-start>=6500){clearTimeout(timeout);map.off('render',tick);resolve(samples);}}
        map.on('render',tick);
      }));
      const clockEnd=Number(await page.getByLabel('回放游标',{exact:true}).inputValue());
      assert.ok(clockEnd>28800);
      const sys=await browser.newBrowserCDPSession(),{processInfo}=await sys.send('SystemInfo.getProcessInfo');
      const sum=type=>{const ids=processInfo.filter(p=>p.type.toLowerCase()===type).map(p=>Number(p.id));assert.ok(ids.length);return '(Get-Process -ErrorAction Stop -Id '+ids.join(',')+' | Measure-Object PrivateMemorySize64 -Sum).Sum';};
      const bytes=JSON.parse(execFileSync('powershell.exe',['-NoProfile','-Command','@{renderer='+sum('renderer')+';gpu='+sum('gpu')+'}|ConvertTo-Json -Compress'],{encoding:'utf8',windowsHide:true}));
      const row={round:index+1,mode,interactiveMs:run.interactiveMs,readyMs,frames:intervals.length,frameP50:quantile(intervals,.5),frameP95:quantile(intervals,.95),rendererMiB:bytes.renderer/1048576,gpuMiB:bytes.gpu/1048576,clockEnd};
      observations.push({row,intervals,paused,bytes,edge:browser.version()});
      writeFileSync(out+'performance-raw.json',JSON.stringify(observations,null,2));
      const rows=observations.map(o=>o.row),cols=Object.keys(row);
      writeFileSync(out+'performance.csv',[cols,...rows.map(r=>cols.map(k=>r[k]))].map(r=>r.join(',')).join('\n')+'\n');
      assert.deepEqual(run.errors,[]);console.log(JSON.stringify(row));
    }finally{await run.close();}
  }
}
