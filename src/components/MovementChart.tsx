import { useEffect, useState } from 'react'
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend } from 'recharts'
import { t } from '../i18n/sr'

import { C_RECEIPT, C_ISSUE, type DayPoint } from './chartColors'
// theme-aware: values live in index.css (:root and :root.dark)
const INK = 'var(--chart-ink)', MUTED = 'var(--chart-muted)', GRID = 'var(--chart-grid)', BASE = 'var(--chart-base)'
const short = (d: string) => `${d.slice(8, 10)}.${d.slice(5, 7)}.`
const full = (d: string) => `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)}.`

// one fixed label step across the whole axis: about 7 labels on desktop, 4 on a phone
function useWide() {
  const q = '(min-width: 640px)'
  const [wide, setWide] = useState(() => window.matchMedia(q).matches)
  useEffect(() => { const m = window.matchMedia(q), on = () => setWide(m.matches); m.addEventListener('change', on); return () => m.removeEventListener('change', on) }, [])
  return wide
}

type TipProps = { active?: boolean; label?: string; payload?: { dataKey: string; value: number }[] }
function Tip({ active, label, payload }: TipProps) {
  if (!active || !payload?.length) return null
  const row = (k: string, name: string, color: string) => (
    <div className="flex items-center gap-2"><span className="inline-block h-0.5 w-3 rounded-full" style={{ background: color }} />
      <span className="text-slate-600">{name}</span><span className="ml-auto pl-6 font-medium text-slate-900 tabular-nums">{payload.find(p => p.dataKey === k)?.value ?? 0}</span></div>)
  // floats over the plot, so it is the one element with a shadow
  return <div className="rounded-2xl bg-surface px-3 py-2 text-sm shadow-lg ring-1 ring-slate-100">{/* taste-skill-ignore */}
    <div className="mb-1 font-medium text-slate-900 tabular-nums">{full(label ?? '')}</div>{row('receipts', t.dash.receipts, C_RECEIPT)}{row('issues', t.dash.issues, C_ISSUE)}</div>
}

export default function MovementChart({ data }: { data: DayPoint[] }) {
  const wide = useWide()
  const step = Math.max(1, Math.ceil(data.length / (wide ? 7 : 4)))
  const tick = { fill: MUTED, fontSize: 13 }
  const dot = (c: string) => ({ r: 4, fill: c, stroke: '#fff', strokeWidth: 2 })
  // fills the box the page gives it
  return <div className="h-full"><ResponsiveContainer width="100%" height="100%">
    <LineChart data={data} margin={{ top: 4, right: 8, bottom: 0, left: -8 }}>
      <CartesianGrid stroke={GRID} vertical={false} />
      <XAxis dataKey="day" tickFormatter={short} tick={tick} axisLine={{ stroke: BASE }} tickLine={false} interval={step - 1} tickMargin={8} />
      <YAxis allowDecimals={false} width={40} tick={tick} axisLine={false} tickLine={false} tickCount={5} />
      <Tooltip content={<Tip />} cursor={{ stroke: 'var(--chart-cursor)', strokeWidth: 1, strokeDasharray: '3 3' }} isAnimationActive={false} />
      <Legend verticalAlign="top" align="left" height={32} iconType="plainline" iconSize={16}
        formatter={(v: string) => <span style={{ color: INK, fontSize: 14, marginRight: 12 }}>{v}</span>} />
      <Line name={t.dash.receipts} dataKey="receipts" stroke={C_RECEIPT} strokeWidth={2} dot={false} activeDot={dot(C_RECEIPT)} isAnimationActive={false} />
      <Line name={t.dash.issues} dataKey="issues" stroke={C_ISSUE} strokeWidth={2} dot={false} activeDot={dot(C_ISSUE)} isAnimationActive={false} />
    </LineChart></ResponsiveContainer></div>
}
