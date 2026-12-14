import { useState, type FormEvent, type ReactNode } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Pencil, Plus, Trash2 } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { dbError, inputCls, UNITS, useCategories, useLocations, useManufacturers } from '../lib/hooks'
import { t } from '../i18n/sr'
import Modal from '../components/Modal'
import ManageOptions from '../components/ManageOptions'
import LocationOptions from '../components/LocationOptions'
import PageHeader from '../components/PageHeader'
import History, { type Doc } from '../components/History'

type Line = { name: string; sku: string; manufacturer_id: string; category_id: string; location_id: string; qty: string; unit: string; dimensions: string; file: File | null }
const emptyLine = (): Line => ({ name: '', sku: '', manufacturer_id: '', category_id: '', location_id: '', qty: '', unit: 'kom', dimensions: '', file: null })
const F = ({ label, req, children }: { label: string; req?: boolean; children: ReactNode }) => <label className="block text-sm font-medium text-slate-600">{label}{req && ' *'}{children}</label>

function AddModal({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient()
  const mfs = useManufacturers(), cats = useCategories(), locs = useLocations()
  const [lines, setLines] = useState<Line[]>([emptyLine()]); const [supplier, setSupplier] = useState(''); const [manage, setManage] = useState(false)
  const set = (i: number, p: Partial<Line>) => setLines(ls => ls.map((l, j) => (j === i ? { ...l, ...p } : l)))
  const save = useMutation({
    mutationFn: async () => {
      const items = []
      for (const l of lines) {
        let image_url = ''
        if (l.file) {
          const path = `${crypto.randomUUID()}-${l.file.name.replace(/[^\w.-]/g, '_')}`
          const { error } = await supabase.storage.from('product-images').upload(path, l.file); if (error) throw error
          image_url = supabase.storage.from('product-images').getPublicUrl(path).data.publicUrl
        }
        items.push({ sku: l.sku, name: l.name, manufacturer_id: l.manufacturer_id || null, category_id: l.category_id || null, location_id: l.location_id,
          unit: l.unit, dimensions: l.dimensions, image_url, qty: Number(l.qty) })
      }
      const { error } = await supabase.rpc('receive_goods', { p_supplier: supplier, p_items: items }); if (error) throw error
    },
    onSuccess: () => { qc.invalidateQueries(); onClose() },
  })
  return (
    <>
      <Modal title={t.receipts.modal} onClose={onClose} wide locked>
        <form onSubmit={(e: FormEvent) => { e.preventDefault(); save.mutate() }} className="space-y-4">
          <div className="flex flex-wrap items-end gap-3">
            <div className="min-w-0 flex-1"><F label={t.receipts.supplier}><input className={inputCls} value={supplier} onChange={e => setSupplier(e.target.value)} /></F></div>
            <button type="button" onClick={() => setManage(true)} className="btn-secondary text-sm"><Pencil size={14} />{t.opts.edit}</button>
          </div>
          {locs.data?.length === 0 && <p role="status" className="rounded-2xl bg-amber-50 px-4 py-3 text-sm text-amber-800">{t.opts.noLocations}</p>}
          {lines.map((l, i) => (
            <fieldset key={i} className="grid gap-3 rounded-2xl border-2 border-slate-100 p-3 sm:grid-cols-3">
              <legend className="px-1 text-xs text-slate-500">#{i + 1}</legend>
              <F label={t.receipts.name} req><input required className={inputCls} value={l.name} onChange={e => set(i, { name: e.target.value })} /></F>
              <F label={t.receipts.sku} req><input required className={inputCls} value={l.sku} onChange={e => set(i, { sku: e.target.value })} /></F>
              <F label={t.opts.manufacturer}>
                <select className={inputCls} value={l.manufacturer_id} onChange={e => set(i, { manufacturer_id: e.target.value })}>
                  <option value="">{t.opts.noManufacturerOpt}</option>{mfs.data?.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}</select></F>
              <F label={t.opts.category}>
                <select className={inputCls} value={l.category_id} onChange={e => set(i, { category_id: e.target.value })}>
                  <option value="">{t.opts.noCategoryOpt}</option>{cats.data?.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></F>
              <F label={`${t.opts.warehouse} / ${t.opts.location.toLowerCase()}`} req>
                <select required className={inputCls} value={l.location_id} onChange={e => set(i, { location_id: e.target.value })}>
                  <option value="">{t.opts.none}</option><LocationOptions locs={locs.data ?? []} /></select></F>
              <F label={t.receipts.qty} req><input required type="number" step="any" min="0.001" className={inputCls} value={l.qty} onChange={e => set(i, { qty: e.target.value })} /></F>
              <F label={t.receipts.unit} req><select className={inputCls} value={l.unit} onChange={e => set(i, { unit: e.target.value })}>{UNITS.map(u => <option key={u}>{u}</option>)}</select></F>
              <F label={t.receipts.dimensions}><input className={inputCls} value={l.dimensions} onChange={e => set(i, { dimensions: e.target.value })} /></F>
              <F label={t.receipts.image}><input type="file" accept="image/*" className={inputCls} onChange={e => set(i, { file: e.target.files?.[0] ?? null })} /></F>
              {lines.length > 1 && <button type="button" onClick={() => setLines(ls => ls.filter((_, j) => j !== i))} className="flex items-center gap-1 text-sm text-red-600 sm:col-span-3"><Trash2 size={14} />{t.remove}</button>}
            </fieldset>))}
          <button type="button" onClick={() => setLines(ls => [...ls, emptyLine()])} className="flex items-center gap-1 text-sm font-medium text-brand-600 dark:text-brand-300 hover:text-brand-700 dark:hover:text-brand-200"><Plus size={14} />{t.addMore}</button>
          {save.error && <p role="alert" className="text-sm text-red-600">{dbError(save.error)}</p>}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={onClose} className="btn-secondary">{t.cancel}</button>
            <button disabled={save.isPending} className="btn-primary">{save.isPending ? t.saving : t.confirm}</button>
          </div>
        </form>
      </Modal>
      {manage && <ManageOptions onClose={() => setManage(false)} />}
    </>)
}

export default function Receipts() {
  const [open, setOpen] = useState(false)
  const { data, isLoading, error } = useQuery({ queryKey: ['receipts'], queryFn: async () => {
    const { data, error } = await supabase.from('goods_receipts')
      .select('id, number, created_at, supplier, profiles(full_name), goods_receipt_items(quantity, storage_locations(code), products(sku, name, unit))').order('created_at', { ascending: false }).limit(100)
    if (error) throw error
    return (data as any[]).map(r => ({ id: r.id, number: r.number, created_at: r.created_at, who: r.profiles?.full_name, note: r.supplier || undefined,
      lines: r.goods_receipt_items.map((i: any) => ({ name: i.products.name, sku: i.products.sku, unit: i.products.unit, qty: Number(i.quantity), loc: i.storage_locations?.code })) })) as Doc[] } })
  return (
    <div className="space-y-4">
      <PageHeader title={t.nav.receipts} art="receipts">
        <button onClick={() => setOpen(true)} className="btn-primary"><Plus size={16} />{t.receipts.add}</button></PageHeader>
      {isLoading ? <p>{t.loading}</p> : error ? <p role="alert" className="text-red-600">{(error as Error).message}</p> : <History docs={data ?? []} empty={t.receipts.empty} noteLabel={t.detail.supplier} />}
      {open && <AddModal onClose={() => setOpen(false)} />}
    </div>)
}
