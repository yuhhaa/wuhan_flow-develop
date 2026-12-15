import { useMemo, useState, useRef, type CSSProperties } from "react";
import { GlassDropdownMenu, GlassDropdownMenuTrigger, GlassDropdownMenuContent, GlassDropdownMenuItem } from '../vendor/liquid-glass/glass-dropdown-menu';
import { ChevronDown, Search } from "lucide-react";
import { useApp } from "../stores/app";
import { coverageLabel } from "../map/geography";
export function RegionSelector() {
  const { filter, regions, active, setFilter, focus } = useApp();
  const [open,setOpen] = useState(false);
  const [search,setSearch] = useState("");
  const anchor = useRef<HTMLDivElement>(null);
  const [center,setCenter] = useState(0);
  const choices = useMemo(
    () => [...new Map(regions.map((r) => [r.properties.code, r])).values()],
    [regions],
  );
  const selected = choices.filter((r) =>
    filter.regions.includes(r.properties.code),
  );
  const matches = choices.filter((r) =>
    (r.properties.name + r.properties.code)
      .toLowerCase()
      .includes(search.toLowerCase()),
  );
  const choose = (code: string) => {
    setFilter({ regions: code ? [code] : [] });
    focus(code || "__coverage");
    setOpen(false);
    setSearch("");
  };
  return (
    <div className="region-select">
      <div ref={anchor}>
        <GlassDropdownMenu over="center" open={open} onOpenChange={next=>{
          const box=anchor.current?.getBoundingClientRect();
          if(next && box) setCenter(box.top+box.height/2);
          if(!next) setSearch("");
          setOpen(next);
        }}>
          <GlassDropdownMenuTrigger className="wf-field-menu" aria-label="分析范围">
            {selected.length>1 ? selected.length+" 个分析范围" : selected[0]?.properties.name || "当前数据覆盖范围"}
            <ChevronDown size={16}/>
          </GlassDropdownMenuTrigger>
          <GlassDropdownMenuContent className="wf-field-options wf-area-options" style={{'--wf-center':center+'px'} as CSSProperties}>
            <label className="wf-area-search">
              <Search size={16}/>
              <input autoFocus aria-label="搜索分析范围" placeholder="搜索名称或编号" value={search}
                onKeyDown={e=>{
                  if(e.key==="ArrowDown" || e.key==="ArrowUp"){
                    e.preventDefault();
                    const items=e.currentTarget.closest('[data-glass-list]')?.querySelectorAll<HTMLElement>('[role=menuitem]');
                    items?.[e.key==="ArrowDown"?0:items.length-1]?.focus();
                  }
                  if(e.key!=="Escape" && e.key!=="Tab")e.stopPropagation();
                }}
                onChange={e=>setSearch(e.target.value)}/>
            </label>
            {!search && <GlassDropdownMenuItem onSelect={()=>choose("")}>
              当前数据覆盖范围<small>当前数据集的有效道路</small>
            </GlassDropdownMenuItem>}
            {[...new Set(matches.map(r=>r.properties.type))].flatMap(type=>[
              <h4 key={'group-'+type}>{type}</h4>,
              ...matches.filter(r=>r.properties.type===type).map(r=>(
                <GlassDropdownMenuItem key={r.properties.code} onSelect={()=>choose(r.properties.code)}>
                  <span>{filter.regions.includes(r.properties.code) && '✓ '}{r.properties.name}</span>
                  <small>{active?.activityMeta?.coverage[r.properties.code] ?? coverageLabel(r.properties.code,regions,active?.segments||[])}</small>
                </GlassDropdownMenuItem>
              ))
            ])}
            {search && !matches.length && <p role="status">未找到范围，请缩短关键词或输入编号。</p>}
            <GlassDropdownMenuItem onSelect={()=>setOpen(false)}>关闭选择器</GlassDropdownMenuItem>
          </GlassDropdownMenuContent>
        </GlassDropdownMenu>
      </div>
      <p className="micro">
        {choices.length} 个分析范围；面与通道按几何筛选，缺损边界仅定位。车流为合成模拟。
      </p>
      <details className="multi-regions">
        <summary>多选范围</summary>
        <div className="multi-range-options">
          {choices.map((r) => (
            <label key={r.properties.code}>
              <input
                type="checkbox"
                checked={filter.regions.includes(r.properties.code)}
                onChange={() => {
                  const values = filter.regions.includes(r.properties.code)
                    ? filter.regions.filter((c) => c !== r.properties.code)
                    : [...filter.regions, r.properties.code];
                  setFilter({ regions: values });
                  focus(values.at(-1) || "__coverage");
                }}
              />
              {r.properties.name}
              <small>{r.properties.code}</small>
            </label>
          ))}
        </div>
      </details>
    </div>
  );
}
