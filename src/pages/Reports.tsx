import { useDeferredValue, useState, type ReactNode } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useQuery, keepPreviousData } from '@tanstack/react-query'
import { Download, Printer } from 'lucide-react'
import { supabase, fmtQty } from '../lib/supabase'
import { fmtDate, useCategories, useLocations, useWarehouses } from '../lib/hooks'
import { downloadCsv, type CsvValue } from '../lib/csv'
import { t } from '../i18n/sr'
import LocationOptions from '../components/LocationOptions'
import PageHeader from '../components/PageHeader'
import { StatusBadge } from '../components/reqCommon'

// All aggregation happens in the report_* RPCs (migration 0011); the page only passes filters and renders rows.
const field = 'mt-1 w-full field'
const btn = 'btn-secondary'
const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Belgrade'
const day = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const daysAgo = (n: number) => { const d = new Date(); d.setDate(d.getDate() - n); return day(d) }
const monthStart = () => { const d = new Date(); d.setDate(1); return day(d) }
const showDay = (s: string) => s.split('-').reverse().join('.') + '.'
const reqStatus = (s: string) => (t.req.status as Record<string, string>)[s] ?? s

// csvOnly: in the export but not on screen (e.g. the unit, which the screen shows next to each quantity)
type Col<R> = { h: string; v: (r: R) => CsvValue; num?: boolean; csvOnly?: boolean; show?: (r: R) => ReactNode }
type TabKey = keyof typeof t.rep.tabs
const TABS: TabKey[] = ['stock', 'low', 'movements', 'requisitions']

async function rpc<R>(fn: string, args: Record<string, unknown>) {
  const { data, error } = await supabase.rpc(fn, args); if (error) throw error
  return data as R[]
}

// Shared frame of every report: filters, toolbar (row count, CSV, print), a print-only header and the table.
function Report<R>({ tab, filters, summary, q, cols, rowKey, note, foot }: {
  tab: TabKey; filters: ReactNode; summary: string[]; q: { data?: R[]; isLoading: boolean; error: unknown; isFetching: boolean }
  cols: Col<R>[]; rowKey: (r: R) => string; note?: string; foot?: (rows: R[]) => ReactNode }) {
  const rows = q.data ?? [], shown = cols.filter(c => !c.csvOnly)
  const csv = () => downloadCsv(t.rep.files[tab], cols.map(c => c.h), rows.map(r => cols.map(c => c.v(r))))
  return <section aria-labelledby={`rep-${tab}`} className="space-y-4">
    <div className="print:hidden">{filters}</div>
    <div className="hidden print:block">
      <h1 id={`rep-${tab}`} className="text-xl font-semibold">{t.rep.title} — {t.rep.tabs[tab]}</h1>
      <p className="text-sm">{t.rep.generated}: {new Date().toLocaleString('sr-RS')}</p>
      <p className="text-sm">{t.rep.filters}: {summary.length ? summary.join(' · ') : t.rep.noFilters}</p>
      {note && <p className="text-sm">{note}</p>}
    </div>
    <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
      <p className="text-sm text-slate-600" role="status">{q.isLoading ? t.loading : `${t.rep.rows}: ${rows.length}`}{q.isFetching && !q.isLoading ? ` · ${t.rep.refreshing}` : ''}</p>
      <div className="flex gap-2">
        <button onClick={csv} disabled={!rows.length} className={btn}><Download size={16} aria-hidden />{t.rep.csv}</button>
        <button onClick={() => window.print()} disabled={!rows.length} className={btn}><Printer size={16} aria-hidden />{t.rep.print}</button></div>
    </div>
    {note && <p className="text-sm text-slate-600 print:hidden">{note}</p>}
    {q.error ? <p role="alert" className="text-red-600">{(q.error as Error).message}</p>
      : q.isLoading ? null
      : !rows.length ? <p className="empty-card">{t.rep.empty}</p>
      : <div className="overflow-x-auto card print:overflow-visible print:rounded-none print:shadow-none print:ring-0">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-left text-slate-600"><tr>{shown.map(c =>
              <th key={c.h} scope="col" className={`px-3 py-2 font-medium ${c.num ? 'text-right' : ''}`}>{c.h}</th>)}</tr></thead>
            <tbody>{rows.map(r => <tr key={rowKey(r)} className="border-t border-slate-100 break-inside-avoid">{shown.map(c =>
              <td key={c.h} className={`px-3 py-2 ${c.num ? 'text-right whitespace-nowrap tabular-nums' : ''}`}>{c.show ? c.show(r) : c.v(r)}</td>)}</tr>)}</tbody>
            {foot?.(rows)}
          </table></div>}
  </section>
}

const Filters = ({ children, dirty, reset }: { children: ReactNode; dirty: boolean; reset: () => void }) =>
  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{children}
    {dirty && <div className="flex items-end"><button type="button" onClick={reset} className="pb-2 link text-sm">{t.opts.reset}</button></div>}</div>

function useReport<R>(tab: TabKey, fn: string, args: Record<string, unknown>) {
  return useQuery({ queryKey: ['report', tab, args], placeholderData: keepPreviousData, queryFn: () => rpc<R>(fn, args) })
}

// ---- 1) current stock -------------------------------------------------------------------------------------------
type StockRow = { product_id: string; sku: string; name: string; category: string | null; unit: string; warehouse_code: string | null; warehouse_name: string | null
  location_code: string | null; quantity: number; product_total: number; min_stock: number }
function StockReport() {
  const E = { place: '', category: '', q: '', withEmpty: false }
  const [f, setF] = useState(E); const set = (p: Partial<typeof E>) => setF(x => ({ ...x, ...p }))
  const locs = useLocations(), cats = useCategories(); const q = useDeferredValue(f.q)
  const res = useReport<StockRow>('stock', 'report_stock', { p_warehouse: f.place.startsWith('w:') ? f.place.slice(2) : null, p_location: f.place.startsWith('l:') ? f.place.slice(2) : null,
    p_category: f.category || null, p_q: q || null, p_only_in_stock: !f.withEmpty || !!f.place })
  const placeName = () => { const id = f.place.slice(2), l = locs.data?.find(x => x.id === id); return f.place.startsWith('l:') ? l?.code : locs.data?.find(x => x.warehouse_id === id)?.warehouses?.name }
  const summary = [f.place && `${t.opts.placeFilter}: ${placeName() ?? ''}`, f.category && `${t.rep.category}: ${cats.data?.find(c => c.id === f.category)?.name ?? ''}`,
    f.q && `${t.rep.search}: ${f.q}`, f.withEmpty && !f.place && t.rep.withEmpty].filter(Boolean) as string[]
  const cols: Col<StockRow>[] = [
    { h: t.products.sku, v: r => r.sku, show: r => <span className="font-mono text-xs whitespace-nowrap">{r.sku}</span> },
    { h: t.products.name, v: r => r.name, show: r => <span className="font-medium">{r.name}</span> },
    { h: t.rep.category, v: r => r.category ?? '' },
    { h: t.rep.warehouse, v: r => r.warehouse_name ?? '' },
    { h: t.rep.location, v: r => r.location_code ?? '', show: r => r.location_code ? <span className="font-mono text-xs whitespace-nowrap">{r.location_code}</span> : <span className="text-slate-500">{t.rep.nowhere}</span> },
    { h: t.rep.qty, v: r => Number(r.quantity), num: true, show: r => <>{fmtQty(r.quantity)} <span className="text-slate-500">{r.unit}</span></> },
    { h: t.products.unit, v: r => r.unit, csvOnly: true },
    { h: t.rep.productTotal, v: r => Number(r.product_total), num: true, show: r => <span className={r.min_stock > 0 && r.product_total < r.min_stock ? 'font-semibold text-red-700' : ''}>{fmtQty(r.product_total)}</span> },
    { h: t.rep.min, v: r => Number(r.min_stock), num: true, show: r => r.min_stock > 0 ? fmtQty(r.min_stock) : '—' }]
  return <Report tab="stock" q={res} cols={cols} summary={summary} rowKey={r => r.product_id + (r.location_code ?? '')} filters={
    <Filters dirty={JSON.stringify(f) !== JSON.stringify(E)} reset={() => setF(E)}>
      <label className="block text-sm font-medium text-slate-600">{t.opts.placeFilter}<select value={f.place} onChange={e => set({ place: e.target.value })} className={field}>
        <option value="">{t.opts.allPlaces}</option><LocationOptions locs={locs.data ?? []} withWarehouse /></select></label>
      <label className="block text-sm font-medium text-slate-600">{t.rep.category}<select value={f.category} onChange={e => set({ category: e.target.value })} className={field}>
        <option value="">{t.opts.allCategories}</option>{cats.data?.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
      <label className="block text-sm font-medium text-slate-600">{t.rep.search}<input type="search" value={f.q} onChange={e => set({ q: e.target.value })} className={field} /></label>
      <label className="flex items-end gap-2 pb-2 text-sm"><input type="checkbox" checked={f.withEmpty} disabled={!!f.place} onChange={e => set({ withEmpty: e.target.checked })} className="h-4 w-4" />{t.rep.withEmpty}</label>
    </Filters>} />
}

// ---- 2) low stock -----------------------------------------------------------------------------------------------
type LowRow = { product_id: string; sku: string; name: string; category: string | null; unit: string; min_stock: number; stock: number; shortage: number; locations: { code: string; qty: number }[] }
function LowReport() {
  const E = { category: '', q: '' }
  const [f, setF] = useState(E); const set = (p: Partial<typeof E>) => setF(x => ({ ...x, ...p }))
  const cats = useCategories(); const q = useDeferredValue(f.q)
  const res = useReport<LowRow>('low', 'report_low_stock', { p_category: f.category || null, p_q: q || null })
  const where = (r: LowRow) => r.locations.map(l => `${l.code} (${fmtQty(l.qty)})`).join(', ')
  const summary = [f.category && `${t.rep.category}: ${cats.data?.find(c => c.id === f.category)?.name ?? ''}`, f.q && `${t.rep.search}: ${f.q}`].filter(Boolean) as string[]
  const cols: Col<LowRow>[] = [
    { h: t.products.sku, v: r => r.sku, show: r => <span className="font-mono text-xs whitespace-nowrap">{r.sku}</span> },
    { h: t.products.name, v: r => r.name, show: r => <span className="font-medium">{r.name}</span> },
    { h: t.rep.category, v: r => r.category ?? '' },
    { h: t.rep.stock, v: r => Number(r.stock), num: true, show: r => <>{fmtQty(r.stock)} <span className="text-slate-500">{r.unit}</span></> },
    { h: t.rep.min, v: r => Number(r.min_stock), num: true, show: r => fmtQty(r.min_stock) },
    { h: t.rep.shortage, v: r => Number(r.shortage), num: true, show: r => <span className="font-semibold text-red-700">{fmtQty(r.shortage)}</span> },
    { h: t.products.unit, v: r => r.unit, csvOnly: true },
    { h: t.rep.where, v: where, show: r => r.locations.length ? <span className="font-mono text-xs whitespace-nowrap">{where(r)}</span> : <span className="text-slate-500">{t.rep.nowhere}</span> }]
  return <Report tab="low" q={res} cols={cols} summary={summary} rowKey={r => r.product_id} note={t.rep.lowNote} filters={
    <Filters dirty={JSON.stringify(f) !== JSON.stringify(E)} reset={() => setF(E)}>
      <label className="block text-sm font-medium text-slate-600">{t.rep.category}<select value={f.category} onChange={e => set({ category: e.target.value })} className={field}>
        <option value="">{t.opts.allCategories}</option>{cats.data?.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
      <label className="block text-sm font-medium text-slate-600">{t.rep.search}<input type="search" value={f.q} onChange={e => set({ q: e.target.value })} className={field} /></label>
    </Filters>} />
}

// ---- 3) movements by period -------------------------------------------------------------------------------------
type MoveRow = { product_id: string; sku: string; name: string; category: string | null; unit: string; receipts: number; issues: number; net: number; receipt_lines: number; issue_lines: number }
function MovementsReport() {
  const E = { from: monthStart(), to: day(new Date()), warehouse: '', category: '', q: '' }
  const [f, setF] = useState(E); const set = (p: Partial<typeof E>) => setF(x => ({ ...x, ...p }))
  const whs = useWarehouses(), cats = useCategories(); const q = useDeferredValue(f.q)
  const valid = !!f.from && !!f.to && f.from <= f.to
  const res = useQuery({ queryKey: ['report', 'movements', f.from, f.to, f.warehouse, f.category, q], enabled: valid, placeholderData: keepPreviousData,
    queryFn: () => rpc<MoveRow>('report_movements', { p_from: f.from, p_to: f.to, p_tz: tz, p_warehouse: f.warehouse || null, p_category: f.category || null, p_q: q || null }) })
  const summary = [`${t.rep.period}: ${showDay(f.from)} – ${showDay(f.to)}`, f.warehouse && `${t.rep.warehouse}: ${whs.data?.find(w => w.id === f.warehouse)?.name ?? ''}`,
    f.category && `${t.rep.category}: ${cats.data?.find(c => c.id === f.category)?.name ?? ''}`, f.q && `${t.rep.search}: ${f.q}`].filter(Boolean) as string[]
  const qty = (n: number, unit: string, strong?: boolean) => <span className={strong ? 'font-semibold' : ''}>{fmtQty(n)} <span className="font-normal text-slate-500">{unit}</span></span>
  const cols: Col<MoveRow>[] = [
    { h: t.products.sku, v: r => r.sku, show: r => <span className="font-mono text-xs whitespace-nowrap">{r.sku}</span> },
    { h: t.products.name, v: r => r.name, show: r => <span className="font-medium">{r.name}</span> },
    { h: t.rep.category, v: r => r.category ?? '' },
    { h: t.rep.receipts, v: r => Number(r.receipts), num: true, show: r => qty(r.receipts, r.unit) },
    { h: t.rep.issues, v: r => Number(r.issues), num: true, show: r => qty(r.issues, r.unit) },
    { h: t.rep.net, v: r => Number(r.net), num: true, show: r => qty(r.net, r.unit, true) },
    { h: t.products.unit, v: r => r.unit, csvOnly: true },
    { h: t.rep.receiptLines, v: r => Number(r.receipt_lines), num: true },
    { h: t.rep.issueLines, v: r => Number(r.issue_lines), num: true }]
  // per-unit totals: adding kilograms to pieces would mean nothing
  const foot = (rows: MoveRow[]) => {
    const by = new Map<string, { r: number; i: number; n: number }>()
    for (const x of rows) { const s = by.get(x.unit) ?? { r: 0, i: 0, n: 0 }; s.r += Number(x.receipts); s.i += Number(x.issues); s.n += Number(x.net); by.set(x.unit, s) }
    return <tfoot className="border-t-2 border-slate-300 bg-slate-50 font-semibold">{[...by.entries()].map(([u, s]) => <tr key={u}>
      <td colSpan={3} className="px-3 py-2">{t.rep.totals} ({u})</td>
      <td className="px-3 py-2 text-right tabular-nums">{fmtQty(s.r)}</td><td className="px-3 py-2 text-right tabular-nums">{fmtQty(s.i)}</td>
      <td className="px-3 py-2 text-right tabular-nums">{fmtQty(s.n)}</td><td colSpan={2} /></tr>)}</tfoot>
  }
  return <Report tab="movements" q={res} cols={cols} summary={summary} rowKey={r => r.product_id} note={t.rep.movementsNote} foot={foot} filters={<>
    <Filters dirty={JSON.stringify(f) !== JSON.stringify(E)} reset={() => setF(E)}>
      <label className="block text-sm font-medium text-slate-600">{t.mv.dateFrom}<input type="date" required value={f.from} max={f.to || undefined} onChange={e => set({ from: e.target.value })} className={field} /></label>
      <label className="block text-sm font-medium text-slate-600">{t.mv.dateTo}<input type="date" required value={f.to} min={f.from || undefined} onChange={e => set({ to: e.target.value })} className={field} /></label>
      <label className="block text-sm font-medium text-slate-600">{t.rep.warehouse}<select value={f.warehouse} onChange={e => set({ warehouse: e.target.value })} className={field}>
        <option value="">{t.rep.allWarehouses}</option>{whs.data?.map(w => <option key={w.id} value={w.id}>{w.name}</option>)}</select></label>
      <label className="block text-sm font-medium text-slate-600">{t.rep.category}<select value={f.category} onChange={e => set({ category: e.target.value })} className={field}>
        <option value="">{t.opts.allCategories}</option>{cats.data?.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
      <label className="block text-sm font-medium text-slate-600">{t.rep.search}<input type="search" value={f.q} onChange={e => set({ q: e.target.value })} className={field} /></label>
    </Filters>
    {!valid && <p role="alert" className="mt-2 text-sm text-red-700">{t.rep.badPeriod}</p>}</>} />
}

// ---- 4) requisitions by status and department -------------------------------------------------------------------
type ReqRow = { department: string | null; status: string; requisitions: number; lines: number; lines_to_issue: number; first_at: string; last_at: string }
const STATUSES = Object.keys(t.req.status)
function RequisitionsReport() {
  const E = { from: daysAgo(29), to: day(new Date()), status: '', dept: '' }
  const [f, setF] = useState(E); const set = (p: Partial<typeof E>) => setF(x => ({ ...x, ...p }))
  const dept = useDeferredValue(f.dept)
  const valid = !!f.from && !!f.to && f.from <= f.to
  const res = useQuery({ queryKey: ['report', 'requisitions', f.from, f.to, f.status, dept], enabled: valid, placeholderData: keepPreviousData,
    queryFn: () => rpc<ReqRow>('report_requisitions', { p_from: f.from, p_to: f.to, p_tz: tz, p_status: f.status || null, p_department: dept || null }) })
  const summary = [`${t.rep.period}: ${showDay(f.from)} – ${showDay(f.to)}`, f.status && `${t.rep.status}: ${reqStatus(f.status)}`, f.dept && `${t.rep.department}: ${f.dept}`].filter(Boolean) as string[]
  const cols: Col<ReqRow>[] = [
    { h: t.rep.department, v: r => r.department ?? t.rep.noDept, show: r => r.department ? <span className="font-medium">{r.department}</span> : <span className="text-slate-500">{t.rep.noDept}</span> },
    { h: t.rep.status, v: r => reqStatus(r.status), show: r => <StatusBadge status={r.status} /> },
    { h: t.rep.count, v: r => Number(r.requisitions), num: true, show: r => <span className="font-semibold">{r.requisitions}</span> },
    { h: t.rep.lines, v: r => Number(r.lines), num: true },
    { h: t.rep.toIssue, v: r => Number(r.lines_to_issue), num: true, show: r => r.lines_to_issue ? <span className="font-semibold">{r.lines_to_issue}</span> : '0' },
    { h: t.rep.first, v: r => fmtDate(r.first_at) },
    { h: t.rep.last, v: r => fmtDate(r.last_at) }]
  const foot = (rows: ReqRow[]) => <tfoot className="border-t-2 border-slate-300 bg-slate-50 font-semibold"><tr>
    <td colSpan={2} className="px-3 py-2">{t.rep.totals}</td>
    {(['requisitions', 'lines', 'lines_to_issue'] as const).map(k => <td key={k} className="px-3 py-2 text-right tabular-nums">{rows.reduce((a, r) => a + Number(r[k]), 0)}</td>)}
    <td colSpan={2} /></tr></tfoot>
  return <Report tab="requisitions" q={res} cols={cols} summary={summary} rowKey={r => `${r.department ?? ''}|${r.status}`} foot={foot} filters={<>
    <Filters dirty={JSON.stringify(f) !== JSON.stringify(E)} reset={() => setF(E)}>
      <label className="block text-sm font-medium text-slate-600">{t.mv.dateFrom}<input type="date" required value={f.from} max={f.to || undefined} onChange={e => set({ from: e.target.value })} className={field} /></label>
      <label className="block text-sm font-medium text-slate-600">{t.mv.dateTo}<input type="date" required value={f.to} min={f.from || undefined} onChange={e => set({ to: e.target.value })} className={field} /></label>
      <label className="block text-sm font-medium text-slate-600">{t.rep.status}<select value={f.status} onChange={e => set({ status: e.target.value })} className={field}>
        <option value="">{t.req.allStatuses}</option>{STATUSES.map(s => <option key={s} value={s}>{reqStatus(s)}</option>)}</select></label>
      <label className="block text-sm font-medium text-slate-600">{t.rep.deptSearch}<input type="search" value={f.dept} onChange={e => set({ dept: e.target.value })} className={field} /></label>
    </Filters>
    {!valid && <p role="alert" className="mt-2 text-sm text-red-700">{t.rep.badPeriod}</p>}</>} />
}

const VIEWS: Record<TabKey, () => ReactNode> = { stock: StockReport, low: LowReport, movements: MovementsReport, requisitions: RequisitionsReport }

export default function Reports() {
  const [params, setParams] = useSearchParams()
  const tab: TabKey = TABS.includes(params.get('tab') as TabKey) ? params.get('tab') as TabKey : 'stock'
  const View = VIEWS[tab]
  return <div className="space-y-4">
    <PageHeader title={t.rep.title} art="reports" />
    <div role="tablist" aria-label={t.rep.title} className="flex w-fit max-w-full flex-wrap gap-1 rounded-2xl bg-surface p-1 shadow-sm ring-1 ring-slate-100 print:hidden">
      {TABS.map(k => <button key={k} role="tab" aria-selected={tab === k} onClick={() => setParams({ tab: k }, { replace: true })}
        className={`rounded-xl px-4 py-2 font-medium transition text-sm ${tab === k ? 'bg-brand-600 text-white' : 'text-slate-500 hover:text-slate-900'}`}>{t.rep.tabs[k]}</button>)}
    </div>
    <div role="tabpanel"><View key={tab} /></div>
  </div>
}
