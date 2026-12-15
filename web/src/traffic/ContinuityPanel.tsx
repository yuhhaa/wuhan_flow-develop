import { useEffect, useState } from 'react'

export interface Reading {
  time:number; render:number; window:string; source:string
  loaded:number; visible:number; interpolating:number; waiting:number; interruptions:number
  duplicates:number; status:string; outside:number; filtered:number; parked:number; budget:number
  noTrack:number; disabled:boolean
}
type Host = HTMLElement & {__wfContinuity?: Reading}

const display=(t:number)=>new Date(Math.floor(t*1000)).toISOString().slice(11,23)
export function ContinuityPanel({host}:{host:HTMLElement|null}) {
  const [state,set] = useState<Reading>()
  useEffect(()=>{
    const refresh=()=>set((host as Host|null)?.__wfContinuity)
    refresh()
    const id=setInterval(refresh,240)
    return ()=>clearInterval(id)
  },[host])
  return <details open style={{position:'absolute',zIndex:8,top:48,left:'50%',transform:'translateX(-50%)',padding:'8px 12px',background:'#112433ed',color:'white',fontSize:12,lineHeight:1.6,maxWidth:'95%',maxHeight:'52%',overflow:'auto'}}>
    <summary style={{cursor:'pointer'}}>开发诊断 · 车辆连续性</summary>
    {state ? <>
      <div>时钟 {display(state.time)} · 画面 {display(state.render)}</div>
      <div>窗口 {state.window} · {state.status}</div>
      <div>来源 {state.source}</div>
      <div>已载 {state.loaded} · 可见 {state.visible} · 插值 {state.interpolating} · 等待 {state.waiting}</div>
      <div>中断 {state.interruptions} · 重复编号 {state.duplicates}</div>
      <div>视口外 {state.outside} · 筛除 {state.filtered} · 停留淡出 {state.parked}</div>
      <div>无当前轨迹 {state.noTrack} · 聚合或绘制限额 {state.budget}</div>
      {state.disabled && <div>车辆绘制已关闭或超过绘制上限</div>}
    </> : <div>等待车辆画面</div>}
  </details>
}
