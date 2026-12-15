import {useState} from 'react'
import {useNavigate,useLocation} from 'react-router-dom'
import {Compass,Layers} from 'lucide-react'
import {GlassDialog,GlassDialogTrigger,GlassDialogContent,GlassDialogTitle,GlassDialogClose} from '../vendor/liquid-glass/glass-dialog'
import {GlassCard} from '../vendor/liquid-glass/glass-card'
import {GlassTabs} from '../vendor/liquid-glass/glass-tabs'
import {GlassSearch} from '../vendor/liquid-glass/glass-search'
import {ChoiceMenu} from './GlassActions'
import {GlassInput} from '../vendor/liquid-glass/glass-input'
import {GlassDateReel} from '../vendor/liquid-glass/glass-date-reel'
import {GlassActionButton} from '../vendor/liquid-glass/glass-action-button'
import RangeSlider from '../vendor/liquid-glass/controls/RangeSlider'
import Switch from '../vendor/liquid-glass/controls/Switch'
import {unified} from '../platform/engine'

const pages=['overview','workspace','routing','dispatch','assessment','compare','datasets']
 .map((path,i)=>({value:'/'+path,label:['城市总览','地图工作台','路径规划','协同调度','节能减排','对比分析','数据管理'][i]}))
 .filter(p=>unified||!['/overview','/dispatch'].includes(p.value))
const layers=[{value:'pages',label:'功能页面',icon:<Layers size={16}/>,items:pages}]
export function GlassTools(){
 const navigate=useNavigate(), location=useLocation()
 const [open,setOpen]=useState(false),[tab,setTab]=useState('go')
 const [note,setNote]=useState(''),[format,setFormat]=useState('txt'),[link,setLink]=useState(true)
 const [date,setDate]=useState(()=>new Date().toLocaleDateString('sv-SE'))
 const [dim,setDim]=useState(50)
 function download(){
   const page=pages.find(p=>p.value===location.pathname)?.label??location.pathname
   const data={日期:date,页面:page,备注:note,...(link?{链接:window.location.href}:{})}
   const body=format==='json'?JSON.stringify(data,null,2):Object.entries(data).map(([k,v])=>k+'：'+v).join('\n')
   const a=document.createElement('a')
   a.href=URL.createObjectURL(new Blob([body],{type:'text/plain;charset=utf-8'}))
   a.download='WuhanFlow-'+date+'.'+format
   a.click()
   setTimeout(()=>URL.revokeObjectURL(a.href),5000)
 }
 return <GlassDialog open={open} onOpenChange={setOpen}>
   <GlassDialogTrigger className="flow-tools" aria-label="工作工具" size="sm"><Compass size={17}/>工具</GlassDialogTrigger>
   <GlassDialogContent className="flow-sheet" dim={dim/100}>
    <div className="flow-body"><GlassDialogTitle>工作工具</GlassDialogTitle>
    <GlassTabs className="flow-tabs" aria-label="工具类型" value={tab} onValueChange={setTab} options={[{value:'go',label:'页面导航'},{value:'note',label:'工作记录'}]}/>
    {tab==='go'?<>
      <GlassSearch label="搜索页面" placeholder="输入功能名称" layers={layers} onAction={item=>{setOpen(false);navigate(item.value)}}/>
      <GlassCard className="flow-links">{pages.map(p=><button key={p.value} aria-current={location.pathname===p.value?'page':undefined} onClick={()=>{setOpen(false);navigate(p.value)}}>{p.label}</button>)}</GlassCard>
      <RangeSlider label="背景遮罩强度" min={10} max={85} value={dim} onChange={setDim} showValue/>
    </>:<>
      <GlassInput aria-label="工作备注" placeholder="记录当前页面的发现" value={note} onValueChange={setNote} clearLabel="清空"/>
      <GlassDateReel intro={false} mode="date" locale="zh-CN" aria-label="记录日期" value={date} onValueChange={v=>{if(v)setDate(v)}}/>
      <div className="wf-choice-row">导出格式 <ChoiceMenu label="导出格式" value={format} choose={setFormat} options={[["txt","纯文本 TXT"],["json","结构化数据 JSON"]]}/></div>
      <Switch label="附上当前页面链接" checked={link} onChange={setLink}/>
      <GlassActionButton aria-label="导出记录" material="tinted" className="wf-export" resetAfter={2100} onAction={download} pendingLabel="生成中" successLabel="已请求下载">导出记录</GlassActionButton>
    </>}
    <GlassDialogClose>关闭</GlassDialogClose></div>
   </GlassDialogContent>
 </GlassDialog>
}

