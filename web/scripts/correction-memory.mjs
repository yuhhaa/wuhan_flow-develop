// Isolated smaller replay for a full object graph. Persist aggregate sizes and structural references only.
import fs from "node:fs/promises";
import { chromium, expect } from "@playwright/test";

const browser = await chromium.launch({channel:"msedge"});
try {
  const page = await browser.newPage({viewport:{width:1440,height:900}});
  await page.addInitScript(() => localStorage.setItem("wuhan-flow-replay-date-v1", JSON.stringify({
    schema:1, source_kind:"synthetic", input:{date:"2026-10-18", fleet:384, seed:20261018, policyStart:7, policyEnd:19, restriction:"occupancy"}
  })));
  await page.goto((process.env.CHECK_URL ?? "http://127.0.0.1:5349")+"/workspace");
  await expect(page.getByTestId("vehicles").first()).toHaveText("384",{timeout:120000});
  const cdp=await page.context().newCDPSession(page);
  await cdp.send("HeapProfiler.collectGarbage");
  const heap=await cdp.send("Runtime.getHeapUsage");
  const chunks=[];
  let bytes=0;
  const cap=450*1024*1024;
  cdp.on("HeapProfiler.addHeapSnapshotChunk",({chunk})=>{
    bytes+=Buffer.byteLength(chunk);
    if(bytes<=cap)chunks.push(chunk);
    else chunks.length=0;
  });
  await cdp.send("HeapProfiler.takeHeapSnapshot",{reportProgress:false});
  const result={fleet:384,version:browser.version(),heap,workers:page.workers().length,snapshotBytes:bytes,processed:false};
  if(bytes<=cap){
    const data=JSON.parse(chunks.join(""));chunks.length=0;
    const {nodes,edges,strings}=data,meta=data.snapshot.meta;
    const nf=meta.node_fields,ef=meta.edge_fields,nw=nf.length,ew=ef.length;
    const type=nf.indexOf("type"),name=nf.indexOf("name"),size=nf.indexOf("self_size"),count=nf.indexOf("edge_count");
    const types=meta.node_types[type],edgeTypes=meta.edge_types[ef.indexOf("type")];
    const groups={},large=[];
    for(let j=0;j<nodes.length;j+=nw){
      const t=types[nodes[j+type]],label=strings[nodes[j+name]];
      const key=/^(ArrayBuffer|Float(32|64)Array|Uint(8|16|32)Array|HTMLCanvasElement|Worker)$/.test(label)?label:t;
      groups[key]??={count:0,selfBytes:0};groups[key].count++;groups[key].selfBytes+=nodes[j+size];
      if(t==="array" && nodes[j+size]>=100000)large.push({j,selfBytes:nodes[j+size],parents:[]});
    }
    const selected=large.sort((a,b)=>b.selfBytes-a.selfBytes).slice(0,8);
    const targets=new Map(selected.map(v=>[v.j,v]));
    const metaEdgeType=ef.indexOf("type"),toNode=ef.indexOf("to_node"),edgeName=ef.indexOf("name_or_index");
    function safe(s){return /^[a-zA-Z_.$() ][a-zA-Z0-9_.$() ]{0,46}$/.test(s)?s:"(other)";}
    function parentsOf(wanted){
      let e=0;
      for(let j=0;j<nodes.length;j+=nw){
        const end=e+nodes[j+count]*ew;
        for(;e<end;e+=ew){
          const target=wanted.get(edges[e+toNode]);if(!target||target.parents.length>=6)continue;
          const kind=edgeTypes[edges[e+metaEdgeType]];
          if(kind==="weak")continue;
          const key=["element","hidden"].includes(kind)?"[index]":safe(strings[edges[e+edgeName]]??"");
          target.parents.push({j,name:safe(strings[nodes[j+name]]),edge:key});
        }
      }
    }
    parentsOf(targets);
    const parentNodes=new Map(selected.flatMap(v=>v.parents.map(p=>[p.j,{parents:[]}])));
    parentsOf(parentNodes);
    result.largestArrays=selected.map(v=>({selfBytes:v.selfBytes,retainers:v.parents.map(p=>({
      name:p.name,edge:p.edge,parents:parentNodes.get(p.j).parents.map(q=>({name:q.name,edge:q.edge}))
    }))}));
    result.groups=groups;result.processed=true;
  }
  await fs.writeFile("../docs/algorithm-correction/evidence/workspace-heap-384.json",JSON.stringify(result,null,2));
  console.log("snapshot processed",result.processed,"bytes",bytes);
} finally {await browser.close();}
