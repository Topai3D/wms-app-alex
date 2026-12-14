import { useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowRight, Plus } from 'lucide-react'
import { supabase, fmtQty } from '../lib/supabase'
import { dbError, fmtDate, inputCls, useLocations } from '../lib/hooks'
import { t } from '../i18n/sr'
import Modal from '../components/Modal'
import LocationOptions from '../components/LocationOptions'
import MovementModal from '../components/MovementModal'
import PageHeader from '../components/PageHeader'
import type { MV } from '../components/mvCommon'

type Stock = { location_id: string; quantity: number; code: string; warehouse: string }
type Opt = { id: string; sku: string; name: string; unit: string; stock: Stock[] }

function TransferModal({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient(); const locs = useLocations()
  const [product, setProduct] = useState(''); const [from, setFrom] = useState(''); const [to, setTo] = useState('')
  const [qty, setQty] = useState(''); const [reason, setReason] = useState('')
  // only products that are actually stocked somewhere can be moved
  const opts = useQuery({ queryKey: ['transfer-options'], queryFn: async () => {
    const { data, error } = await supabase.from('products')
      .select('id, sku, name, unit, stock_balances(quantity, location_id, storage_locations(code, warehouses(name)))').eq('active', true).order('name')
    if (error) throw error
    return (data as any[]).map(p => ({ id: p.id, sku: p.sku, name: p.name, unit: p.unit,
      stock: p.stock_balances.filter((b: any) => Number(b.quantity) > 0).map((b: any) => ({ location_id: b.location_id, quantity: Number(b.quantity),
        code: b.storage_locations?.code ?? '', warehouse: b.storage_locations?.warehouses?.name ?? '' })) }))
      .filter(p => p.stock.length > 0) as Opt[] } })
  const p = opts.data?.find(o => o.id === product)
  const src = p?.stock.find(s => s.location_id === from)
  const over = !!src && Number(qty) > src.quantity
  const save = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.rpc('transfer_stock', { p_product: product, p_from: from, p_to: to, p_qty: Number(qty), p_reason: reason }); if (error) throw error },
    onSuccess: () => { qc.invalidateQueries(); onClose() } })
  return (
    <Modal title={t.tr.modal} onClose={onClose} wide locked>
      <form onSubmit={(e: FormEvent) => { e.preventDefault(); save.mutate() }} className="space-y-4">
        <label className="block text-sm font-medium text-slate-600">{t.issues.product} *
          <select required className={inputCls} value={product} onChange={e => { setProduct(e.target.value); setFrom(''); setQty('') }}>
            <option value="">{t.issues.choose}</option>{opts.data?.map(o => <option key={o.id} value={o.id}>{o.sku} — {o.name}</option>)}</select>
          {opts.data?.length === 0 && <span className="text-xs text-slate-500">{t.tr.noStock}</span>}</label>
        <div className="grid items-end gap-3 sm:grid-cols-[1fr_auto_1fr]">
          <label className="block text-sm font-medium text-slate-600">{t.tr.from} *
            <select required disabled={!p} className={inputCls} value={from} onChange={e => { setFrom(e.target.value); if (e.target.value === to) setTo('') }}>
              <option value="">{t.issues.choose}</option>
              {p?.stock.map(s => <option key={s.location_id} value={s.location_id}>{s.warehouse} · {s.code} — {fmtQty(s.quantity)} {p.unit}</option>)}</select></label>
          <ArrowRight aria-hidden className="mb-2.5 hidden text-slate-400 sm:block" />
          <label className="block text-sm font-medium text-slate-600">{t.tr.to} *
            <select required className={inputCls} value={to} onChange={e => setTo(e.target.value)}>
              <option value="">{t.issues.choose}</option><LocationOptions locs={(locs.data ?? []).filter(l => l.id !== from)} /></select></label>
        </div>
        <div className="grid gap-3 sm:grid-cols-[12rem_1fr]">
          <label className="block text-sm font-medium text-slate-600">{t.issues.qty} *
            <span className="flex gap-2">
              <input required type="number" step="any" min="0.001" className={`${inputCls} ${over ? 'bg-red-50 ring-2 ring-red-400' : ''}`} value={qty} onChange={e => setQty(e.target.value)} />
              {src && <button type="button" onClick={() => setQty(String(src.quantity))} className="btn-secondary mt-1 px-3 py-2 text-sm">{t.tr.all}</button>}</span>
            {src && <span className={`text-xs ${over ? 'text-red-600' : 'text-slate-500'}`}>{t.issues.available}: {fmtQty(src.quantity)} {p?.unit}</span>}</label>
          <label className="block text-sm font-medium text-slate-600">{t.tr.reason}<input className={inputCls} value={reason} onChange={e => setReason(e.target.value)} placeholder={t.tr.reasonPh} /></label>
        </div>
        {save.error && <p role="alert" className="text-sm text-red-600">{dbError(save.error)}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="btn-secondary">{t.cancel}</button>
          <button disabled={save.isPending || over} className="btn-primary">{save.isPending ? t.saving : t.tr.submit}</button></div>
      </form>
    </Modal>)
}

export default function Transfers() {
  const [open, setOpen] = useState(false); const [sel, setSel] = useState<MV | null>(null)
  const { data, isLoading, error } = useQuery({ queryKey: ['transfers'], queryFn: async () => {
    const { data, error } = await supabase.from('movement_history').select('*').eq('type', 'transfer').order('created_at', { ascending: false }).limit(100)
    if (error) throw error; return data as MV[] } })
  return (
    <div className="space-y-4">
      <PageHeader title={t.nav.transfers} art="transfers">
        <button onClick={() => setOpen(true)} className="btn-primary"><Plus size={16} />{t.tr.add}</button></PageHeader>
      <h2 className="font-medium text-slate-600">{t.tr.recent}</h2>
      {isLoading ? <p>{t.loading}</p> : error ? <p role="alert" className="text-red-600">{(error as Error).message}</p>
        : !data?.length ? <p className="empty-card">{t.tr.empty}</p>
        : <ul className="divide-y divide-slate-100 overflow-hidden card">{data.map(m => (
          <li key={m.id}><button type="button" onClick={() => setSel(m)} className="grid w-full gap-1 px-4 py-3 text-left hover:bg-slate-50 sm:grid-cols-[9rem_1fr_auto] sm:items-center sm:gap-4">
            <span className="text-sm text-slate-500">{fmtDate(m.created_at)}</span>
            <span className="min-w-0"><span className="block truncate font-medium">{m.product_name} <span className="font-mono text-sm font-normal text-slate-500">{m.sku}</span></span>
              <span className="flex flex-wrap items-center gap-1 text-sm text-slate-600">{m.from_code}<ArrowRight size={14} aria-hidden />{m.to_code}
                {m.reason && <span className="text-slate-500">· {m.reason}</span>}{m.user_name && <span className="text-slate-500">· {m.user_name}</span>}
                {m.reversed_by && <span className="rounded-full bg-red-100 px-2 text-xs text-red-800">{t.mv.reversed}</span>}</span></span>
            <span className="font-medium tabular-nums sm:text-right">{fmtQty(Number(m.quantity))} {m.unit}</span>
          </button></li>))}</ul>}
      {open && <TransferModal onClose={() => setOpen(false)} />}
      {sel && <MovementModal m={sel} onClose={() => setSel(null)} />}
    </div>)
}
