import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Plus } from 'lucide-react'
import { supabase, fmtQty } from '../lib/supabase'
import { fmtDate } from '../lib/hooks'
import { t } from '../i18n/sr'
import NewRequisition from '../components/NewRequisition'
import RequisitionModal from '../components/RequisitionModal'
import PageHeader from '../components/PageHeader'
import { REQ_SELECT, StatusBadge, prioLabel, type Req } from '../components/reqCommon'

export default function Requisitions() {
  const [creating, setCreating] = useState(false); const [selId, setSelId] = useState<string | null>(null); const [status, setStatus] = useState('')
  const { data, isLoading, error } = useQuery({ queryKey: ['requisitions'], queryFn: async () => {
    const { data, error } = await supabase.from('requisitions').select(REQ_SELECT).order('created_at', { ascending: false }).limit(200)
    if (error) throw error; return data as unknown as Req[] } })
  const rows = (data ?? []).filter(r => !status || r.status === status)
  const sel = data?.find(r => r.id === selId)
  return (
    <div className="space-y-4">
      <PageHeader title={t.nav.requisitions} art="requisitions">
        <button onClick={() => setCreating(true)} className="btn-primary"><Plus size={16} />{t.req.add}</button></PageHeader>
      <select aria-label={t.req.allStatuses} value={status} onChange={e => setStatus(e.target.value)} className="w-full max-w-xs field">
        <option value="">{t.req.allStatuses}</option>{Object.entries(t.req.status).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
      {isLoading ? <p>{t.loading}</p> : error ? <p role="alert" className="text-red-600">{(error as Error).message}</p>
        : rows.length === 0 ? <p className="empty-card">{t.req.empty}</p> : (
        <ul className="space-y-3">{rows.map(r => (
          <li key={r.id}>
            <button type="button" onClick={() => setSelId(r.id)} className="w-full card px-5 py-4 text-left transition hover:-translate-y-0.5 hover:ring-brand-300">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                <strong className="font-mono">{r.number}</strong><span>{fmtDate(r.created_at)}</span><StatusBadge status={r.status} />
                {(r.priority === 'high' || r.priority === 'urgent') && <span className="rounded-full bg-red-100 px-2 py-0.5 text-sm text-red-800">{prioLabel(r.priority)}</span>}
                {r.received_at ? <span className="rounded-full bg-green-100 px-2 py-0.5 text-sm text-green-800">{t.req.received}</span>
                  : r.status === 'issued' && <span className="rounded-full bg-slate-100 px-2 py-0.5 text-sm text-slate-700">{t.req.awaitingReceipt}</span>}</div>
              <div className="mt-1 text-sm text-slate-600">{[r.requester?.full_name, r.department, `${r.requisition_items.length} ${t.req.itemsShort}`].filter(Boolean).join(' · ')}</div>
              <div className="mt-1 truncate text-sm text-slate-500">{r.requisition_items.map(i => `${i.products.name} ×${fmtQty(Number(i.requested))}`).join(', ')}</div>
            </button>
          </li>))}</ul>)}
      {creating && <NewRequisition onClose={() => setCreating(false)} />}
      {sel && <RequisitionModal req={sel} onClose={() => setSelId(null)} />}
    </div>)
}
