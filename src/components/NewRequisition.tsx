import { useEffect, useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Plus, Trash2 } from 'lucide-react'
import { supabase, fmtQty } from '../lib/supabase'
import { dbError, inputCls } from '../lib/hooks'
import { t } from '../i18n/sr'
import Modal from './Modal'
import type { Req } from './reqCommon'

type Prod = { id: string; sku: string; name: string; unit: string; barcode: string | null
  product_categories: { name: string } | null; manufacturers: { name: string } | null; stock_balances: { quantity: number }[] }
type Line = { product: Prod; qty: string }
const stockOf = (p: Prod) => p.stock_balances.reduce((s, b) => s + Number(b.quantity), 0)

// draft: edit an existing draft of the current user instead of creating a new requisition
export default function NewRequisition({ onClose, draft }: { onClose: () => void; draft?: Req }) {
  const qc = useQueryClient()
  const [dept, setDept] = useState(draft?.department ?? ''); const [priority, setPriority] = useState(draft?.priority ?? 'normal')
  const [required, setRequired] = useState(draft?.required_date ?? ''); const [reason, setReason] = useState(draft?.reason ?? '')
  const [q, setQ] = useState(''); const [lines, setLines] = useState<Line[]>([]); const [err, setErr] = useState(''); const [loaded, setLoaded] = useState(!draft)
  const prods = useQuery({ queryKey: ['req-products'], queryFn: async () => {
    const { data, error } = await supabase.from('products')
      .select('id, sku, name, unit, barcode, product_categories(name), manufacturers(name), stock_balances(quantity)').eq('active', true).order('name')
    if (error) throw error; return data as unknown as Prod[] } })

  // a draft's lines need the full product rows (stock), so they are filled in once products arrive
  useEffect(() => {
    if (loaded || !prods.data || !draft) return
    setLines(draft.requisition_items.flatMap(i => { const p = prods.data.find(x => x.id === i.product_id); return p ? [{ product: p, qty: String(Number(i.requested)) }] : [] }))
    setLoaded(true)
  }, [prods.data, draft, loaded])

  const needle = q.trim().toLowerCase()
  const results = needle
    ? (prods.data ?? []).filter(p => !lines.some(l => l.product.id === p.id)
        && `${p.name} ${p.sku} ${p.barcode ?? ''} ${p.product_categories?.name ?? ''} ${p.manufacturers?.name ?? ''}`.toLowerCase().includes(needle)).slice(0, 8)
    : []
  const add = (p: Prod) => { setLines(ls => [...ls, { product: p, qty: '1' }]); setQ(''); setErr('') }

  const save = useMutation({
    mutationFn: async (asDraft: boolean) => {
      const fields = { p_department: dept, p_priority: priority, p_required: required || null, p_reason: reason,
        p_items: lines.map(l => ({ product_id: l.product.id, qty: Number(l.qty) })) }
      if (!draft) { const { error } = await supabase.rpc('create_requisition', { ...fields, p_draft: asDraft }); if (error) throw error; return }
      const { error } = await supabase.rpc('update_requisition', { p_id: draft.id, ...fields }); if (error) throw error
      if (!asDraft) { const { error } = await supabase.rpc('submit_requisition', { p_id: draft.id }); if (error) throw error } },
    onSuccess: () => { qc.invalidateQueries(); onClose() } })
  const go = (asDraft: boolean) => { if (!lines.length) setErr(t.req.noLines); else save.mutate(asDraft) }

  return (
    <Modal title={draft ? `${t.req.editDraft} ${draft.number}` : t.req.modal} onClose={onClose} wide locked>
      <form onSubmit={(e: FormEvent) => { e.preventDefault(); go(false) }} className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="block text-sm font-medium text-slate-600">{t.req.department}<input className={inputCls} value={dept} onChange={e => setDept(e.target.value)} /></label>
          <label className="block text-sm font-medium text-slate-600">{t.req.priority}<select className={inputCls} value={priority} onChange={e => setPriority(e.target.value)}>
            {Object.entries(t.req.prio).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
          <label className="block text-sm font-medium text-slate-600">{t.req.requiredDate}<input type="date" className={inputCls} value={required} onChange={e => setRequired(e.target.value)} /></label>
        </div>
        <label className="block text-sm font-medium text-slate-600">{t.req.reason}<input className={inputCls} value={reason} onChange={e => setReason(e.target.value)} /></label>

        <div>
          <label className="block text-sm font-medium text-slate-600">{t.req.search}
            <input type="search" className={inputCls} value={q} onChange={e => setQ(e.target.value)} autoComplete="off"
              onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); if (results[0]) add(results[0]) } }} /></label>
          {needle && (
            <ul className="mt-1 divide-y divide-slate-100 card">
              {results.length === 0 && <li className="px-3 py-2 text-slate-500">{t.req.noResults}</li>}
              {results.map(p => (
                <li key={p.id}><button type="button" onClick={() => add(p)} className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left hover:bg-slate-50">
                  <span className="min-w-0"><span className="block truncate font-medium">{p.name}</span><span className="block truncate text-sm text-slate-500"><span className="font-mono">{p.sku}</span>{p.product_categories && ` · ${p.product_categories.name}`}</span></span>
                  <span className="flex shrink-0 items-center gap-2 text-sm text-slate-600">{t.req.available}: {fmtQty(stockOf(p))} {p.unit}<Plus size={16} className="text-brand-600 dark:text-brand-300" /></span></button></li>))}
            </ul>)}
        </div>

        {lines.length === 0 ? <p className="text-slate-500">{t.req.typeToSearch}</p> : (
          <ul className="space-y-2">{lines.map((l, i) => { const a = stockOf(l.product); const over = Number(l.qty) > a
            return (
              <li key={l.product.id} className="grid items-center gap-3 rounded-2xl border-2 border-slate-100 p-3 sm:grid-cols-[1fr_9rem_auto]">
                <div className="min-w-0"><div className="truncate font-medium">{l.product.name}</div>
                  <div className="text-sm text-slate-500"><span className="font-mono">{l.product.sku}</span> · {t.req.available}: {fmtQty(a)} {l.product.unit}</div>
                  {over && <div role="status" className="text-sm text-amber-700">{t.req.insufficient}</div>}</div>
                <input required type="number" step="any" min="0.001" aria-label={`${t.issues.qty}: ${l.product.name}`} className={`${inputCls} !mt-0 ${over ? 'border-amber-500' : ''}`} value={l.qty}
                  onChange={e => setLines(ls => ls.map((x, j) => (j === i ? { ...x, qty: e.target.value } : x)))} />
                <button type="button" aria-label={t.remove} onClick={() => setLines(ls => ls.filter((_, j) => j !== i))} className="justify-self-end p-2 text-red-600"><Trash2 size={16} /></button>
              </li>) })}</ul>)}

        {(err || save.error) && <p role="alert" className="text-sm text-red-600">{err || dbError(save.error)}</p>}
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" onClick={onClose} className="btn-secondary">{t.cancel}</button>
          <button type="button" disabled={save.isPending || !loaded} onClick={e => { if (e.currentTarget.form?.reportValidity()) go(true) }}
            className="btn-secondary">{t.req.saveDraft}</button>
          <button disabled={save.isPending || !loaded} className="btn-primary">{save.isPending ? t.saving : t.req.submit}</button>
        </div>
      </form>
    </Modal>)
}
