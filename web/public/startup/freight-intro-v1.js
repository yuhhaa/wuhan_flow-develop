// Original Canvas 2D motion artwork. Coordinates are illustrative, in design units.
(() => {
  'use strict';
  const key = 'wf.freight-intro.v1';
  const root = document.getElementById('root');
  if (!root || document.querySelector('#freight-intro')) return;
  try {
    if (sessionStorage.getItem(key)) return;
    sessionStorage.setItem(key, '1');
  } catch { /* Storage may be disabled. The entry runs only once per document. */ }

  const overlay = document.createElement('section');
  overlay.id = 'freight-intro';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('aria-label', 'WUHAN FLOW · 武汉低排放区车流可视化平台');
  overlay.innerHTML = `<style>
    #freight-intro{position:fixed;inset:0;z-index:2147483600;overflow:hidden;background:radial-gradient(ellipse at 48% 58%,#122b38 0%,#0a1928 51%,#070f1c 100%);color:#e3f2f3;font-family:"Segoe UI","Microsoft YaHei",sans-serif}
    #freight-intro canvas{display:block;width:100%;height:100%;pointer-events:none}
    #freight-intro button{position:absolute;top:max(22px,env(safe-area-inset-top));right:max(24px,env(safe-area-inset-right));padding:8px 15px;min-height:40px;border:1px solid #44606d;border-radius:24px;background:#101f2c;color:#c4d6db;letter-spacing:.08em;font:14px/1.3 inherit;cursor:pointer}
    #freight-intro button:focus-visible{outline:2px solid #81e1cf;outline-offset:3px}
    #freight-intro .still{position:absolute;inset:0;display:grid;align-content:center;justify-items:center;gap:13px}
    #freight-intro .still b{font:650 clamp(25px,6vw,48px)/1.2 "Segoe UI",sans-serif;letter-spacing:.06em}
    #freight-intro .still em{font-style:normal;color:#85daca;font-weight:400}
    #freight-intro .still small{color:#a5c2c4;letter-spacing:.12em}
    #freight-intro .still[hidden]{display:none}
    #freight-intro.replay-ready{--reveal:min(45%,max(156px,24%));clip-path:inset(0 0 var(--reveal) 0);mask-image:linear-gradient(to bottom,black calc(100% - var(--reveal) - 4%),transparent calc(100% - var(--reveal)))}
    #freight-intro output{position:absolute;left:0;right:0;bottom:12%;font-size:13px;text-align:center;color:#b5c9ce}
    #freight-intro.leaving{opacity:0;transition:opacity 140ms ease-out}
    @media(prefers-reduced-motion:reduce){#freight-intro.leaving{transition:none}}
  </style><div class="still"><img src="/favicon.svg" width="42" height="42" alt=""><b>WUHAN <em>FLOW</em></b><small>武汉低排放区车流可视化平台</small></div><output aria-live="polite"></output><button type="button">跳过</button>`;
  const button = overlay.querySelector('button');
  const still = overlay.querySelector('.still');
  const status = overlay.querySelector('output');
  const priorFocus = document.activeElement;
  const requestedDataset = new URLSearchParams(location.search).get('dataset');
  const previouslyInert = root.inert;
  document.body.append(overlay);
  root.inert = true;
  button.focus({preventScroll:true});
  performance.mark('wf-intro-open');

  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  let finished = false, ready = false, ended = false, skipped = false, raf = 0, fade = 0;
  let last = null, elapsed = 0, lastDraw = -100, painter = null;
  const total = 2650;
  const events = new AbortController();
  const listener = {signal:events.signal};
  const observer = new MutationObserver(inspect);
  observer.observe(root, {childList:true, subtree:true, attributes:true, attributeFilter:['disabled']});
  const limit = setTimeout(() => close('timeout'), 9000);
  function close(reason) {
    if (ended) return;
    ended = true;
    observer.disconnect();
    clearTimeout(limit);
    clearTimeout(fade);
    cancelAnimationFrame(raf);
    events.abort();
    painter?.dispose();
    painter = null;
    overlay.remove();
    root.inert = previouslyInert;
    if (priorFocus instanceof HTMLElement && priorFocus.isConnected && priorFocus !== document.body)
      priorFocus.focus({preventScroll:true});
    else if (reason === 'skip') root.querySelector('nav a.active, nav a')?.focus({preventScroll:true});
    performance.mark('wf-intro-exit-' + reason);
  }
  function settle() {
    if (!finished || !ready || ended || fade) return;
    if (skipped) { close('skip'); return; }
    if (motion.matches) { close('ready'); return; }
    overlay.classList.add('leaving');
    fade = setTimeout(() => close('ready'), 145);
  }
  function inspect() {
    if (root.querySelector('.global-error')) { close('error'); return; }
    if (ready) return;
    const workspace = /^\/(workspace\/?|)$/.test(location.pathname);
    // An explicitly selected unavailable dataset has a working recovery link.
    const gated = requestedDataset && new URLSearchParams(location.search).get('dataset')===requestedDataset &&
      root.querySelector('.dataset-gate a') && root.querySelector('.dataset-gate h2')?.textContent !== '正在准备本地演示配置';
    const replay=root.querySelector('[aria-label="播放回放"]:not(:disabled),[aria-label="暂停回放"]:not(:disabled)');
    ready = Boolean(workspace ? replay || gated :
      root.querySelector('main:not([hidden]) button,main:not([hidden]) input,main:not([hidden]) a'));
    if (ready) {
      clearTimeout(limit);
      if (workspace && replay && !finished) {
        // Open the real timeline and adjacent map as soon as they accept input.
        // Passive visitors still see the entire film. The original input event
        // reaches the original business control even when it ends the film.
        root.inert=previouslyInert;
        overlay.removeAttribute('aria-modal');
        overlay.classList.add('replay-ready');
        for (const type of ['pointerdown','focusin','wheel'])
          root.addEventListener(type,()=>close('interaction'),{capture:true,passive:true,signal:events.signal});
      }
      observer.disconnect();
      performance.mark('wf-intro-app-ready'); settle();
    }
  }
  function staticFrame() {
    cancelAnimationFrame(raf);
    painter?.dispose();
    painter = null;
    still.hidden = false;
    finished = true;
    settle();
  }
  function frame(now) {
    if (ended || finished || document.hidden) return;
    if (last !== null) elapsed += now-last;
    last = now;
    const interval=ready ? painter.interval : Math.max(32,painter.interval);
    if (elapsed-lastDraw >= interval || elapsed >= total) {
      try { painter.draw(Math.min(total,elapsed)); }
      catch { close('fallback'); return; }
      lastDraw = elapsed;
    }
    if (elapsed >= total) {
      finished = true;
      performance.mark('wf-intro-film-end');
      if (!ready) status.textContent = '正在准备工作台…';
      settle();
    } else raf = requestAnimationFrame(frame);
  }
  function skip() {
    if (ready) { close('skip'); return; }
    skipped=true;status.textContent='正在准备工作台…';staticFrame();
  }
  button.addEventListener('click', skip, listener);
  document.addEventListener('keydown', e => {
    if (['Enter',' ','Escape'].includes(e.key)) {
      e.preventDefault(); e.stopImmediatePropagation(); skip();
    } else if (e.key === 'Tab') {
      if (ready) { close('interaction'); }
      else { e.preventDefault(); button.focus(); }
    }
  }, {capture:true,signal:events.signal});
  document.addEventListener('visibilitychange', () => {
    resumeFrame();
  }, listener);
  function resumeFrame(){
    cancelAnimationFrame(raf);last=null;
    if(!document.hidden && !ended && !finished && painter)raf=requestAnimationFrame(frame);
  }
  document.addEventListener('freeze',()=>{cancelAnimationFrame(raf);last=null;},listener);
  document.addEventListener('resume',resumeFrame,listener);
  window.addEventListener('pagehide', () => close('navigation'), listener);
  motion.addEventListener('change', () => { if (motion.matches) staticFrame(); }, listener);

  // All per-frame inputs are prepared once per viewport. No WebGL context or worker.
  function makePainter() {
    const canvas = document.createElement('canvas');
    canvas.setAttribute('aria-hidden','true');
    overlay.prepend(canvas);
    const g = canvas.getContext('2d');
    if (!g) { canvas.remove(); return null; }
    const clamp = n => Math.min(1,Math.max(0,n));
    const ease = n => { n=clamp(n); return n*n*(3-2*n); };
    const blend = (a,b,t) => a+(b-a)*t;
    let seed = 12491;
    function rand() { seed = (Math.imul(seed,1664525)+1013904223)>>>0; return seed/4294967296; }
    function poly(points, closed=false) {
      const path = new Path2D();
      path.moveTo(...points[0]);
      for (let i=1;i<points.length;i++) path.lineTo(...points[i]);
      if (closed) path.closePath();
      return path;
    }
    // A common ground projection for the two bank grids and the truck wheels.
    const project = (x,z,h=0) => [x+0.57*z, 63+0.09*x-0.37*z-h];
    const profile = (points,z) => points.map(([x,h])=>project(x,z,h));
    const faces=[], targets=[];
    function line(points, ink='#8dced7', fill='', width=1.2, closed=false) {
      faces.push({path:poly(points,closed),ink,fill,width});
      for (let i=1;i<points.length+(closed?1:0);i++) {
        const a=points[i-1], b=points[i%points.length];
        const count=Math.max(1,Math.round(Math.hypot(b[0]-a[0],b[1]-a[1])/2.6));
        for(let j=0;j<count;j++) targets.push([blend(a[0],b[0],j/count),blend(a[1],b[1],j/count)]);
      }
    }
    // Original articulated long-haul tractor, viewed from the front passenger quarter.
    // Trailer, cab rake, aerodynamic fairing and wheel assemblies are separate silhouettes.
    function wheel(x,r) {
      const [cx,cy]=project(x,-1,r);
      for(const ratio of [1,.73,.42]) {
        const pts=[];
        for(let j=0;j<40;j++){const a=j*Math.PI/20;pts.push([cx+Math.cos(a)*r*ratio*.93,cy+(Math.sin(a)+Math.cos(a)*.09)*r*ratio]);}
        line(pts,ratio===1?'#94b1bb':'#709ca7',ratio===1?'#091824':ratio===.73?'#20333d':'#36525b',1.4,true);
      }
    }
    function face3(points,ink,fill,width=1) { line(points.map(p=>project(...p)),ink,fill,width,true); }
    const alloy='#b6d1d3', edge='#71a7b4';
    face3([[-205,0,105],[-205,57,105],[52,57,105],[52,0,105]],alloy,'#344c57');
    face3([[-205,0,37],[52,0,37],[52,0,105],[-205,0,105]],edge,'#233b48');
    face3([[52,0,37],[52,57,37],[52,57,105],[52,0,105]],edge,'#17303e');
    for(let i=-197;i<50;i+=15) line(profile([[i,41],[i,101]],0),'#54727e','',.7);
    for(const h of [40,99]) line(profile([[-203,h],[51,h]],0),alloy,'',1.4);
    line(profile([[-197,24],[39,24],[42,34],[-197,34]],0),edge,'#132533',1,true);
    line(profile([[39,21],[159,21],[166,31],[41,33]],0),edge,'#1e343e',1,true);
    const cab=[[84,31],[84,85],[91,99],[122,99],[144,86],[156,61],[171,53],[172,24],[153,22],[146,41],[131,45],[117,39],[108,24],[86,24]];
    line(profile(cab,0),alloy,'#29424d',1.6,true);
    face3([[91,0,99],[91,55,99],[122,55,99],[122,0,99]],alloy,'#3a5360');
    face3([[122,0,99],[122,55,99],[144,55,86],[144,0,86]],edge,'#365563');
    face3([[144,0,86],[144,55,86],[156,55,61],[156,0,61]],alloy,'#152b38',1.5);
    face3([[156,0,61],[156,55,61],[171,55,53],[171,0,53]],edge,'#44606a');
    face3([[171,0,53],[171,55,53],[172,55,24],[172,0,24]],alloy,'#203943');
    for(const h of [30,34,38,42]) line([project(172,9,h),project(172,47,h)],edge,'',1.2);
    for(const z of [3,43]) line([project(172,z,47),project(172,z+9,47)],'#ffcc90','',2.8);
    line(profile([[100,84],[136,82],[149,62],[99,62]],0),edge,'#102937',1.1,true);
    line(profile([[96,88],[96,37],[109,37],[117,52],[151,55]],0),edge);
    line(profile([[101,57],[109,57]],0),alloy,'',2);
    line(profile([[137,77],[142,77],[148,71]],-3),alloy,'',1.4);
    line(profile([[139,76],[146,76],[146,67],[140,67]],-5),edge,'#162935',1,true);
    line(profile([[89,28],[106,28],[109,33],[89,33]],-1),edge,'#354c57',1,true);
    line(profile([[84,31],[66,31],[66,44],[84,44]],0),edge,'#425865',1,true);
    for(const x of [-172,-141,-110,60,132]) wheel(x,x===132?20:14);
    // Yangtze bend, Han tributary and bank-aligned street fragments; an abstract atlas.
    const bank=[[-920,210],[-550,140],[-290,85],[-96,42],[40,28],[175,39],[390,91],[690,112],[1000,92]];
    const han=[[-800,-290],[-550,-190],[-390,-103],[-250,-68],[-150,-19],[-96,42]];
    const drawBank=(points,dy)=>poly(points.map(([x,y])=>[x,y+dy]));
    const water=[drawBank(bank,0),drawBank(bank,21),drawBank(han,0),drawBank(han,9)];
    const streets=new Path2D(),arterials=new Path2D(),routes=[];
    function road(pts,major=false){
      (major?arterials:streets).addPath(poly(pts));
      for(let i=1;i<pts.length;i++) routes.push({a:pts[i-1],b:pts[i],major});
    }
    for(let side=0;side<2;side++) {
      const nodes=[];
      for(let j=0;j<13;j++){
        const row=[];
        for(let i=0;i<28;i++){
          const x=-1100+i*82+j*14+(rand()-.5)*30;
          const wave=55+34*Math.sin(x/175);
          row.push([x,wave+(side?1:-1)*(48+j*26)+(rand()-.5)*14]);
        }
        nodes.push(row);
        road(row,j%5===0);
        if(j) for(let i=0;i<28;i++) if(rand()>.23)road([nodes[j-1][i],row[i]],i%8===0);
      }
    }
    const lane=[[-1100,-30],[-540,14],[-270,38],[240,85],[515,106],[1050,65]];
    road(lane,true);
    const lanePath=poly(lane);
    const movingDash=[85,2100],solidDash=[];
    const junctions=Array.from({length:19},(_,i)=>({x:-530+i*58,y:14+(i*58)*.09}));
    const crest=poly([[-214,-14],[-193,-25],[-172,-14],[-193,-3],[-214,-14]]);
    const layer1=poly([[-214,-6],[-193,5],[-172,-6]]);
    const layer2=poly([[-214,2],[-193,13],[-172,2]]);
    function wordmark(ctx) {
      ctx.strokeStyle='#80ddcb';ctx.lineJoin='round';ctx.lineWidth=2.8;
      ctx.stroke(crest);ctx.stroke(layer1);ctx.stroke(layer2);
      ctx.font='650 47px "Segoe UI",Arial,sans-serif';
      ctx.fillStyle='#e0eded';ctx.fillText('WUHAN',-149,12);
      const end=-149+ctx.measureText('WUHAN').width;
      ctx.fillStyle='#80ddcb';ctx.font='350 47px "Segoe UI",Arial,sans-serif';ctx.fillText('FLOW',end+13,12);
    }
    // Sample the exact local wordmark once, then explicitly discard the mask bitmap.
    const mask=document.createElement('canvas'); mask.width=470;mask.height=70;
    const mg=mask.getContext('2d',{willReadFrequently:true}); mg.translate(235,40); wordmark(mg);
    const pixels=mg.getImageData(0,0,470,70).data, letters=[];
    for(let y=0;y<70;y+=2)for(let x=0;x<470;x+=2)if(pixels[(y*470+x)*4+3]>100)letters.push([x-235,y-40]);
    mask.width=mask.height=0;
    const colors=['#65b7cc','#80ccd3','#a8d9d7','#88bed0','#84d6c1'];
    const pool=Array.from({length:940},(_,i)=>{
      const seg=routes[Math.floor(rand()*routes.length)], phase=rand();
      return {seg,phase, speed:.42+rand()*.62, delay:rand()*.22, life:.65+rand()*.35,
        size:1+rand()*1.45, alpha:.35+rand()*.65, ink:colors[i%colors.length],
        target:targets[Math.floor(rand()*targets.length)], brand:letters[Math.floor(rand()*letters.length)]};
    });
    const trails=Array.from({length:26},()=>({x:-202-rand()*120, y:37+rand()*60,len:22+rand()*85}));
    let sx=1,sy=1,count=pool.length,scale=1,interval=16,slowFrames=0,lastPaint=0;
    function resize(){
      const w=overlay.clientWidth,h=overlay.clientHeight;
      const low=w<=600||navigator.hardwareConcurrency<=4||navigator.deviceMemory<=4||navigator.connection?.saveData;
      const dpr=Math.min(devicePixelRatio||1,low?1:1.5);
      canvas.width=Math.max(1,Math.round(w*dpr));canvas.height=Math.max(1,Math.round(h*dpr));
      scale=Math.min(w/(w<600?535:780),h/420,1.68)*dpr;
      sx=canvas.width/2;sy=canvas.height*.51;
      count=low?360:w<900?600:940;interval=low?30:15;
      canvas.dataset.particles=String(count);
    }
    resize(); window.addEventListener('resize',resize,listener);
    return {
      get interval(){return interval;},
      dispose(){canvas.width=canvas.height=0;canvas.remove();},
      draw(t){
        if(t-lastPaint>55 && t>100 && ++slowFrames===5) {
          count=Math.min(count,480);interval=30;canvas.dataset.particles=String(count);
        }
        lastPaint=t;
        const reveal=ease(t/450), build=ease((t-320)/650), drive=ease((t-1070)/840);
        const gather=ease((t-1760)/540), final=ease((t-2100)/270);
        const tx=-65+drive*112,ty=-9+drive*10;
        g.setTransform(1,0,0,1,0,0);g.clearRect(0,0,canvas.width,canvas.height);
        g.setTransform(scale,0,0,scale,sx,sy);g.lineJoin='round';g.lineCap='round';
        g.globalAlpha=reveal*(.64-.49*gather);g.lineWidth=1.2;g.strokeStyle='#406777';
        for(const path of water)g.stroke(path);
        g.strokeStyle='#284452';g.lineWidth=.64;g.stroke(streets);
        g.strokeStyle='#3b6572';g.lineWidth=.9;g.stroke(arterials);
        g.globalAlpha=reveal*(1-gather)*.72;
        g.strokeStyle='#548a97';g.lineWidth=1.3;g.stroke(lanePath);
        // Moving highlight flows along the transport corridor.
        g.setLineDash(movingDash);g.lineDashOffset=-(t*.63);g.strokeStyle='#85d5ce';g.lineWidth=2;g.stroke(lanePath);g.setLineDash(solidDash);
        for(const n of junctions){
          const pulse=clamp(1-Math.abs(n.x-(-530+t*.64))/135);
          g.globalAlpha=reveal*(1-gather)*(.18+.8*pulse);g.fillStyle='#91d9d6';
          g.beginPath();g.arc(n.x,n.y,1.4+1.3*pulse,0,Math.PI*2);g.fill();
        }
        g.save();g.translate(tx,ty);
        g.globalAlpha=build*(1-gather);
        if(g.globalAlpha>.002) {
          for(const f of faces){
            if(f.fill){g.fillStyle=f.fill;g.fill(f.path);}
            g.lineWidth=f.width;g.strokeStyle=f.ink;g.stroke(f.path);
          }
          g.globalAlpha=(1-gather)*drive*.45;g.strokeStyle='#69c8d2';g.lineWidth=1;
          g.beginPath();
          for(const s of trails){const x=s.x-(t*.15+s.y)%35;g.moveTo(x,s.y);g.lineTo(x-s.len,s.y-s.len*.09);}
          g.stroke();
        }
        g.restore();
        const visibleCount=ready?count:Math.min(count,480);
        for(let i=0;i<visibleCount;i++){
          const p=pool[i],u=(p.phase+t*.00042*p.speed)%1;
          const nx=blend(p.seg.a[0],p.seg.b[0],u),ny=blend(p.seg.a[1],p.seg.b[1],u);
          const toTruck=ease((t-270)/690-p.delay), toBrand=ease((t-1710)/580-p.delay);
          let x=blend(nx,p.target[0]+tx,toTruck), y=blend(ny,p.target[1]+ty,toTruck);
          x=blend(x,p.brand[0],toBrand); y=blend(y,p.brand[1],toBrand)-Math.sin(Math.PI*toBrand)*(18+45*p.phase);
          g.globalAlpha=reveal*p.alpha*(.3+.7*ease(Math.sin(Math.PI*u)/p.life))*(1-final*.82);
          g.fillStyle=p.ink;g.fillRect(x,y,p.size,p.size);
        }
        if(final>0){
          g.globalAlpha=final;wordmark(g);
          g.textAlign='center';g.font='15px "Microsoft YaHei","Segoe UI",sans-serif';g.fillStyle='#a9c3c7';
          g.fillText('武汉低排放区车流可视化平台',0,54);g.textAlign='left';
        }
        g.globalAlpha=1;
      }
    };
  }
  inspect();
  if (ended) return;
  try {
    if (!motion.matches) painter=makePainter();
    if (!painter) staticFrame();
    else {
      still.hidden=true;
      painter.draw(0);
      if(!document.hidden) raf=requestAnimationFrame(frame);
    }
  } catch { close('fallback'); }
})();

