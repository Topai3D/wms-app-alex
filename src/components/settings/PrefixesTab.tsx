import { useEffect, useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase } from '../../lib/supabase'
import { dbError, inputCls } from '../../lib/hooks'
import { t } from '../../i18n/sr'

type Row = { code: keyof typeof t.set.docTypes; prefix: string }
const ORDER: Row['code'][] = ['PR', 'IR', 'TR', 'OT', 'PO']
const year = new Date().getFullYear()

function PrefixRow({ row }: { row: Row }) {
  const qc = useQueryClient()
  const [v, setV] = useState(row.prefix); const [done, setDone] = useState(false)
  useEffect(() => setV(row.prefix), [row.prefix])
  const clean = v.trim().toUpperCase()
  const save = useMutation({
    mutationFn: async () => { const { error } = await supabase.rpc('set_doc_prefix', { p_code: row.code, p_prefix: clean }); if (error) throw error },
    onSuccess: () => { setDone(true); qc.invalidateQueries({ queryKey: ['doc-prefixes'] }) } })
  return (
    <form onSubmit={(e: FormEvent) => { e.preventDefault(); save.mutate() }} className="grid items-end gap-3 border-t border-slate-100 px-4 py-3 first:border-0 sm:grid-cols-[1fr_8rem_10rem_auto]">
      <span className="font-medium sm:pb-2">{t.set.docTypes[row.code]}</span>
      <label className="block text-sm font-medium text-slate-600">{t.set.prefix}
        <input required maxLength={6} pattern="[A-Za-z0-9]{1,6}" title={t.set.prefixRule} className={`${inputCls} font-mono uppercase`} value={v} onChange={e => { setDone(false); save.reset(); setV(e.target.value) }} /></label>
      <span className="text-sm text-slate-500 sm:pb-2">{t.set.example}: <span className="font-mono text-slate-900">{clean || '—'}-{year}-00001</span></span>
      <button disabled={save.isPending || clean === row.prefix} className="btn-primary">{save.isPending ? t.saving : t.prod.save}</button>
      {save.error && <p role="alert" className="text-sm text-red-600 sm:col-span-4">{dbError(save.error)}</p>}
      {done && <p role="status" className="text-sm text-green-700 sm:col-span-4">{t.set.saved}</p>}
    </form>)
}

export default function PrefixesTab() {
  const q = useQuery({ queryKey: ['doc-prefixes'], queryFn: async () => {
    const { data, error } = await supabase.from('doc_prefixes').select('code, prefix'); if (error) throw error
    return (data as Row[]).sort((a, b) => ORDER.indexOf(a.code) - ORDER.indexOf(b.code)) } })
  if (q.isLoading) return <p>{t.loading}</p>
  if (q.error) return <p role="alert" className="text-red-600">{dbError(q.error)}</p>
  return (
    <div className="max-w-3xl space-y-3">
      <p className="text-sm text-slate-600">{t.set.prefixHelp}</p>
      <div className="card">{q.data?.map(r => <PrefixRow key={r.code} row={r} />)}</div>
    </div>)
}
