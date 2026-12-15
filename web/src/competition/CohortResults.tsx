import { useEffect, useState } from "react";

interface Cohort {
  tasks: number;
  variants: {label:string;feasible:number[];deltas:{n:number;kg:number}[]}[];
}

export function CohortResults() {
  const [open,setOpen]=useState(false),[report,setReport]=useState<Cohort|null>(null),[error,setError]=useState("");
  useEffect(()=>{
    if(!open||report)return;
    const ac=new AbortController();
    setError("");
    fetch("/competition/cohort-summary.json",{signal:ac.signal})
      .then(async r=>{if(!r.ok)throw Error();const data:Cohort=await r.json();if(!ac.signal.aborted)setReport(data);})
      .catch(()=>{if(!ac.signal.aborted)setError("实验汇总未能加载，暂无法比较。请检查本地资源，收起后重新打开。");});
    return ()=>ac.abort();
  },[open,report]);
  return <section className="content-card wf-lab"><details onToggle={e=>setOpen(e.currentTarget.open)}><summary>多任务实验与参数敏感性</summary>
    {report?<><p>固定 {report.tasks} 笔合成任务，覆盖八组起终点、四个时段、三种车型与两种能源。每行只改变所列假设。完成数包含全部请求，排放差值只在两方案均能完成的任务上相减、再求和。</p>
      <table><thead><tr>{["假设","基准完成","政策完成","优化完成","政策相对基准 · kg CO₂（配对数）","优化相对政策 · kg CO₂（配对数）"].map(t=><th key={t}>{t}</th>)}</tr></thead>
      <tbody>{report.variants.map(v=><tr key={v.label}><th>{v.label}</th>{v.feasible.map((n,i)=><td key={i}>{n}/{report.tasks}</td>)}{v.deltas.map((d,i)=><td key={i}>{d.kg.toFixed(2)}（{d.n}）</td>)}</tr>)}</tbody></table>
      <small>各地区按公开节点构造需求，统一使用 LT-01 演示规则。结果仅适用于固定样本及给定用量和因子。</small></>:<p>{error||"正在读取实验汇总…"}</p>}
  </details></section>;
}
