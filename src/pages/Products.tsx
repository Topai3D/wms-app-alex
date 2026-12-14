import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ChevronDown, ChevronRight, Download, ImageOff, Package } from 'lucide-react'
import { supabase, fmtQty } from '../lib/supabase'
import { useCategories, useLocations, useManufacturers } from '../lib/hooks'
import { t } from '../i18n/sr'
import { downloadCsv } from '../lib/csv'
import ProductModal from '../components/ProductModal'
import PageHeader from '../components/PageHeader'
import LocationOptions from '../components/LocationOptions'

type Bal = { quantity: number; location_id: string; storage_locations: { warehouse_id: string } | null }
type Row = { id: string; sku: string; name: string; unit: string; min_stock: number; image_url: string | null
  manufacturer_id: string | null; category_id: string | null
  manufacturers: { name: string } | null; product_categories: { name: string } | null; stock_balances: Bal[] }
type PRow = Row & { overall: number; shown: number; here: boolean }
type Group = { id: string; name: string; rows: PRow[] }

const field = 'w-full field'
const COLS = 'sm:grid-cols-[3.5rem_1fr_5rem_9rem_5rem_1.25rem]'
const sum = (bs: Bal[]) => bs.reduce((s, b) => s + Number(b.quantity), 0)

export default function Products() {
  const [q, setQ] = useState(''); const [mf, setMf] = useState(''); const [cat, setCat] = useState(''); const [place, setPlace] = useState('')
  const [sel, setSel] = useState<string | null>(null); const [closed, setClosed] = useState<Set<string>>(new Set())
  const mfs = useManufacturers(), cats = useCategories(), locs = useLocations()
  const { data, isLoading, error } = useQuery({ queryKey: ['products'], queryFn: async () => {
    const { data, error } = await supabase.from('products')
      .select('id, sku, name, unit, min_stock, image_url, manufacturer_id, category_id, manufacturers(name), product_categories(name), stock_balances(quantity, location_id, storage_locations(warehouse_id))')
      .eq('active', true).order('name')
    if (error) throw error; return data as unknown as Row[] } })

  const groups = useMemo(() => {
    const needle = q.trim().toLowerCase()
    const rows: PRow[] = (data ?? []).map(r => {
      const here = r.stock_balances.filter(b => Number(b.quantity) > 0 &&
        (!place || (place.startsWith('w:') ? b.storage_locations?.warehouse_id === place.slice(2) : b.location_id === place.slice(2))))
      return { ...r, overall: sum(r.stock_balances), shown: place ? sum(here) : sum(r.stock_balances), here: here.length > 0 }
    }).filter(r => (!place || r.here) && (!mf || r.manufacturer_id === mf)
      && (!cat || (cat === 'none' ? !r.category_id : r.category_id === cat))
      && (!needle || `${r.name} ${r.sku} ${r.manufacturers?.name ?? ''}`.toLowerCase().includes(needle)))
    const m = new Map<string, Group>()
    for (const r of rows) {
      const id = r.category_id ?? 'none'
      const g: Group = m.get(id) ?? { id, name: r.product_categories?.name ?? t.opts.noCategory, rows: [] }
      g.rows.push(r); m.set(id, g)
    }
    return [...m.values()].sort((a, b) => (a.id === 'none' ? 1 : b.id === 'none' ? -1 : a.name.localeCompare(b.name, 'sr')))
  }, [data, q, mf, cat, place])

  if (isLoading) return <p>{t.loading}</p>
  if (error) return <p role="alert" className="text-red-600">{(error as Error).message}</p>
  const filtered = !!(q || mf || cat || place)
  // exports exactly what is listed: current filters, and stock for the chosen warehouse/location when one is selected
  const exportCsv = () => downloadCsv(t.products.file,
    [t.products.sku, t.products.name, t.opts.manufacturer, t.opts.category, t.products.unit, t.products.stock, t.products.min, t.products.low],
    groups.flatMap(g => g.rows.map(r => [r.sku, r.name, r.manufacturers?.name ?? '', g.name, r.unit, r.shown, Number(r.min_stock),
      r.overall < Number(r.min_stock) ? t.products.yes : t.products.no])))
  const toggle = (id: string) => setClosed(s => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n })

  return (
    <div className="space-y-4">
      <PageHeader title={t.nav.products} art="products">
        <button type="button" onClick={exportCsv} disabled={!groups.length} className="btn-secondary"><Download size={16} aria-hidden />{t.products.csv}</button></PageHeader>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <input type="search" value={q} onChange={e => setQ(e.target.value)} placeholder={t.products.search} aria-label={t.products.search} className={field} />
        <select aria-label={t.opts.manufacturer} value={mf} onChange={e => setMf(e.target.value)} className={field}>
          <option value="">{t.opts.allManufacturers}</option>{mfs.data?.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}</select>
        <select aria-label={t.opts.category} value={cat} onChange={e => setCat(e.target.value)} className={field}>
          <option value="">{t.opts.allCategories}</option><option value="none">{t.opts.noCategory}</option>{cats.data?.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
        <select aria-label={t.opts.placeFilter} value={place} onChange={e => setPlace(e.target.value)} className={field}>
          <option value="">{t.opts.allPlaces}</option><LocationOptions locs={locs.data ?? []} withWarehouse /></select>
      </div>
      {filtered && <button type="button" onClick={() => { setQ(''); setMf(''); setCat(''); setPlace('') }} className="link text-sm">{t.opts.reset}</button>}

      <div className={`hidden gap-x-4 px-4 text-xs font-medium uppercase tracking-wide text-slate-500 sm:grid ${COLS}`}>
        <span /><span>{t.products.name}</span><span>{t.products.unit}</span><span>{t.products.stock}</span><span>{t.products.min}</span><span /></div>

      {groups.length === 0 && <p className="empty-card">{t.empty}</p>}
      <div className="space-y-3">{groups.map(g => {
        const isClosed = closed.has(g.id)
        return (
          <section key={g.id} className="card overflow-hidden">
            <button type="button" aria-expanded={!isClosed} onClick={() => toggle(g.id)}
              className="flex w-full items-center gap-2 bg-brand-50 px-5 py-3 text-left font-semibold text-slate-900 hover:bg-brand-100">
              <Package size={18} className="text-brand-600 dark:text-brand-300" /><span>{g.name} ({g.rows.length})</span>
              <ChevronDown size={18} className={`ml-auto transition-transform ${isClosed ? '-rotate-90' : ''}`} /></button>
            {!isClosed && <ul>{g.rows.map(r => {
              const low = r.overall < Number(r.min_stock)
              return (
                <li key={r.id}>
                  <button type="button" onClick={() => setSel(r.id)}
                    className={`grid w-full grid-cols-[3.5rem_1fr_auto] items-center gap-x-4 border-t border-slate-100 px-4 py-3 text-left hover:bg-slate-50 ${COLS}`}>
                    {r.image_url
                      ? <img src={r.image_url} alt="" loading="lazy" className="h-14 w-14 rounded-2xl bg-surface object-contain ring-1 ring-slate-100" />
                      : <span className="grid h-14 w-14 place-items-center rounded-2xl bg-slate-100 text-slate-300"><ImageOff size={20} /></span>}
                    <span className="min-w-0">
                      <span className="block truncate font-medium">{r.name}</span>
                      <span className="block truncate text-sm text-slate-500"><span className="font-mono">{r.sku}</span>{r.manufacturers && ` · ${r.manufacturers.name}`}</span></span>
                    <span className="hidden sm:block">{r.unit}</span>
                    <span className="flex flex-col items-end gap-1 sm:flex-row sm:flex-wrap sm:items-center sm:justify-start">
                      <span>{fmtQty(r.shown)}<span className="sm:hidden"> {r.unit}</span></span>
                      {low && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs text-amber-800">{t.products.low}</span>}</span>
                    <span className="hidden sm:block">{fmtQty(Number(r.min_stock))}</span>
                    <ChevronRight size={16} className="hidden text-slate-400 sm:block" />
                  </button>
                </li>)})}</ul>}
          </section>)})}</div>
      {sel && <ProductModal id={sel} onClose={() => setSel(null)} />}
    </div>)
}
