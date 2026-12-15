import { useSyncExternalStore, useLayoutEffect, useRef, useState, type CSSProperties, type ComponentPropsWithoutRef } from 'react'
import { Check, ChevronDown } from 'lucide-react'
import { GlassDropdownMenu, GlassDropdownMenuContent, GlassDropdownMenuItem, GlassDropdownMenuSeparator, GlassDropdownMenuTrigger } from '../vendor/liquid-glass/glass-dropdown-menu'
import './FieldMenu.css'

type Entry = { text:string; index:number; disabled:boolean; group:string }
type Props = ComponentPropsWithoutRef<'select'>

// Keep the browser's option/value resolution and dispatch a real change event.
// Reading the live options also handles implicit values, conditional groups and async data.
// Static markup must retain the selected option before a canvas or DOM exists.
const subscribe = () => () => {}
export function FieldMenu(props:Props) {
  const interactive = useSyncExternalStore(subscribe,()=>true,()=>false)
  return interactive ? <InteractiveMenu {...props}/> : <select {...props}/>
}

function InteractiveMenu({id, className, style, title, ...props}:Props) {
  const native = useRef<HTMLSelectElement>(null)
  const [label,setLabel] = useState('')
  const [entries,setEntries] = useState<Entry[]>([])
  const [container,setContainer] = useState<HTMLDialogElement>()
  const [open,setOpen] = useState(false)
  const [center,setCenter] = useState(0)
  useLayoutEffect(()=>{
    const field=native.current!
    setLabel(field.selectedOptions[0]?.label ?? '')
    if(!open) return
    readOptions(field)
  },[open,props.children,props.value])
  function readOptions(field:HTMLSelectElement){
    setContainer(field.closest('dialog') ?? undefined)
    setEntries(Array.from(field.options,(opt,index)=>{
      const group=opt.parentElement instanceof HTMLOptGroupElement ? opt.parentElement : null
      return {index,text:opt.label,disabled:opt.disabled || !!group?.disabled,group:group?.label ?? ''}
    }))
  }
  function choose(index:number) {
    const field=native.current
    if(!field || field.disabled || !field.options[index] || field.selectedIndex===index) return
    field.selectedIndex=index
    field.dispatchEvent(new Event('change',{bubbles:true}))
    setLabel(field.selectedOptions[0]?.label ?? '')
  }
  function toggle(next:boolean) {
    setOpen(next)
    if(!next)return
    const field=native.current!
    readOptions(field)
    const box=field.previousElementSibling?.getBoundingClientRect()
    if(!box)return
    setCenter(box.top + box.height/2)
  }
  return <>
    <GlassDropdownMenu over="center" open={open} onOpenChange={toggle}>
      <GlassDropdownMenuTrigger id={id} className={'wf-field-menu '+(className??'')} style={style}
        disabled={props.disabled} title={title||label} aria-label={props['aria-label']}
        aria-labelledby={props['aria-labelledby']} aria-describedby={props['aria-describedby']}>
        <span>{label || '请选择'}</span><ChevronDown size={16} aria-hidden/>
      </GlassDropdownMenuTrigger>
      <GlassDropdownMenuContent className="wf-field-options" container={container}
        style={{'--wf-center':center+'px'} as CSSProperties}>
        {entries.flatMap(({index,text,group,disabled})=>[
          ...(index && group!==entries[index-1].group ? [<GlassDropdownMenuSeparator key={'sep'+index}/>]:[]),
          <GlassDropdownMenuItem key={index} disabled={disabled} onSelect={()=>choose(index)}>
            <span title={text}>{group && group!==entries[index-1]?.group && <small>{group}</small>}{text}</span>
            {native.current?.selectedIndex===index && <Check size={16} aria-hidden/>}
          </GlassDropdownMenuItem>
        ])}
      </GlassDropdownMenuContent>
    </GlassDropdownMenu>
    <select {...props} ref={native} className="wf-native-value" hidden aria-hidden tabIndex={-1}/>
  </>
}
