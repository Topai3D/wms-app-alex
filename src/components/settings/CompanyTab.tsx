import { useEffect, useState, type FormEvent } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { supabase } from '../../lib/supabase'
import { dbError, inputCls, useCompanyRow } from '../../lib/hooks'
import { t } from '../../i18n/sr'

export default function CompanyTab() {
  const qc = useQueryClient(); const row = useCompanyRow()
  const [f, setF] = useState({ name: '', address: '', tax: '', phone: '' }); const [done, setDone] = useState(false)
  useEffect(() => { if (row.data) setF({ name: row.data.name, address: row.data.address, tax: row.data.tax_id, phone: row.data.phone }) }, [row.data])
  const save = useMutation({
    mutationFn: async () => { const { error } = await supabase.rpc('save_company', { p_name: f.name, p_address: f.address, p_tax_id: f.tax, p_phone: f.phone }); if (error) throw error },
    onSuccess: () => { setDone(true); qc.invalidateQueries({ queryKey: ['company'] }) } })
  const set = (p: Partial<typeof f>) => { setDone(false); setF(x => ({ ...x, ...p })) }
  if (row.isLoading) return <p>{t.loading}</p>
  return (
    <form onSubmit={(e: FormEvent) => { e.preventDefault(); save.mutate() }} className="max-w-xl space-y-3">
      <p className="text-sm text-slate-600">{t.set.companyHelp}</p>
      <label className="block text-sm font-medium text-slate-600">{t.set.companyName} *<input required className={inputCls} value={f.name} onChange={e => set({ name: e.target.value })} /></label>
      <label className="block text-sm font-medium text-slate-600">{t.set.companyAddress}<input className={inputCls} value={f.address} onChange={e => set({ address: e.target.value })} /></label>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block text-sm font-medium text-slate-600">{t.set.companyTax}<input className={inputCls} value={f.tax} onChange={e => set({ tax: e.target.value })} /></label>
        <label className="block text-sm font-medium text-slate-600">{t.set.companyPhone}<input className={inputCls} value={f.phone} onChange={e => set({ phone: e.target.value })} /></label></div>
      {save.error && <p role="alert" className="text-sm text-red-600">{dbError(save.error)}</p>}
      {done && <p role="status" className="text-sm text-green-700">{t.set.saved}</p>}
      <button disabled={save.isPending} className="btn-primary">{save.isPending ? t.saving : t.prod.save}</button>
    </form>)
}
