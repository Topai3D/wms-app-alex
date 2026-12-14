import { useState, type ReactNode } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Pencil, Trash2 } from 'lucide-react'
import { supabase, fmtQty } from '../lib/supabase'
import { dbError, fmtDate, inputCls, UNITS, useCategories, useManufacturers } from '../lib/hooks'
import { useAuth } from '../auth'
import { t } from '../i18n/sr'
import Modal from './Modal'
import ManageOptions from './ManageOptions'

type Draft = { name: string; sku: string; manufacturer_id: string; category_id: string; unit: string; dimensions: string; min_stock: string; file: File | null; removeImage: boolean }
const Field = ({ label, req, children }: { label: string; req?: boolean; children: ReactNode }) => <label className="block text-sm font-medium text-slate-600">{label}{req && ' *'}{children}</label>

export default function ProductModal({ id, onClose }: { id: string; onClose: () => void }) {
  const qc = useQueryClient(); const { profile } = useAuth()
  const canEdit = profile?.role === 'administrator' || profile?.role === 'magacioner'
  const mfs = useManufacturers(), cats = useCategories()
  const [draft, setDraft] = useState<Draft | null>(null); const [manage, setManage] = useState(false); const [confirmDel, setConfirmDel] = useState(false)
  const p = useQuery({ queryKey: ['product', id], queryFn: async () => {
    const { data, error } = await supabase.from('products').select('*, manufacturers(name), product_categories(name), stock_balances(quantity, storage_locations(code))').eq('id', id).single(); if (error) throw error; return data as any } })
  const mv = useQuery({ queryKey: ['movements', id], queryFn: async () => {
    const { data, error } = await supabase.from('stock_movements').select('id, type, quantity, created_at').eq('product_id', id).order('created_at', { ascending: false }).limit(10); if (error) throw error; return data as any[] } })
  const d = p.data
  const set = (patch: Partial<Draft>) => setDraft(x => (x ? { ...x, ...patch } : x))

  const save = useMutation({
    mutationFn: async () => {
      const dr = draft!
      let image_url: string = dr.removeImage ? '' : (d?.image_url ?? '')
      if (dr.file) {
        const path = `${crypto.randomUUID()}-${dr.file.name.replace(/[^\w.-]/g, '_')}`
        const { error } = await supabase.storage.from('product-images').upload(path, dr.file); if (error) throw error
        image_url = supabase.storage.from('product-images').getPublicUrl(path).data.publicUrl
      }
      const { error } = await supabase.rpc('update_product', { p_id: id, p_data: {
        name: dr.name, sku: dr.sku, unit: dr.unit, manufacturer_id: dr.manufacturer_id, category_id: dr.category_id,
        dimensions: dr.dimensions, min_stock: dr.min_stock || '0', image_url } })
      if (error) throw error
    },
    onSuccess: () => { qc.invalidateQueries(); setDraft(null) },
  })
  const del = useMutation({
    mutationFn: async () => { const { error } = await supabase.rpc('delete_product', { p_id: id }); if (error) throw error },
    onSuccess: () => { onClose(); qc.invalidateQueries() },
  })

  const startEdit = () => {
    if (!d) return
    save.reset(); setConfirmDel(false)
    setDraft({ name: d.name, sku: d.sku, manufacturer_id: d.manufacturer_id ?? '', category_id: d.category_id ?? '', unit: d.unit,
      dimensions: d.dimensions ?? '', min_stock: String(Number(d.min_stock ?? 0)), file: null, removeImage: false })
  }

  const total = d ? d.stock_balances.reduce((s: number, b: any) => s + Number(b.quantity), 0) : 0
  const low = d && total < Number(d.min_stock)
  const fields: [string, string][] = d ? [[t.products.sku, d.sku], [t.receipts.manufacturer, d.manufacturers?.name ?? '—'], [t.opts.category, d.product_categories?.name ?? t.opts.noCategory],
    [t.products.unit, d.unit], [t.receipts.dimensions, d.dimensions ?? '—'], [t.products.min, fmtQty(Number(d.min_stock))]] : []
  const title = draft ? `${t.prod.edit}: ${d?.name ?? ''}` : (d?.name ?? t.loading)

  return (
    <>
      <Modal title={title} onClose={() => (draft ? setDraft(null) : onClose())} wide locked={!!draft}>
        {p.isLoading ? <p>{t.loading}</p> : !d ? <p role="alert" className="text-red-600">{(p.error as Error)?.message}</p> : draft ? (
          <form onSubmit={e => { e.preventDefault(); save.mutate() }} className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label={t.receipts.name} req><input required className={inputCls} value={draft.name} onChange={e => set({ name: e.target.value })} /></Field>
              <Field label={t.receipts.sku} req><input required className={inputCls} value={draft.sku} onChange={e => set({ sku: e.target.value })} /></Field>
              <Field label={t.opts.manufacturer}>
                <select className={inputCls} value={draft.manufacturer_id} onChange={e => set({ manufacturer_id: e.target.value })}>
                  <option value="">{t.opts.noManufacturerOpt}</option>{mfs.data?.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}</select></Field>
              <Field label={t.opts.category}>
                <select className={inputCls} value={draft.category_id} onChange={e => set({ category_id: e.target.value })}>
                  <option value="">{t.opts.noCategoryOpt}</option>{cats.data?.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
              <Field label={t.receipts.unit} req>
                <select className={inputCls} value={draft.unit} onChange={e => set({ unit: e.target.value })}>
                  {[...new Set([...UNITS, d.unit as string])].map(u => <option key={u}>{u}</option>)}</select></Field>
              <Field label={t.products.min}><input type="number" step="any" min="0" className={inputCls} value={draft.min_stock} onChange={e => set({ min_stock: e.target.value })} /></Field>
              <Field label={t.receipts.dimensions}><input className={inputCls} value={draft.dimensions} onChange={e => set({ dimensions: e.target.value })} /></Field>
              <div>
                <Field label={t.receipts.image}><input type="file" accept="image/*" className={inputCls} onChange={e => set({ file: e.target.files?.[0] ?? null })} /></Field>
                {d.image_url && !draft.file && (
                  <div className="mt-2 flex items-center gap-3">
                    {!draft.removeImage && <img src={d.image_url} alt="" className="h-12 w-12 rounded-2xl object-contain ring-1 ring-slate-100" />}
                    <button type="button" onClick={() => set({ removeImage: !draft.removeImage })} className="link text-sm">{draft.removeImage ? t.prod.keepImage : t.prod.removeImage}</button>
                  </div>)}
              </div>
            </div>
            {save.error && <p role="alert" className="text-sm text-red-600">{dbError(save.error)}</p>}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button type="button" onClick={() => setManage(true)} className="btn-secondary text-sm"><Pencil size={14} />{t.opts.edit}</button>
              <div className="flex gap-2">
                <button type="button" onClick={() => setDraft(null)} className="btn-secondary">{t.cancel}</button>
                <button disabled={save.isPending} className="btn-primary">{save.isPending ? t.saving : t.prod.save}</button>
              </div>
            </div>
          </form>
        ) : (
          <>
            {canEdit && !confirmDel && (
              <div className="mb-4 flex justify-end gap-2">
                <button type="button" onClick={startEdit} className="btn-secondary"><Pencil size={16} />{t.prod.edit}</button>
                <button type="button" onClick={() => { del.reset(); setConfirmDel(true) }} className="btn-danger-soft"><Trash2 size={16} />{t.prod.remove}</button>
              </div>)}
            {confirmDel && (
              <div role="alertdialog" aria-label={t.prod.sure} className="mb-4 rounded-2xl bg-red-50 p-4">
                <p className="font-medium">{t.prod.sure} „{d.name}“?</p>
                <p className="mt-1 text-sm text-slate-700">{t.prod.sureNote}</p>
                {del.error && <p role="alert" className="mt-2 text-sm text-red-700">{dbError(del.error)}</p>}
                <div className="mt-3 flex gap-2">
                  <button type="button" disabled={del.isPending} onClick={() => del.mutate()} className="btn-danger">{del.isPending ? t.saving : t.prod.yesDelete}</button>
                  <button type="button" onClick={() => { setConfirmDel(false); del.reset() }} className="btn-secondary">{t.cancel}</button>
                </div>
              </div>)}
            <div className="grid gap-6 md:grid-cols-[18rem_1fr]">
              {d.image_url ? <img src={d.image_url} alt={d.name} className="w-full rounded-2xl object-contain ring-1 ring-slate-100" />
                : <div className="grid h-48 place-items-center rounded-2xl border-2 border-dashed border-slate-200 text-slate-400">{t.detail.noImage}</div>}
              <div className="space-y-5">
                <div><div className="text-sm text-slate-500">{t.detail.total}</div>
                  <div className={`text-4xl font-semibold ${low ? 'text-amber-700' : ''}`}>{fmtQty(total)} {d.unit}</div>
                  {low && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-sm text-amber-800">{t.products.low}</span>}</div>
                <dl className="grid grid-cols-2 gap-x-6 gap-y-3 text-lg">{fields.map(([k, v]) => <div key={k}><dt className="text-sm text-slate-500">{k}</dt><dd className="break-words">{v}</dd></div>)}</dl>
                <div><h3 className="mb-1 font-medium">{t.detail.locations}</h3>
                  {d.stock_balances.length === 0 ? <p className="text-slate-500">{t.detail.none}</p> :
                    <ul className="text-lg">{d.stock_balances.map((b: any, i: number) => <li key={i}><span className="font-mono">{b.storage_locations?.code}</span> — {fmtQty(Number(b.quantity))} {d.unit}</li>)}</ul>}</div>
                {!!mv.data?.length && <div><h3 className="mb-1 font-medium">{t.detail.history}</h3>
                  <ul className="text-sm">{mv.data.map(m => <li key={m.id}>{fmtDate(m.created_at)} — {(t.movement as Record<string, string>)[m.type] ?? m.type}: {fmtQty(Number(m.quantity))} {d.unit}</li>)}</ul></div>}
              </div>
            </div>
          </>)}
      </Modal>
      {manage && <ManageOptions onClose={() => setManage(false)} />}
    </>)
}
