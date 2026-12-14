import { useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Plus, Trash2 } from 'lucide-react'
import { supabase, fmtQty } from '../lib/supabase'
import { dbError, inputCls } from '../lib/hooks'
import { t } from '../i18n/sr'
import Modal from '../components/Modal'
import PageHeader from '../components/PageHeader'
import History, { type Doc } from '../components/History'

type Opt = { id: string; sku: string; name: string; unit: string; available: number }
type Line = { product_id: string; qty: string }

function IssueModal({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient()
  const [lines, setLines] = useState<Line[]>([{ product_id: '', qty: '' }]); const [recipient, setRecipient] = useState(''); const [reason, setReason] = useState('')
  const opts = useQuery({ queryKey: ['stock-options'], queryFn: async () => {
    const { data, error } = await supabase.from('products').select('id, sku, name, unit, stock_balances(quantity)').eq('active', true).order('name'); if (error) throw error
    return (data as any[]).map(p => ({ ...p, available: p.stock_balances.reduce((s: number, b: any) => s + Number(b.quantity), 0) })) as Opt[] } })
  const set = (i: number, p: Partial<Line>) => setLines(ls => ls.map((l, j) => (j === i ? { ...l, ...p } : l)))
  const avail = (id: string) => opts.data?.find(o => o.id === id)
  const save = useMutation({
    mutationFn: async () => {
      const items = lines.map(l => ({ product_id: l.product_id, qty: Number(l.qty) }))
      const { error } = await supabase.rpc('issue_goods', { p_recipient: recipient, p_reason: reason, p_items: items }); if (error) throw error },
    onSuccess: () => { qc.invalidateQueries(); onClose() } })
  return (
    <Modal title={t.issues.modal} onClose={onClose} wide locked>
      <form onSubmit={(e: FormEvent) => { e.preventDefault(); save.mutate() }} className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block text-sm font-medium text-slate-600">{t.issues.recipient}<input className={inputCls} value={recipient} onChange={e => setRecipient(e.target.value)} /></label>
          <label className="block text-sm font-medium text-slate-600">{t.issues.reason}<input className={inputCls} value={reason} onChange={e => setReason(e.target.value)} /></label></div>
        {lines.map((l, i) => { const o = avail(l.product_id); const over = o && Number(l.qty) > o.available
          return (
          <div key={i} className="grid gap-3 rounded-2xl border-2 border-slate-100 p-3 sm:grid-cols-[1fr_10rem_auto]">
            <label className="block text-sm font-medium text-slate-600">{t.issues.product} *<select required className={inputCls} value={l.product_id} onChange={e => set(i, { product_id: e.target.value })}>
              <option value="">{t.issues.choose}</option>{opts.data?.map(p => <option key={p.id} value={p.id}>{p.sku} — {p.name}</option>)}</select>
              {o && <span className="text-xs text-slate-500">{t.issues.available}: {fmtQty(o.available)} {o.unit}</span>}</label>
            <label className="block text-sm font-medium text-slate-600">{t.issues.qty} *<input required type="number" step="any" min="0.001" className={`${inputCls} ${over ? 'bg-red-50 ring-2 ring-red-400' : ''}`} value={l.qty} onChange={e => set(i, { qty: e.target.value })} /></label>
            {lines.length > 1 && <button type="button" aria-label={t.remove} onClick={() => setLines(ls => ls.filter((_, j) => j !== i))} className="self-end p-2 text-red-600"><Trash2 size={16} /></button>}
          </div>) })}
        <button type="button" onClick={() => setLines(ls => [...ls, { product_id: '', qty: '' }])} className="flex items-center gap-1 text-sm font-medium text-brand-600 dark:text-brand-300 hover:text-brand-700 dark:hover:text-brand-200"><Plus size={14} />{t.addMore}</button>
        {save.error && <p role="alert" className="text-sm text-red-600">{dbError(save.error)}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="btn-secondary">{t.cancel}</button>
          <button disabled={save.isPending} className="btn-primary">{save.isPending ? t.saving : t.confirm}</button></div>
      </form>
    </Modal>)
}

export default function Issues() {
  const [open, setOpen] = useState(false)
  const { data, isLoading, error } = useQuery({ queryKey: ['issues'], queryFn: async () => {
    const { data, error } = await supabase.from('outgoing_transactions')
      .select('id, number, created_at, recipient, reason, profiles(full_name), outgoing_transaction_items(quantity, storage_locations(code), products(sku, name, unit))').order('created_at', { ascending: false }).limit(100)
    if (error) throw error
    return (data as any[]).map(r => ({ id: r.id, number: r.number, created_at: r.created_at, who: r.profiles?.full_name,
      note: [r.recipient, r.reason].filter(Boolean).join(' · ') || undefined,
      lines: r.outgoing_transaction_items.map((i: any) => ({ name: i.products.name, sku: i.products.sku, unit: i.products.unit, qty: Number(i.quantity), loc: i.storage_locations?.code })) })) as Doc[] } })
  return (
    <div className="space-y-4">
      <PageHeader title={t.nav.issues} art="issues">
        <button onClick={() => setOpen(true)} className="btn-primary"><Plus size={16} />{t.issues.add}</button></PageHeader>
      {isLoading ? <p>{t.loading}</p> : error ? <p role="alert" className="text-red-600">{(error as Error).message}</p> : <History docs={data ?? []} empty={t.issues.empty} noteLabel={t.detail.recipient} />}
      {open && <IssueModal onClose={() => setOpen(false)} />}
    </div>)
}
