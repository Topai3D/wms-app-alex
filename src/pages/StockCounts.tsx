import { useMemo, useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, Plus } from 'lucide-react'
import { supabase, fmtQty } from '../lib/supabase'
import { dbError, fmtDate, inputCls, useLocations, useWarehouses } from '../lib/hooks'
import { useAuth } from '../auth'
import { t } from '../i18n/sr'
import PageHeader from '../components/PageHeader'
import Modal from '../components/Modal'

type Count = { id: string; number: string; status: string; created_at: string; applied_at: string | null; warehouse_id: string
  warehouses: { code: string; name: string } | null; profiles: { full_name: string } | null }
type Item = { id: string; product_id: string; location_id: string; expected: number; counted: number | null
  products: { sku: string; name: string; unit: string }; storage_locations: { code: string } }

const COLOR: Record<string, string> = { open: 'bg-amber-100 text-amber-800', applied: 'bg-green-100 text-green-800', cancelled: 'bg-slate-100 text-slate-600' }
const Badge = ({ status }: { status: string }) => (
  <span className={`rounded-full px-2.5 py-0.5 text-sm font-medium ${COLOR[status] ?? 'bg-slate-100 text-slate-700'}`}>{(t.cnt.status as Record<string, string>)[status] ?? status}</span>)
const diffCls = (d: number) => d > 0 ? 'text-green-700' : d < 0 ? 'text-red-700' : 'text-slate-500'
const signed = (d: number) => (d > 0 ? '+' : '') + fmtQty(d)

function StartModal({ onClose, onStarted }: { onClose: () => void; onStarted: (id: string) => void }) {
  const qc = useQueryClient(); const wh = useWarehouses(); const [w, setW] = useState('')
  const start = useMutation({
    mutationFn: async () => { const { data, error } = await supabase.rpc('start_stock_count', { p_warehouse: w }); if (error) throw error; return data as string },
    onSuccess: id => { qc.invalidateQueries({ queryKey: ['counts'] }); onStarted(id) } })
  return (
    <Modal title={t.cnt.add} onClose={onClose}>
      <form onSubmit={(e: FormEvent) => { e.preventDefault(); start.mutate() }} className="space-y-4">
        <p className="text-sm text-slate-600">{t.cnt.startHelp}</p>
        <label className="block text-sm font-medium text-slate-600">{t.cnt.warehouse} *<select required className={inputCls} value={w} onChange={e => setW(e.target.value)}>
          <option value="">{t.cnt.choose}</option>{wh.data?.map(x => <option key={x.id} value={x.id}>{x.code} — {x.name}</option>)}</select></label>
        {start.error && <p role="alert" className="text-sm text-red-600">{dbError(start.error)}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="btn-secondary">{t.cancel}</button>
          <button disabled={start.isPending} className="btn-primary">{start.isPending ? t.saving : t.cnt.start}</button></div>
      </form>
    </Modal>)
}

// One line. Saves when the field is left (or Enter); the parent remounts it with the saved value.
function Row({ item, open, onSaved }: { item: Item; open: boolean; onSaved: (id: string, v: number | null) => void }) {
  const [val, setVal] = useState(item.counted == null ? '' : String(item.counted))
  const save = useMutation({
    mutationFn: async (v: number | null) => { const { error } = await supabase.rpc('set_count_item', { p_item: item.id, p_counted: v }); if (error) throw error; return v },
    onSuccess: v => onSaved(item.id, v) })
  const commit = () => {
    const v = val.trim() === '' ? null : Number(val)
    if (v !== null && (!Number.isFinite(v) || v < 0)) return
    if (v !== (item.counted == null ? null : Number(item.counted))) save.mutate(v)
  }
  const shown = val.trim() === '' ? null : Number(val)
  const d = shown == null || !Number.isFinite(shown) ? null : shown - Number(item.expected)
  return (
    <li className="grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-2 px-3 py-3 sm:grid-cols-[1fr_7rem_9rem_6rem]">
      <div className="min-w-0"><div className="truncate font-medium">{item.products.name}</div>
        <div className="text-sm text-slate-600"><span className="font-mono">{item.products.sku}</span> · {item.storage_locations.code}</div></div>
      <div className="text-right text-sm sm:text-base"><span className="text-slate-500 sm:hidden">{t.cnt.expected}: </span><span className="tabular-nums">{fmtQty(Number(item.expected))}</span> <span className="text-slate-500">{item.products.unit}</span></div>
      {open ? (
        <label className="col-span-2 flex items-center gap-2 sm:col-span-1"><span className="text-sm text-slate-500 sm:sr-only">{t.cnt.counted}</span>
          <input type="number" inputMode="decimal" step="any" min="0" value={val} onChange={e => setVal(e.target.value)} onBlur={commit}
            onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }} aria-label={`${t.cnt.counted}: ${item.products.name}, ${item.storage_locations.code}`}
            className={`field-sm w-full px-3 py-2 text-right tabular-nums ${save.error ? 'bg-red-50 ring-2 ring-red-400' : ''}`} /></label>
      ) : <div className="text-right tabular-nums">{item.counted == null ? '—' : fmtQty(Number(item.counted))}</div>}
      <div className={`text-right tabular-nums ${d == null ? 'text-slate-400' : diffCls(d)} ${open ? 'col-span-2 sm:col-span-1' : ''}`}>
        <span className="text-sm text-slate-500 sm:hidden">{t.cnt.diff}: </span>{d == null ? '—' : signed(d)}{save.isPending && <span className="ml-1 text-xs text-slate-500">…</span>}</div>
      {save.error && <p role="alert" className="col-span-full text-sm text-red-600">{dbError(save.error)}</p>}
    </li>)
}

function AddLine({ count, onAdded }: { count: Count; onAdded: () => void }) {
  const locs = useLocations(); const [p, setP] = useState(''); const [l, setL] = useState(''); const [q, setQ] = useState('')
  const products = useQuery({ queryKey: ['count-products'], queryFn: async () => {
    const { data, error } = await supabase.from('products').select('id, sku, name, unit').eq('active', true).order('name'); if (error) throw error
    return data as { id: string; sku: string; name: string; unit: string }[] } })
  const add = useMutation({
    mutationFn: async () => { const { error } = await supabase.rpc('add_count_item', { p_count: count.id, p_product: p, p_location: l, p_counted: Number(q) }); if (error) throw error },
    onSuccess: () => { setP(''); setL(''); setQ(''); onAdded() } })
  return (
    <form onSubmit={(e: FormEvent) => { e.preventDefault(); add.mutate() }} className="space-y-3 card p-4">
      <div><h2 className="font-medium">{t.cnt.addTitle}</h2><p className="text-sm text-slate-600">{t.cnt.addHelp}</p></div>
      <div className="grid gap-3 sm:grid-cols-[1fr_12rem_8rem_auto] sm:items-end">
        <label className="block text-sm font-medium text-slate-600">{t.cnt.product} *<select required className={inputCls} value={p} onChange={e => setP(e.target.value)}>
          <option value="">{t.cnt.pick}</option>{products.data?.map(x => <option key={x.id} value={x.id}>{x.sku} — {x.name}</option>)}</select></label>
        <label className="block text-sm font-medium text-slate-600">{t.cnt.location} *<select required className={inputCls} value={l} onChange={e => setL(e.target.value)}>
          <option value="">{t.cnt.pick}</option>{locs.data?.filter(x => x.warehouse_id === count.warehouse_id).map(x => <option key={x.id} value={x.id}>{x.code}</option>)}</select></label>
        <label className="block text-sm font-medium text-slate-600">{t.cnt.counted} *<input required type="number" inputMode="decimal" step="any" min="0" className={inputCls} value={q} onChange={e => setQ(e.target.value)} /></label>
        <button disabled={add.isPending} className="flex items-center justify-center gap-1 btn-secondary"><Plus size={16} />{t.cnt.addLine}</button>
      </div>
      {add.error && <p role="alert" className="text-sm text-red-600">{dbError(add.error)}</p>}
    </form>)
}

function CountDetail({ count, onBack }: { count: Count; onBack: () => void }) {
  const qc = useQueryClient(); const { profile } = useAuth(); const admin = profile?.role === 'administrator'
  const [q, setQ] = useState(''); const [onlyOpen, setOnlyOpen] = useState(false)
  const key = ['count-items', count.id]
  const items = useQuery({ queryKey: key, queryFn: async () => {
    const { data, error } = await supabase.from('stock_count_items').select('id, product_id, location_id, expected, counted, products(sku, name, unit), storage_locations(code)').eq('count_id', count.id)
    if (error) throw error
    return (data as unknown as Item[]).sort((a, b) => a.storage_locations.code.localeCompare(b.storage_locations.code) || a.products.name.localeCompare(b.products.name)) } })
  const onSaved = (id: string, v: number | null) => qc.setQueryData<Item[]>(key, old => old?.map(i => (i.id === id ? { ...i, counted: v } : i)))
  const close = useMutation({
    mutationFn: async (fn: 'apply_stock_count' | 'cancel_stock_count') => { const { error } = await supabase.rpc(fn, { p_id: count.id }); if (error) throw error },
    onSuccess: () => qc.invalidateQueries() })

  const all = items.data ?? []
  const counted = all.filter(i => i.counted != null)
  const diffs = counted.filter(i => Number(i.counted) !== Number(i.expected)).length
  const rows = useMemo(() => {
    const s = q.trim().toLowerCase()
    return all.filter(i => (!onlyOpen || i.counted == null) && (!s || `${i.products.name} ${i.products.sku} ${i.storage_locations.code}`.toLowerCase().includes(s)))
  }, [all, q, onlyOpen])
  const open = count.status === 'open'

  return (
    <div className="space-y-4">
      <button type="button" onClick={onBack} className="flex items-center gap-1 text-sm font-medium text-brand-600 dark:text-brand-300 hover:text-brand-700 dark:hover:text-brand-200"><ArrowLeft size={14} />{t.cnt.back}</button>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1"><h1 className="font-mono text-3xl font-semibold tracking-tight">{count.number}</h1><Badge status={count.status} /></div>
      <p className="text-sm text-slate-600">{[count.warehouses && `${count.warehouses.code} — ${count.warehouses.name}`, fmtDate(count.created_at), count.profiles && `${t.cnt.by}: ${count.profiles.full_name}`,
        count.applied_at && `${t.cnt.applied}: ${fmtDate(count.applied_at)}`].filter(Boolean).join(' · ')}</p>
      <dl className="flex flex-wrap gap-x-8 gap-y-2">
        <div><dt className="text-sm text-slate-600">{t.cnt.progress}</dt><dd className="text-lg font-medium tabular-nums">{counted.length} / {all.length}</dd></div>
        <div><dt className="text-sm text-slate-600">{t.cnt.diffs}</dt><dd className="text-lg font-medium tabular-nums">{diffs}</dd></div></dl>
      {open ? <p className="rounded-2xl bg-amber-50 p-4 text-sm text-amber-900">{t.cnt.applyNote}</p>
        : <p className="text-sm text-slate-600">{t.cnt.closedNote}</p>}

      <div className="flex flex-wrap items-center gap-3">
        <input aria-label={t.cnt.search} placeholder={t.cnt.search} value={q} onChange={e => setQ(e.target.value)} className="w-full max-w-sm field" />
        {open && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={onlyOpen} onChange={e => setOnlyOpen(e.target.checked)} />{t.cnt.onlyOpen}</label>}</div>

      {items.isLoading ? <p>{t.loading}</p> : items.error ? <p role="alert" className="text-red-600">{dbError(items.error)}</p> : (
        <div className="card">
          <div className="hidden grid-cols-[1fr_7rem_9rem_6rem] gap-x-4 border-b border-slate-200 px-3 py-2 text-sm font-medium text-slate-600 sm:grid">
            <span>{t.cnt.product} · {t.cnt.location}</span><span className="text-right">{t.cnt.expected}</span><span className="text-right">{t.cnt.counted}</span><span className="text-right">{t.cnt.diff}</span></div>
          {rows.length === 0 ? <p className="p-6 text-center text-slate-500">{t.cnt.noLines}</p>
            : <ul className="divide-y divide-slate-100">{rows.map(i => <Row key={`${i.id}:${i.counted}`} item={i} open={open} onSaved={onSaved} />)}</ul>}
        </div>)}

      {open && <AddLine count={count} onAdded={() => qc.invalidateQueries({ queryKey: key })} />}

      {open && (
        <div className="flex flex-wrap items-center gap-3">
          {admin ? <button disabled={close.isPending || counted.length === 0} onClick={() => { if (window.confirm(t.cnt.confirmApply)) close.mutate('apply_stock_count') }}
            className="btn-primary">{close.isPending ? t.saving : t.cnt.apply}</button>
            : <p className="text-sm text-slate-600">{t.cnt.adminApplies}</p>}
          <button disabled={close.isPending} onClick={() => { if (window.confirm(t.cnt.confirmCancel)) close.mutate('cancel_stock_count') }}
            className="ml-auto text-sm text-red-700 underline">{t.cnt.cancel}</button>
        </div>)}
      {close.error && <p role="alert" className="text-sm text-red-600">{dbError(close.error)}</p>}
    </div>)
}

export default function StockCounts() {
  const [starting, setStarting] = useState(false); const [selId, setSelId] = useState<string | null>(null)
  const { data, isLoading, error } = useQuery({ queryKey: ['counts'], queryFn: async () => {
    const { data, error } = await supabase.from('stock_counts').select('id, number, status, created_at, applied_at, warehouse_id, warehouses(code, name), profiles(full_name)')
      .order('created_at', { ascending: false }).limit(100)
    if (error) throw error; return data as unknown as Count[] } })
  const sel = data?.find(c => c.id === selId)
  if (sel) return <CountDetail count={sel} onBack={() => setSelId(null)} />
  return (
    <div className="space-y-4">
      <PageHeader title={t.nav.counts} art="counts">
        <button onClick={() => setStarting(true)} className="btn-primary"><Plus size={16} />{t.cnt.add}</button></PageHeader>
      {isLoading ? <p>{t.loading}</p> : error ? <p role="alert" className="text-red-600">{dbError(error)}</p>
        : !data?.length ? <p className="empty-card">{t.cnt.empty}</p> : (
        <ul className="space-y-3">{data.map(c => (
          <li key={c.id}>
            <button type="button" onClick={() => setSelId(c.id)} className="w-full card px-5 py-4 text-left transition hover:-translate-y-0.5 hover:ring-brand-300">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1"><strong className="font-mono">{c.number}</strong><span>{fmtDate(c.created_at)}</span><Badge status={c.status} /></div>
              <div className="mt-1 text-sm text-slate-600">{[c.warehouses && `${c.warehouses.code} — ${c.warehouses.name}`, c.profiles?.full_name].filter(Boolean).join(' · ')}</div>
            </button>
          </li>))}</ul>)}
      {starting && <StartModal onClose={() => setStarting(false)} onStarted={id => { setStarting(false); setSelId(id) }} />}
    </div>)
}
