export function time(s: number) {
  return Number.isFinite(s) ? new Date(s * 1000).toISOString().slice(11, 19) : '未知'
}
export function StopCard({ stop }: { stop: string }) {
  return (
    <span>
      {stop} · {({ A: '回场', B: '卸货', C: '取货', D: '送达' } as Record<string, string>)[stop] ?? '途经'}
    </span>
  )
}
