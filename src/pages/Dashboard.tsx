import { lazy, Suspense, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useQuery, keepPreviousData } from '@tanstack/react-query'
import { ArrowUpRight, TriangleAlert, ClipboardList, PackagePlus, PackageMinus } from 'lucide-react'
import { supabase, fmtQty } from '../lib/supabase'
import { useAuth } from '../auth'
import forklift from '../assets/illustrations/forklift.png'
import { fmtDate } from '../lib/hooks'
import { t } from '../i18n/sr'
import { TypeBadge, sign, type MV } from '../components/mvCommon'
import { C_RECEIPT, C_ISSUE, type DayPoint } from '../components/chartColors'

const MovementChart = lazy(() => import('../components/MovementChart'))
type Stats = { active_products: number; stock_by_unit: { unit: string; qty: number }[]; low_stock: number; receipts_today: number; issues_today: number
  pending_requisitions: number; awaiting_issue: number; deliveries_ready: number; deliveries_active: number
  frequent: { sku: string; name: string; unit: string; requisitions: number; qty: number }[]; daily: DayPoint[] }

const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Belgrade'
const startOfToday = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d.toISOString() }

// lead figures on coloured gradient tiles; everything else in white rounded cards
const panel = 'card overflow-hidden'
const focus = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900'
const inset = 'focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-slate-900'
const textLink = `link inline-flex items-center gap-1 rounded-sm text-sm ${focus}`
const button = 'btn-secondary px-4 py-2 text-sm'
const placeholder = (h: string, dark?: boolean) => <span className={`block w-14 rounded ${dark ? 'bg-white/30' : 'bg-slate-100'} ${h}`} />

// lead figure on a gradient tile
function Kpi({ label, value, to, warn, note, icon, cls }: { label: string; value?: number; to: string; warn?: boolean; note?: string; icon: ReactNode; cls: string }) {
  return <Link to={to} className={`group relative flex min-h-40 flex-col justify-between gap-4 overflow-hidden rounded-3xl bg-gradient-to-br p-4 text-white shadow-lg transition hover:-translate-y-0.5 sm:p-5 ${cls} ${focus}`}>
    <span className="flex items-start justify-between gap-3"><span className="opacity-90">{icon}</span>
      <span className="grid size-8 shrink-0 place-items-center rounded-full bg-white/25 group-hover:bg-white/40"><ArrowUpRight size={16} aria-hidden /></span></span>
    <span>{value === undefined ? placeholder('h-11', true) :
      <span className="flex flex-wrap items-end gap-x-3 gap-y-1">
        <span className={`text-4xl leading-none font-semibold sm:text-5xl tracking-tight tabular-nums ${value === 0 ? 'text-white/70' : 'text-white'}`}>{value}</span>
        {warn && <span className="flex items-center gap-1.5 pb-1 text-sm font-medium text-white"><TriangleAlert size={18} aria-label={t.dash.lowWarn} /><span className="hidden sm:inline">{note}</span></span>}
      </span>}
      <span className="mt-2 block text-sm leading-snug opacity-90">{label}</span></span>
  </Link>
}

// secondary figure: link only where there is somewhere to go
function Stat({ label, children, to }: { label: string; children: ReactNode; to?: string }) {
  const inner = <><span className="block text-sm leading-snug text-slate-600">{label}</span><span className="mt-2 block text-2xl font-semibold tabular-nums text-slate-900">{children}</span></>
  const cls = 'block bg-surface px-6 py-5'
  return to ? <Link to={to} className={`${cls} hover:bg-brand-50/60 ${inset}`}>{inner}</Link> : <div className={cls}>{inner}</div>
}

const Head = ({ title, note, children }: { title: string; note?: string; children?: ReactNode }) =>
  <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 border-b border-slate-100 px-6 py-4">
    <div className="min-w-0"><h2 className="text-lg font-semibold text-slate-900">{title}</h2>{note && <p className="text-sm text-slate-600">{note}</p>}</div>{children}</div>

const Empty = ({ children }: { children: ReactNode }) => <p className="m-5 rounded-2xl border-2 border-dashed border-slate-200 px-4 py-3 text-sm text-slate-600">{children}</p>

export default function Dashboard() {
  const [days, setDays] = useState(30)
  const [table, setTable] = useState(false)
  const stats = useQuery({ queryKey: ['dashboard', days], placeholderData: keepPreviousData, refetchInterval: 60000, queryFn: async () => {
    const { data, error } = await supabase.rpc('dashboard_stats', { p_days: days, p_day_start: startOfToday(), p_tz: tz }); if (error) throw error
    return data as Stats } })
  const recent = useQuery({ queryKey: ['dashboard-recent'], refetchInterval: 60000, queryFn: async () => {
    const { data, error } = await supabase.from('movement_history').select('*').order('created_at', { ascending: false }).limit(8); if (error) throw error
    return data as MV[] } })
  const s = stats.data
  const maxReq = Math.max(1, ...(s?.frequent.map(f => f.requisitions) ?? []))
  const total = (k: 'receipts' | 'issues') => s?.daily.reduce((a, d) => a + d[k], 0) ?? 0
  const { profile } = useAuth()
  const today = new Date().toLocaleDateString('sr-Latn-RS', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })

  return <div className="mx-auto max-w-[96rem] space-y-6">
    <header className="card relative flex flex-wrap items-center justify-between gap-x-6 gap-y-4 overflow-hidden p-6 sm:p-8">
      <div aria-hidden className="absolute -top-24 -right-24 size-80 rounded-full bg-brand-50" />
      <div className="relative"><h1 className="text-3xl font-semibold tracking-tight text-slate-900 sm:text-4xl">{t.dash.hello}, {profile?.full_name?.split(' ')[0]}</h1>
        <p className="mt-1 text-sm text-slate-600"><span className="first-letter:uppercase">{today}</span>
          {stats.dataUpdatedAt > 0 && <> · {t.dash.updated} {new Date(stats.dataUpdatedAt).toLocaleTimeString('sr-RS', { hour: '2-digit', minute: '2-digit' })}</>}</p></div>
      <div role="group" aria-label={t.dash.days} className="relative flex items-center gap-3">
        <span aria-hidden className="text-sm text-slate-600">{t.dash.days}</span>
        <div className="flex rounded-2xl bg-surface p-1 shadow-sm ring-1 ring-slate-100">
          {[7, 30, 90].map(n => <button key={n} aria-pressed={days === n} aria-label={`${t.dash.last} ${n} ${t.dash.daysUnit}`} onClick={() => setDays(n)}
            className={`rounded-xl px-3 py-1.5 text-sm font-medium tabular-nums transition ${days === n ? 'bg-brand-600 text-white' : 'text-slate-500 hover:text-slate-900'} ${focus}`}>{n} {t.dash.daysUnit}</button>)}
        </div></div>
      <img src={forklift} alt="" className="relative hidden h-36 w-auto lg:block" />
    </header>

    {stats.isError && <div role="alert" className={`${panel} flex flex-wrap items-center gap-x-4 gap-y-2 px-6 py-4 ring-red-200 text-sm text-slate-900`}>
      <TriangleAlert size={18} aria-hidden className="text-red-700" />{t.dash.error}
      <button className={textLink} onClick={() => stats.refetch()}>{t.dash.retry}</button></div>}

    {(s || stats.isLoading) && <>
      <section aria-labelledby="kpi-main"><h2 id="kpi-main" className="sr-only">{t.dash.kpiMain}</h2>
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          <Kpi label={t.dash.low} value={s?.low_stock} to="/products" warn={!!s && s.low_stock > 0} note={t.dash.openLow} icon={<TriangleAlert size={26} />} cls={s && s.low_stock > 0 ? 'from-orange-600 to-orange-800' : 'from-zinc-500 to-zinc-700'} />
          <Kpi label={t.dash.pendingReq} value={s?.pending_requisitions} to="/requisitions" icon={<ClipboardList size={26} />} cls="from-zinc-600 to-zinc-800" />
          <Kpi label={t.dash.receiptsToday} value={s?.receipts_today} to="/receipts" icon={<PackagePlus size={26} />} cls="from-brand-500 to-brand-700" />
          <Kpi label={t.dash.issuesToday} value={s?.issues_today} to="/issues" icon={<PackageMinus size={26} />} cls="from-sky-500 to-brand-600" />
        </div></section>

      <section aria-labelledby="kpi-more" className={panel}><h2 id="kpi-more" className="sr-only">{t.dash.kpiMore}</h2>
        <div className="grid grid-cols-2 gap-px bg-slate-100 lg:grid-cols-4">
          <Stat label={t.dash.awaitingIssue} to="/requisitions">{s ? s.awaiting_issue : placeholder('h-7')}</Stat>
          <Stat label={t.dash.dnReady} to="/deliveries">{s ? <>{s.deliveries_ready}<span className="ml-2 text-sm font-normal text-slate-600">{s.deliveries_active} {t.dash.inTransitN}</span></> : placeholder('h-7')}</Stat>
          <Stat label={t.dash.products} to="/products">{s ? s.active_products : placeholder('h-7')}</Stat>
          <Stat label={t.dash.stock}>{!s ? placeholder('h-7') : !s.stock_by_unit.length ? <span className="text-slate-500">0</span> :
            <span className="flex flex-wrap gap-x-4 gap-y-0.5 text-xl">{s.stock_by_unit.map(u => <span key={u.unit} className="whitespace-nowrap">{fmtQty(u.qty)}<span className="ml-1 text-sm font-normal text-slate-600">{u.unit}</span></span>)}</span>}</Stat>
        </div></section>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        <section className={`${panel} flex min-w-0 flex-col xl:col-span-2`}>
          <Head title={t.dash.chart} note={t.dash.chartNote}>
            <button className={button} aria-pressed={table} onClick={() => setTable(!table)}>{table ? t.dash.asChart : t.dash.asTable}</button></Head>
          {s && <div className="px-5 pt-4"><p id="period-total" className="text-sm font-medium text-slate-900">{t.dash.periodTotal}</p>
          <dl aria-labelledby="period-total" className="mt-1 flex flex-wrap gap-x-10 gap-y-2">
            {([['receipts', t.dash.receipts, C_RECEIPT], ['issues', t.dash.issues, C_ISSUE]] as const).map(([k, name, c]) =>
              <div key={k}><dt className="flex items-center gap-2 text-sm text-slate-600"><span aria-hidden className="h-0.5 w-4 rounded-full" style={{ background: c }} />{name}</dt>
                <dd className="text-2xl font-semibold tabular-nums text-slate-900">{fmtQty(total(k))}</dd></div>)}
          </dl></div>}
          {/* fixed height on narrow screens; beside the list on wide screens it fills the row the list sets */}
          <div className="relative mx-5 mt-3 mb-4 h-[260px] sm:h-[300px] xl:h-auto xl:min-h-[300px] xl:flex-1"><div className="absolute inset-0">
            {!s ? <p className="text-sm text-slate-600">{t.loading}</p> : table
              ? <div className="h-full overflow-auto"><table className="w-full text-sm">
                  <thead className="sticky top-0 bg-surface"><tr className="border-b border-slate-300 text-slate-600">
                    <th className="py-2 text-left font-medium">{t.dash.day}</th><th className="py-2 text-right font-medium">{t.dash.receipts}</th><th className="py-2 pr-1 text-right font-medium">{t.dash.issues}</th></tr></thead>
                  <tbody>{[...s.daily].reverse().map(d => <tr key={d.day} className="border-b border-slate-100 last:border-0"><td className="py-1.5 tabular-nums">{d.day.split('-').reverse().join('.')}.</td>
                    <td className="py-1.5 text-right tabular-nums">{d.receipts}</td><td className="py-1.5 pr-1 text-right tabular-nums">{d.issues}</td></tr>)}</tbody></table></div>
              : <Suspense fallback={<div className="text-sm text-slate-600">{t.loading}</div>}><MovementChart data={s.daily} /></Suspense>}
          </div></div>
        </section>

        <section className={`${panel} min-w-0 ${s && !s.frequent.length ? 'xl:self-start' : ''}`}>
          <Head title={t.dash.frequent} />
          {!s ? <div className="h-40" /> : !s.frequent.length ? <Empty>{t.dash.noFrequent}</Empty> :
            <ol>{s.frequent.map((f, i) => <li key={f.sku} className="flex gap-4 border-t border-slate-200 px-5 py-3.5 text-sm first:border-0">
              <span className="w-5 shrink-0 pt-px text-right text-base font-semibold text-slate-900 tabular-nums">{i + 1}</span>
              <div className="min-w-0 flex-1">
                <div className="flex items-baseline justify-between gap-3"><span className="truncate font-medium text-slate-900">{f.name}</span>
                  <span className="shrink-0 whitespace-nowrap font-semibold tabular-nums text-slate-900">{f.requisitions} <span className="font-normal text-slate-600">{t.dash.requisitionsN}</span></span></div>
                <div className="flex items-baseline justify-between gap-3 text-slate-600"><span className="truncate">{f.sku}</span>
                  <span className="shrink-0 whitespace-nowrap tabular-nums">{fmtQty(f.qty)} {f.unit} {t.dash.requested}</span></div>
                <div className="mt-2 h-1.5 rounded-full bg-slate-100"><div className="h-full rounded-full bg-brand-500" style={{ width: `${(f.requisitions / maxReq) * 100}%` }} /></div>
              </div></li>)}</ol>}
        </section>
      </div>

      <section className={panel}>
        <Head title={t.dash.recent}><Link to="/movements" className={textLink}>{t.dash.all}<ArrowUpRight size={16} aria-hidden /></Link></Head>
        {recent.isError ? <p role="alert" className="px-5 py-4 text-sm text-slate-900">{t.dash.error}</p>
          : !recent.data ? <div className="h-40" />
          : !recent.data.length ? <Empty>{t.empty}</Empty> : <>
            {/* wide screens: a table; narrower: two-line rows (product and quantity, then type, time and document) */}
            <table className="hidden w-full table-fixed text-sm xl:table">
              <thead><tr className="border-b border-slate-200 text-slate-600">
                <th className="w-40 py-2.5 pl-5 text-left font-medium">{t.mv.type}</th><th className="py-2.5 text-left font-medium">{t.issues.product}</th>
                <th className="w-44 py-2.5 text-left font-medium">{t.mv.document}</th><th className="w-52 py-2.5 text-left font-medium">{t.mv.time}</th>
                <th className="w-36 py-2.5 pr-5 text-right font-medium">{t.mv.qty}</th></tr></thead>
              <tbody>{recent.data.map(m => <tr key={m.id} className="border-b border-slate-100 last:border-0 hover:bg-slate-50">
                <td className="py-3 pl-5"><TypeBadge type={m.type} /></td><td className="truncate py-3 pr-4 font-medium text-slate-900">{m.product_name}</td>
                <td className="truncate py-3 pr-4 text-slate-600 tabular-nums">{m.doc_number ?? '—'}</td><td className="py-3 text-slate-600 tabular-nums">{fmtDate(m.created_at)}</td>
                <td className="py-3 pr-5 text-right font-semibold whitespace-nowrap text-slate-900 tabular-nums">{sign(m)}{fmtQty(m.quantity)} <span className="font-normal text-slate-600">{m.unit}</span></td></tr>)}</tbody></table>
            <ul className="xl:hidden">{recent.data.map(m => <li key={m.id} className="border-b border-slate-100 px-5 py-3 text-sm last:border-0">
              <div className="flex items-baseline justify-between gap-3"><span className="min-w-0 truncate font-medium text-slate-900">{m.product_name}</span>
                <span className="shrink-0 font-semibold whitespace-nowrap text-slate-900 tabular-nums">{sign(m)}{fmtQty(m.quantity)} <span className="font-normal text-slate-600">{m.unit}</span></span></div>
              <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-slate-600 tabular-nums"><TypeBadge type={m.type} />
                <span className="whitespace-nowrap">{fmtDate(m.created_at)}</span>{m.doc_number && <span className="whitespace-nowrap">{m.doc_number}</span>}</div></li>)}</ul>
          </>}
      </section>
    </>}
  </div>
}
