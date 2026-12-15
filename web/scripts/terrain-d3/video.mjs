import {writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {open,ready,jump,save,out} from './browser.mjs';

const run=await open(),{p}=run;
try{
 await p.getByRole('button',{name:'演示布局'}).click();await p.getByLabel('切换二维/三维',{exact:true}).click();
 await jump(p,[114.409,30.55,14.4,55,-25]);await ready(p);await p.getByLabel('播放回放',{exact:true}).click();
 const cdp=await p.context().newCDPSession(p);
 // Record the real full viewport, including UI, into a detached canvas used only as the encoder input.
 const format=await p.evaluate(()=>{
  const canvas=document.createElement('canvas');canvas.width=1440;canvas.height=900;
  const ctx=canvas.getContext('2d',{alpha:false});const stream=canvas.captureStream(30);
  const mime=['video/mp4;codecs=avc1.42001E','video/webm;codecs=vp9','video/webm;codecs=vp8'].find(t=>MediaRecorder.isTypeSupported(t));
  const recorder=new MediaRecorder(stream,{mimeType:mime,videoBitsPerSecond:5000000}),chunks=[];
  recorder.ondataavailable=e=>{if(e.data.size)chunks.push(e.data);};
  const done=new Promise(resolve=>recorder.onstop=()=>{const r=new FileReader();r.onload=()=>resolve(r.result.split(',')[1]);r.readAsDataURL(new Blob(chunks,{type:mime}));});
  window.walkCapture={ctx,stream,recorder,done,frames:0,first:0};return mime;
 });
 let writing=false;const errors=[];let closing=false;
 cdp.on('Page.screencastFrame',async e=>{
  await cdp.send('Page.screencastFrameAck',{sessionId:e.sessionId}).catch(()=>{});
  if(writing||closing)return;writing=true;
  try{await p.evaluate(async data=>{
    const s=window.walkCapture,raw=Uint8Array.from(atob(data),c=>c.charCodeAt(0));
    const im=await createImageBitmap(new Blob([raw],{type:'image/jpeg'}));s.ctx.drawImage(im,0,0,1440,900);im.close();
    if(!s.frames){s.recorder.start(500);s.first=performance.now();}
    s.frames++;
  },e.data);}catch(err){if(!closing)errors.push(String(err));}finally{writing=false;}
 });
 await cdp.send('Page.startScreencast',{format:'jpeg',quality:93,maxWidth:1440,maxHeight:900,everyNthFrame:1});
 await p.evaluate(()=>window.siteMap.triggerRepaint());await p.waitForFunction(()=>window.walkCapture.frames>0);
 const cameras=await p.evaluate(async()=>{
  const m=window.siteMap,poses=[];const checkpoints=[[114.4122,30.552,14.8,58,8,4800],[114.421,30.559,14.2,54,35,4500],[114.428,30.56,13.6,56,62,4500]];
  for(const [x,y,z,pitch,bearing,duration] of checkpoints){
   const settled=new Promise(resolve=>m.once('moveend',resolve));
   m.easeTo({center:[x,y],zoom:z,pitch,bearing,duration,essential:true});await settled;
   poses.push({center:m.getCenter().toArray(),zoom:m.getZoom(),pitch:m.getPitch(),bearing:m.getBearing()});
  }
  return poses;
 });
 closing=true;await cdp.send('Page.stopScreencast');
 const data=await p.evaluate(async()=>{const s=window.walkCapture;
  s.recorder.stop();const duration=performance.now()-s.first;s.stream.getTracks().forEach(t=>t.stop());return {bytes:await s.done,frames:s.frames,duration};
 });
 const file='东湖山水漫游.'+(format.includes('mp4')?'mp4':'webm');writeFileSync(out+file,Buffer.from(data.bytes,'base64'));
 const decoded=await p.evaluate(async({bytes,format})=>{
  const raw=Uint8Array.from(atob(bytes),v=>v.charCodeAt(0)),video=document.createElement('video');
  const ready=new Promise((resolve,reject)=>{video.onloadeddata=resolve;video.onerror=reject;});
  const url=URL.createObjectURL(new Blob([raw],{type:format}));video.src=url;await ready;
  const result={width:video.videoWidth,height:video.videoHeight,duration:Number.isFinite(video.duration)?video.duration:null};URL.revokeObjectURL(url);return result;
 },{bytes:data.bytes,format});
 assert.ok(data.duration>=10000&&data.duration<=60000&&data.frames>15);assert.equal(decoded.width,1440);assert.equal(decoded.height,900);assert.deepEqual(errors,[]);
 save('video.json',{file,format,elapsedMs:data.duration,capturedFrames:data.frames,decoded,cameras,errors});
}finally{await run.close();}
