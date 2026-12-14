import { useRef, useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Plus, Trash2 } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { dbError, inputCls, fmtDate } from '../lib/hooks'
import { t } from '../i18n/sr'
import Modal from './Modal'

type Prod = { id: string; sku: string; name: string; unit: string }
type Line = { product_id: string; qty: string }
type Src = 'none' | 'req' | 'out'
const empty = (): Line => ({ product_id: '', qty: '' })

export default function NewDelivery({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient()
  const [recipient, setRecipient] = useState(''); const [driver, setDriver] = useState(''); const [vehicle, setVehicle] = useState(''); const [notes, setNotes] = useState('')
  const [src, setSrc] = useState<Src>('none'); const [srcId, setSrcId] = useState(''); const [lines, setLines] = useState<Line[]>([empty()]); const [msg, setMsg] = useState('')
  const ready = useRef(false) // which submit button was pressed; a ref avoids a render-timing race

  const prods = useQuery({ queryKey: ['dn-products'], queryFn: async () => {
    const { data, error } = await supabase.from('products').select('id, sku, name, unit').eq('active', true).order('name'); if (error) throw error; return data as Prod[] } })
  const drivers = useQuery({ queryKey: ['drivers'], queryFn: async () => {
    const { data, error } = await supabase.from('profiles').select('id, full_name').eq('role', 'vozac').eq('active', true).order('full_name'); if (error) throw error
    return data as { id: string; full_name: string }[] } })
  const reqs = useQuery({ queryKey: ['dn-reqs'], queryFn: async () => {
    const { data, error } = await supabase.from('requisitions').select('id, number, department, created_at, requisition_items(product_id, issued)').in('status', ['partially_issued', 'issued']).order('created_at', { ascending: false }).limit(50)
    if (error) throw error; return data as unknown as { id: string; number: string; department: string | null; created_at: string; requisition_items: { product_id: string; issued: number }[] }[] } })
  const outs = useQuery({ queryKey: ['dn-outs'], queryFn: async () => {
    const { data, error } = await supabase.from('outgoing_transactions').select('id, number, recipient, reason, created_at, outgoing_transaction_items(product_id, quantity)').eq('status', 'confirmed').order('created_at', { ascending: false }).limit(50)
    if (error) throw error; return data as unknown as { id: string; number: string; recipient: string | null; reason: string | null; created_at: string; outgoing_transaction_items: { product_id: string; quantity: number }[] }[] } })

  // documents that already have a (non-cancelled) delivery note, so the same issue is not shipped twice by mistake
  const used = useQuery({ queryKey: ['dn-used'], queryFn: async () => {
    const { data, error } = await supabase.from('delivery_notes').select('number, requisition_id, outgoing_id').neq('status', 'cancelled'); if (error) throw error
    return data as { number: string; requisition_id: string | null; outgoing_id: string | null }[] } })
  const usedBy = (kind: 'req' | 'out', id: string) => used.data?.find(d => (kind === 'req' ? d.requisition_id : d.outgoing_id) === id)?.number
  const [tab, setTab] = useState<'out' | 'req'>('out')

  function pick(kind: Src, id: string) {
    setSrc(kind); setSrcId(id); setMsg('')
    if (!id) return
    const sums = new Map<string, number>()
    if (kind === 'req') { const r = reqs.data?.find(x => x.id === id); r?.requisition_items.forEach(i => Number(i.issued) > 0 && sums.set(i.product_id, (sums.get(i.product_id) ?? 0) + Number(i.issued))); if (r?.department && !recipient) setRecipient(r.department) }
    if (kind === 'out') { const o = outs.data?.find(x => x.id === id); o?.outgoing_transaction_items.forEach(i => sums.set(i.product_id, (sums.get(i.product_id) ?? 0) + Number(i.quantity))); if (o?.recipient && !recipient) setRecipient(o.recipient) }
    if (sums.size === 0) { setMsg(t.dn.noItemsFromSource); return }
    setLines([...sums.entries()].map(([product_id, q]) => ({ product_id, qty: String(q) })))
  }

  const set = (i: number, p: Partial<Line>) => setLines(ls => ls.map((l, j) => (j === i ? { ...l, ...p } : l)))
  const save = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.rpc('create_delivery_note', { p_recipient: recipient, p_driver: driver || null, p_vehicle: vehicle,
        p_requisition: src === 'req' && srcId ? srcId : null, p_outgoing: src === 'out' && srcId ? srcId : null, p_notes: notes, p_ready: ready.current,
        p_items: lines.map(l => ({ product_id: l.product_id, qty: Number(l.qty) })) })
      if (error) throw error },
    onSuccess: () => { qc.invalidateQueries(); onClose() } })

  return (
    <Modal title={t.dn.modal} onClose={onClose} wide locked>
      <form onSubmit={(e: FormEvent) => { e.preventDefault(); save.mutate() }} className="space-y-4">
        <p className="rounded-2xl bg-brand-50 px-4 py-3 text-sm text-brand-900">{t.dn.noteStock}</p>
        <div className="rounded-2xl border-2 border-slate-100 p-3">
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <span className="font-medium">{t.dn.source}</span>
            {(['out', 'req'] as const).map(k => <button key={k} type="button" onClick={() => setTab(k)}
              className={`rounded-xl px-3 py-1.5 text-sm font-medium ${tab === k ? 'bg-brand-600 text-white' : 'bg-surface ring-2 ring-inset ring-slate-200 hover:bg-slate-50'}`}>{k === 'out' ? t.dn.sourceOut : t.dn.sourceReq}</button>)}
            {srcId && <button type="button" className="ml-auto text-sm underline" onClick={() => { setSrc('none'); setSrcId(''); setMsg('') }}>{t.dn.sourceClear}</button>}
          </div>
          <p className="mb-2 text-sm text-slate-600">{t.dn.sourceHelp}</p>
          <ul className="max-h-56 space-y-1 overflow-y-auto">
            {(tab === 'out' ? outs.data : reqs.data)?.length === 0 && <li className="text-slate-500">{t.dn.sourceEmpty}</li>}
            {tab === 'out' && outs.data?.map(o => { const on = src === 'out' && srcId === o.id; const u = usedBy('out', o.id); return (
              <li key={o.id}><button type="button" onClick={() => on ? (setSrc('none'), setSrcId('')) : pick('out', o.id)} aria-pressed={on}
                className={`flex w-full flex-wrap items-center gap-x-3 rounded-2xl border-2 px-4 py-2.5 text-left text-sm ${on ? 'border-brand-500 bg-brand-50' : 'border-slate-200 hover:bg-slate-50'}`}>
                <span className="font-mono font-medium">{o.number}</span><span className="text-slate-600">{fmtDate(o.created_at)}</span>
                <span className="min-w-0 flex-1 truncate">{o.recipient ?? ''}{o.reason ? ` — ${o.reason}` : ''}</span>
                <span className="text-slate-600">{o.outgoing_transaction_items.length} {t.req.itemsShort}</span>
                {u && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-amber-800">{t.dn.alreadyHas} {u}</span>}</button></li>) })}
            {tab === 'req' && reqs.data?.map(r => { const on = src === 'req' && srcId === r.id; const u = usedBy('req', r.id); return (
              <li key={r.id}><button type="button" onClick={() => on ? (setSrc('none'), setSrcId('')) : pick('req', r.id)} aria-pressed={on}
                className={`flex w-full flex-wrap items-center gap-x-3 rounded-2xl border-2 px-4 py-2.5 text-left text-sm ${on ? 'border-brand-500 bg-brand-50' : 'border-slate-200 hover:bg-slate-50'}`}>
                <span className="font-mono font-medium">{r.number}</span><span className="text-slate-600">{fmtDate(r.created_at)}</span>
                <span className="min-w-0 flex-1 truncate">{r.department ?? ''}</span>
                <span className="text-slate-600">{r.requisition_items.filter(i => Number(i.issued) > 0).length} {t.req.itemsShort}</span>
                {u && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-amber-800">{t.dn.alreadyHas} {u}</span>}</button></li>) })}
          </ul>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block text-sm font-medium text-slate-600">{t.dn.recipient} *<input required className={inputCls} value={recipient} onChange={e => setRecipient(e.target.value)} /></label>
          <label className="block text-sm font-medium text-slate-600">{t.dn.driver}<select className={inputCls} value={driver} onChange={e => setDriver(e.target.value)}>
            <option value="">{t.dn.noDriver}</option>{drivers.data?.map(d => <option key={d.id} value={d.id}>{d.full_name}</option>)}</select></label>
          <label className="block text-sm font-medium text-slate-600">{t.dn.vehicle}<input className={inputCls} value={vehicle} onChange={e => setVehicle(e.target.value)} /></label>
        </div>
        {msg && <p role="status" className="text-sm text-amber-700">{msg}</p>}
        {lines.map((l, i) => (
          <div key={i} className="grid gap-3 rounded-2xl border-2 border-slate-100 p-3 sm:grid-cols-[1fr_9rem_auto]">
            <label className="block text-sm font-medium text-slate-600">{t.issues.product} *<select required className={inputCls} value={l.product_id} onChange={e => set(i, { product_id: e.target.value })}>
              <option value="">{t.dn.pick}</option>{prods.data?.map(p => <option key={p.id} value={p.id}>{p.sku} — {p.name}</option>)}</select></label>
            <label className="block text-sm font-medium text-slate-600">{t.issues.qty} *<input required type="number" step="any" min="0.001" className={inputCls} value={l.qty} onChange={e => set(i, { qty: e.target.value })} /></label>
            {lines.length > 1 && <button type="button" aria-label={t.remove} onClick={() => setLines(ls => ls.filter((_, j) => j !== i))} className="self-end p-2 text-red-600"><Trash2 size={16} /></button>}
          </div>))}
        <button type="button" onClick={() => setLines(ls => [...ls, empty()])} className="flex items-center gap-1 text-sm font-medium text-brand-600 dark:text-brand-300 hover:text-brand-700 dark:hover:text-brand-200"><Plus size={14} />{t.dn.addProduct}</button>
        <label className="block text-sm font-medium text-slate-600">{t.dn.notes}<input className={inputCls} value={notes} onChange={e => setNotes(e.target.value)} /></label>
        {save.error && <p role="alert" className="text-sm text-red-600">{dbError(save.error)}</p>}
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" onClick={onClose} className="btn-secondary">{t.cancel}</button>
          <button disabled={save.isPending} onClick={() => { ready.current = false }} className="btn-secondary">{t.dn.saveDraft}</button>
          <button disabled={save.isPending} onClick={() => { ready.current = true }} className="btn-primary">{save.isPending ? t.saving : t.dn.saveReady}</button>
        </div>
      </form>
    </Modal>)
}
