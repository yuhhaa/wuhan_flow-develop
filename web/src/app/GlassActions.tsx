import { Check, ChevronDown } from 'lucide-react'
import { GlassDropdownMenu, GlassDropdownMenuTrigger, GlassDropdownMenuContent, GlassDropdownMenuItem } from '../vendor/liquid-glass/glass-dropdown-menu'
import { GlassActionButton } from '../vendor/liquid-glass/glass-action-button'

export function ChoiceMenu({label, options, value, choose}:{
  label:string
  options: readonly (readonly [string,string])[]
  value:string
  choose:(value:string)=>void
}) {
  const current = options.find(([id])=>id===value)?.[1] ?? label
  return <GlassDropdownMenu over="center">
    <GlassDropdownMenuTrigger className="wf-choice" aria-label={label+'，'+current}>
      {current}<ChevronDown size={16}/>
    </GlassDropdownMenuTrigger>
    <GlassDropdownMenuContent className="wf-options">
      {options.map(([id,text])=><GlassDropdownMenuItem key={id} onSelect={()=>choose(id)}>
        {text}{value===id && <Check size={16}/>}
      </GlassDropdownMenuItem>)}
    </GlassDropdownMenuContent>
  </GlassDropdownMenu>
}

export function ExportAction({children,onAction}:{children:string;onAction:()=>unknown}){
  return <GlassActionButton className="wf-export" size="md" material="tinted" resetAfter={2100}
    pendingLabel="正在准备" successLabel="已发起下载" errorLabel="重试下载" onAction={onAction}>
    {children.trim()}
  </GlassActionButton>
}
