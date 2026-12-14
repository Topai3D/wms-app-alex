import { useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { ArrowRight, ArrowUpRight, Boxes, ClipboardList, Truck, TriangleAlert, LayoutGrid, PackagePlus, ScanLine, Package } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../auth'
import { t } from '../i18n/sr'
import type { DayPoint } from '../components/chartColors'
import forklift from '../assets/illustrations/forklift.png'
import truck from '../assets/illustrations/truck.png'
import pallet from '../assets/illustrations/pallet.png'
import scanner from '../assets/illustrations/scanner.png'
import { font, card, pill } from '../components/uiTestStyle'
import UiTestIssues from './UiTestIssues'

// Preview of the planned visual style (yellow accent, large rounded cards, isometric illustrations). Read-only: uses dashboard_stats.
type Stats = { active_products: number; low_stock: number; pending_requisitions: number; deliveries_active: number; daily: DayPoint[] }
const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Belgrade'
const startOfToday = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d.toISOString() }

const n = (v?: number) => v === undefined ? '—' : v.toLocaleString('sr-RS')

function Tile({ label, value, icon, cls, to }: { label: string; value?: number; icon: ReactNode; cls: string; to: string }) {
  return <Link to={to} className={`group flex min-h-40 flex-col justify-between rounded-3xl p-5 text-white shadow-lg transition hover:-translate-y-0.5 ${cls}`}>
    <span className="opacity-90">{icon}</span>
    <span><span className="block text-3xl font-semibold tabular-nums">{n(value)}</span>
      <span className="mt-1 flex items-end justify-between gap-2 text-sm leading-tight opacity-90">{label}
        <span className="grid size-8 shrink-0 place-items-center rounded-full bg-white/25 group-hover:bg-white/40"><ArrowUpRight size={16} /></span></span></span>
  </Link>
}

// white sparkline on the hero card, no chart library needed
function Spark({ values }: { values: number[] }) {
  if (values.length < 2) return null
  const max = Math.max(1, ...values), w = 300, h = 80
  const pts = values.map((v, i) => [i * w / (values.length - 1), h - 6 - v / max * (h - 16)])
  const d = pts.map(([x, y], i) => i === 0 ? `M${x},${y}` : `S${(x + pts[i - 1][0]) / 2},${y} ${x},${y}`).join(' ')
  const [lx, ly] = pts[pts.length - 1]
  return <svg viewBox={`0 0 ${w} ${h}`} className="h-24 w-full overflow-visible" aria-hidden>
    <path d={d} fill="none" stroke="white" strokeWidth="3" strokeLinecap="round" style={{ filter: 'drop-shadow(0 0 6px rgba(255,255,255,.6))' }} />
    <circle cx={lx} cy={ly} r="5" fill="white" />
  </svg>
}

function Action({ img, title, text, to }: { img: string; title: string; text: string; to: string }) {
  return <Link to={to} className={`${card} group flex flex-col p-5 transition hover:-translate-y-0.5 hover:shadow-[0_12px_36px_rgba(15,23,42,0.1)]`}>
    <img src={img} alt="" className="mx-auto h-32 w-auto object-contain transition group-hover:scale-105" />
    <span className="mt-4 text-lg font-semibold">{title}</span>
    <span className="mt-1 flex-1 text-sm text-slate-500">{text}</span>
    <span className="mt-4 inline-flex items-center gap-1 text-sm font-medium text-amber-600">{t.uiTest.open}<ArrowRight size={16} /></span>
  </Link>
}

export default function UiTest() {
  const [tab, setTab] = useState<'dash' | 'issues'>('dash')
  const tabs = [['dash', t.uiTest.tabDash], ['issues', t.uiTest.tabIssues]] as const
  return (
    <div style={font} className="mx-auto max-w-6xl space-y-6 text-slate-900">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className="inline-block rounded-full bg-amber-100 px-3 py-1 text-xs font-medium text-amber-800">{t.uiTest.badge}</span>
        <div role="tablist" className="flex rounded-2xl bg-white p-1 shadow-sm ring-1 ring-slate-100">{tabs.map(([k, label]) =>
          <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}
            className={`rounded-xl px-4 py-2 text-sm font-medium transition ${tab === k ? 'bg-amber-400 text-slate-900' : 'text-slate-500 hover:text-slate-900'}`}>{label}</button>)}</div>
      </div>
      {tab === 'dash' ? <DashPreview /> : <UiTestIssues />}
    </div>)
}

function DashPreview() {
  const { profile } = useAuth()
  const stats = useQuery({ queryKey: ['dashboard', 30], queryFn: async () => {
    const { data, error } = await supabase.rpc('dashboard_stats', { p_days: 30, p_day_start: startOfToday(), p_tz: tz }); if (error) throw error
    return data as Stats } })
  const s = stats.data
  const daily = s?.daily ?? []
  const last22 = daily.slice(-22)
  const peak = Math.max(1, ...last22.map(d => d.receipts + d.issues))
  const issued = daily.reduce((a, d) => a + d.issues, 0), received = daily.reduce((a, d) => a + d.receipts, 0)

  return (
    <div className="space-y-6">
      {/* hero */}
      <section className={`${card} relative overflow-hidden`}>
        <div className="absolute -top-24 -right-24 size-80 rounded-full bg-amber-100" aria-hidden />
        <div className="relative grid items-center gap-4 p-6 sm:p-8 md:grid-cols-[1fr_auto]">
          <div>
            <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">{t.uiTest.hello}, {profile?.full_name?.split(' ')[0]}</h1>
            <p className="mt-2 max-w-md text-slate-500">{t.uiTest.heroText}</p>
            <Link to="/receipts" className={`${pill} mt-6 bg-amber-400 text-slate-900 shadow-[0_8px_20px_rgba(251,191,36,0.45)] hover:bg-amber-300`}>{t.uiTest.heroCta}<ArrowRight size={18} /></Link>
          </div>
          <img src={forklift} alt="" className="mx-auto h-44 w-auto sm:h-56" />
        </div>
      </section>

      {/* activity grid, styled like the reference's status calendar */}
      <section className={`${card} p-6`}>
        <div className="flex flex-wrap items-baseline justify-between gap-2"><h2 className="text-lg font-semibold">{t.uiTest.activity}</h2><span className="text-sm text-slate-400">{t.uiTest.activityNote}</span></div>
        <div className="mt-4 grid grid-cols-11 gap-2">
          {(last22.length ? last22 : Array.from({ length: 22 }, () => null)).map((d, i) => {
            const v = d ? d.receipts + d.issues : 0
            const cls = !d || v === 0 ? 'border-2 border-slate-200 bg-white' : v / peak < 0.5 ? 'bg-amber-200' : 'bg-amber-400'
            return <div key={i} className="text-center">
              <div title={d ? `${d.day}: ${v}` : undefined} className={`mx-auto aspect-square w-full max-w-10 rounded-lg ${cls}`} />
              <span className="mt-1 block text-xs text-slate-400">{d ? Number(d.day.slice(8, 10)) : ''}</span></div>
          })}
        </div>
        <div className="mt-4 flex flex-wrap gap-4 text-xs text-slate-500">
          <span className="flex items-center gap-1.5"><i className="size-3 rounded border-2 border-slate-200" />{t.uiTest.legendNone}</span>
          <span className="flex items-center gap-1.5"><i className="size-3 rounded bg-amber-200" />{t.uiTest.legendLow}</span>
          <span className="flex items-center gap-1.5"><i className="size-3 rounded bg-amber-400" />{t.uiTest.legendHigh}</span>
        </div>
      </section>

      <div className="grid gap-6 lg:grid-cols-[1.2fr_1fr]">
        {/* red hero chart */}
        <Link to="/movements" className="group relative flex flex-col justify-between overflow-hidden rounded-3xl bg-gradient-to-br from-rose-500 to-red-600 p-6 text-white shadow-[0_12px_30px_rgba(225,29,72,0.35)]">
          <Spark values={daily.map(d => d.issues)} />
          <div className="mt-4 flex items-end justify-between gap-4">
            <div><div className="text-4xl font-semibold tabular-nums">{n(s ? issued : undefined)}</div>
              <div className="text-sm opacity-90">{t.uiTest.issued} · {n(s ? received : undefined)} {t.uiTest.received}</div></div>
            <span className="grid size-10 place-items-center rounded-full bg-white text-red-600 group-hover:scale-110 transition"><ArrowUpRight size={20} /></span>
          </div>
        </Link>
        {/* KPI tiles */}
        <div className="grid grid-cols-2 gap-4">
          <Tile to="/products" label={t.uiTest.products} value={s?.active_products} icon={<Boxes size={26} />} cls="bg-gradient-to-br from-blue-500 to-blue-700" />
          <Tile to="/requisitions" label={t.uiTest.pending} value={s?.pending_requisitions} icon={<ClipboardList size={26} />} cls="bg-gradient-to-br from-violet-500 to-purple-700" />
          <Tile to="/deliveries" label={t.uiTest.active} value={s?.deliveries_active} icon={<Truck size={26} />} cls="bg-gradient-to-br from-fuchsia-500 to-violet-600" />
          <Tile to="/products" label={t.uiTest.low} value={s?.low_stock} icon={<TriangleAlert size={26} />} cls="bg-gradient-to-br from-amber-400 to-orange-500" />
        </div>
      </div>

      {/* illustrated quick actions */}
      <section>
        <h2 className="mb-3 text-lg font-semibold">{t.uiTest.quick}</h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Action img={forklift} title={t.uiTest.qReceipt} text={t.uiTest.qReceiptText} to="/receipts" />
          <Action img={truck} title={t.uiTest.qDelivery} text={t.uiTest.qDeliveryText} to="/deliveries" />
          <Action img={pallet} title={t.uiTest.qProducts} text={t.uiTest.qProductsText} to="/products" />
          <Action img={scanner} title={t.uiTest.qCount} text={t.uiTest.qCountText} to="/counts" />
        </div>
      </section>

      <div className="grid gap-6 md:grid-cols-2">
        {/* buttons and badges */}
        <section className={`${card} p-6`}>
          <h2 className="text-lg font-semibold">{t.uiTest.elements}</h2>
          <div className="mt-4 flex flex-col gap-3">
            <button className={`${pill} bg-amber-400 text-slate-900 shadow-[0_8px_20px_rgba(251,191,36,0.45)] hover:bg-amber-300`}>{t.uiTest.primary}<ArrowRight size={18} /></button>
            <button className={`${pill} border-2 border-slate-200 bg-white hover:border-slate-300`}>{t.uiTest.secondary}<ArrowRight size={18} /></button>
            <button className={`${pill} bg-red-50 text-red-700 hover:bg-red-100`}>{t.uiTest.danger}</button>
          </div>
          <div className="mt-5 flex flex-wrap gap-2 text-xs font-medium">
            <span className="rounded-full bg-slate-100 px-3 py-1 text-slate-600">{t.dn.status.ready}</span>
            <span className="rounded-full bg-amber-100 px-3 py-1 text-amber-800">{t.dn.status.in_transit}</span>
            <span className="rounded-full bg-emerald-100 px-3 py-1 text-emerald-800">{t.dn.status.delivered}</span>
            <span className="rounded-full bg-red-100 px-3 py-1 text-red-700">{t.dn.status.cancelled}</span>
          </div>
        </section>
        {/* phone bottom bar mock */}
        <section className={`${card} p-6`}>
          <h2 className="text-lg font-semibold">{t.uiTest.mobile}</h2>
          <p className="mt-1 text-sm text-slate-500">{t.uiTest.mobileNote}</p>
          <div className="mx-auto mt-5 max-w-xs overflow-hidden rounded-[2rem] border-8 border-slate-900 bg-slate-50">
            <div className="flex h-32 items-center justify-center"><img src={truck} alt="" className="h-24" /></div>
            <nav className="flex justify-around border-t border-slate-100 bg-white py-3 text-slate-400">
              <LayoutGrid size={22} className="text-slate-900" /><PackagePlus size={22} /><ScanLine size={22} /><Truck size={22} /><Package size={22} />
            </nav>
          </div>
        </section>
      </div>
    </div>)
}
