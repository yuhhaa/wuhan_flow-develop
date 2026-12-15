import { useState, useMemo } from 'react'
import { Link, useInRouterContext } from 'react-router-dom'
import { ArrowUpRight, ChartNoAxesCombined } from 'lucide-react'
import { audit, localReason } from '../../lowCarbon/attribution'
import { fixed, signed } from '../../lowCarbon/explain'
import { names, type Review, type Patch } from './view'
import type { Scenario } from '../../lowCarbon/contracts'
import css from './attribution.module.css'

const inks = ['#216baf', '#1b9b89', '#df903a']
const labels = { BASE: '传统', POLICY: '政策', COOP: '协同' }
export function Attribution({ r, change }: { r: Review; change: Patch }) {
  const snapshot = r.snapshot
  const routed = useInRouterContext()
  const model = useMemo(() => (snapshot ? audit(snapshot) : null), [snapshot])
  const [item, inspect] = useState(1)
  const [stage, trace] = useState(2)
  const [measure, select] = useState(4)
  const [explain, toggle] = useState(false)
  if (!model || !snapshot || r.blocked.length)
    return (
      <section className={css.audit} role="status">
        活动与归因记录无法完整对照，已暂停绘图。请检查本批道路、能耗与三方案记录。
      </section>
    )
  const { compositions, base, coop, steps, measures } = model
  const active = r.view.active
  const current = compositions.find((c) => c.id === active)!
  const max = Math.max(...compositions.map((c) => c.total), 1)
  const part = current.parts[item]
  function activate(id: Scenario, i: number) {
    change({ active: id, pick: '' })
    inspect(i)
  }
  const levels = [
    { name: '传统', from: 0, to: base.total, delta: null },
    ...steps,
    { name: '协同', from: 0, to: coop.total, delta: null },
  ]
  const top = Math.max(1, ...levels.map((l) => l.to))
  const low = Math.min(0, ...levels.map((l) => l.to))
  const pct = (n: number) => ((n - low) / (top - low)) * 100 + '%'
  const focus = levels[stage]
  const chosen = measures[measure]
  const scale = Math.max(0.01, ...measures.flatMap((x) => (x.delta === null ? [] : [Math.abs(x.delta)])))
  return (
    <section className={css.audit} aria-label="排放构成与减排来源" data-testid="flow-audit">
      <header>
        <h2>排放构成与减排来源</h2>
        <span>模拟批次 · {snapshot.meta?.batch_id}</span>
        {routed && (!r.view.pick || r.selected?.scenario) && (
          <Link to="/workspace" state={{ carbonScenario: active }}>
            地图查看碳流 <ArrowUpRight size={15} />
          </Link>
        )}
      </header>
      <div className={css.columns}>
        <div className={css.view}>
          <h3>
            运输活动构成 <small>kg CO₂e</small>
          </h3>
          <div className={css.keys}>
            {current.parts.map((p, i) => (
              <button key={p.label} type="button" aria-pressed={i === item} onClick={() => inspect(i)}>
                <i style={{ background: inks[i] }} />
                {p.label}
              </button>
            ))}
          </div>
          <div aria-label="运输活动排放构成堆叠图">
            {compositions.map((c) => (
              <div className={css.stack} key={c.id} data-current={active === c.id}>
                <button
                  type="button"
                  onClick={() => activate(c.id, item)}
                  aria-label={'查看' + names[c.id] + '构成'}
                >
                  {labels[c.id]}
                </button>
                <div>
                  {c.parts.map(
                    (p, i) =>
                      p.value > 0 && (
                        <button
                          type="button"
                          key={p.label}
                          title={p.label + ' ' + fixed(p.value)}
                          aria-label={labels[c.id] + p.label + ' ' + fixed(p.value)}
                          onClick={() => activate(c.id, i)}
                          style={{ width: (p.value / max) * 100 + '%', background: inks[i] }}
                        />
                      ),
                  )}
                </div>
                <b>{fixed(c.total)}</b>
              </div>
            ))}
          </div>
          <div className={css.detail} aria-live="polite">
            <strong>
              {labels[active]} · {part.label}　{fixed(part.value)} kg CO₂e
            </strong>
            {part.items.length ? (
              part.items.map((a) => (
                <span key={a.id}>
                  {a.id}　{a.start} → {a.end}　{fixed(a.kgCO2e)} kg
                </span>
              ))
            ) : (
              <span>完整活动清单中无此类记录。</span>
            )}
          </div>
          <p>
            其中绕行 {current.detour === null ? '无法拆分' : fixed(current.detour) + ' kg CO₂e'}
            ，已含在行驶中。等待按能耗记录核算，未提供装卸辅助能耗。
          </p>
        </div>
        <div className={css.view}>
          <h3>
            传统 → 协同排放瀑布 <small>kg CO₂e</small>
          </h3>
          <div className={css.water} aria-label="基准与协同排放瀑布图">
            {levels.map((l, i) => (
              <button
                key={l.name}
                type="button"
                aria-pressed={stage === i}
                onClick={() => trace(i)}
                aria-label={'瀑布图 ' + l.name}
              >
                <b>{l.delta === null ? fixed(l.to) : signed(l.delta)}</b>
                <span>
                  <i
                    style={{
                      bottom: pct(Math.min(l.from, l.to)),
                      height: (Math.abs(l.to - l.from) / (top - low)) * 100 + '%',
                      background:
                        l.delta === null
                          ? '#216baf'
                          : l.delta < 0
                            ? '#148777'
                            : l.delta > 0
                              ? '#cf742c'
                              : '#8097a8',
                    }}
                  />
                  {i < 4 && <em style={{ bottom: pct(l.to) }} />}
                </span>
                {l.name}
              </button>
            ))}
          </div>
          <div className={css.detail} aria-live="polite">
            <strong>
              {focus.name} ·{' '}
              {focus.delta === null ? '车队合计 ' + fixed(focus.to) : '变化 ' + signed(focus.delta)} kg CO₂e
            </strong>
            {focus.delta !== null && (
              <span>
                累计排放从 {fixed(focus.from)} 变为 {fixed(focus.to)} kg CO₂e
              </span>
            )}
            <span>全程净变化 {signed(coop.total - base.total)} kg CO₂e</span>
          </div>
          <p>各段按活动类别对照，横线表示没有变化。点选柱形查看累计值。</p>
        </div>
      </div>
      <div className={css.methods} data-testid="measure-chart">
        <div>
          <h3>
            减排措施贡献对比 <small>目标 − 传统 · kg CO₂e</small>
          </h3>
          {measures.map((m, i) => (
            <button
              type="button"
              className={css.measure}
              key={m.label}
              aria-pressed={measure === i}
              onClick={() => select(i)}
            >
              <span>{m.label}</span>
              {m.delta === null ? (
                <small>当前数据不足以单独识别该措施的减排贡献</small>
              ) : (
                <>
                  <span className={css.track}>
                    <i
                      style={{
                        width: (Math.abs(m.delta) / scale) * 50 + '%',
                        left: m.delta >= 0 ? '50%' : 'auto',
                        right: m.delta < 0 ? '50%' : 'auto',
                        background: m.delta > 0 ? '#d58439' : '#128472',
                      }}
                    />
                  </span>
                  <b>{signed(m.delta)}</b>
                </>
              )}
            </button>
          ))}
        </div>
        <div className={css.reason}>
          <strong>
            {chosen.label} · {chosen.delta === null ? '缺少独立对照' : '政策与传统对照'}
          </strong>
          <p>{chosen.note}</p>
          <p>措施间存在联动，各项不能相加为协同净减排。正值表示增排。</p>
          <button type="button" aria-expanded={explain} onClick={() => toggle(!explain)}>
            <ChartNoAxesCombined size={16} />
            {explain ? '收起本地解读' : '解读当前方案'}
          </button>
          {explain && (
            <p role="status">
              {names[active]} · {localReason(snapshot, active)}
            </p>
          )}
        </div>
      </div>
    </section>
  )
}
