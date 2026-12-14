import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Plus } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { fmtDate } from '../lib/hooks'
import { useAuth } from '../auth'
import { t } from '../i18n/sr'
import NewDelivery from '../components/NewDelivery'
import DeliveryModal from '../components/DeliveryModal'
import PageHeader from '../components/PageHeader'
import { DN_SELECT, DNBadge, type DN } from '../components/dnCommon'

export default function Deliveries() {
  const { profile } = useAuth(); const staff = profile?.role === 'administrator' || profile?.role === 'magacioner'
  const [creating, setCreating] = useState(false); const [selId, setSelId] = useState<string | null>(null); const [status, setStatus] = useState('')
  const { data, isLoading, error } = useQuery({ queryKey: ['deliveries'], queryFn: async () => {
    const { data, error } = await supabase.from('delivery_notes').select(DN_SELECT).order('created_at', { ascending: false }).limit(200)
    if (error) throw error; return data as unknown as DN[] } })
  const rows = (data ?? []).filter(r => !status || r.status === status)
  const sel = data?.find(r => r.id === selId)
  return (
    <div className="space-y-4">
      <PageHeader title={t.nav.deliveries} art="deliveries">
        {staff && <button onClick={() => setCreating(true)} className="btn-primary"><Plus size={16} />{t.dn.add}</button>}</PageHeader>
      <select aria-label={t.dn.allStatuses} value={status} onChange={e => setStatus(e.target.value)} className="w-full max-w-xs field">
        <option value="">{t.dn.allStatuses}</option>{Object.entries(t.dn.status).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
      {isLoading ? <p>{t.loading}</p> : error ? <p role="alert" className="text-red-600">{(error as Error).message}</p>
        : rows.length === 0 ? <p className="empty-card">{t.dn.empty}</p> : (
        <ul className="space-y-3">{rows.map(r => (
          <li key={r.id}>
            <button type="button" onClick={() => setSelId(r.id)} className="w-full card px-5 py-4 text-left transition hover:-translate-y-0.5 hover:ring-brand-300">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1"><strong className="font-mono">{r.number}</strong><span>{fmtDate(r.created_at)}</span><DNBadge status={r.status} /></div>
              <div className="mt-1 text-sm text-slate-600">{[r.recipient, r.driver_name, r.vehicle_reg, `${r.delivery_note_items.length} ${t.req.itemsShort}`].filter(Boolean).join(' · ')}</div>
            </button>
          </li>))}</ul>)}
      {creating && <NewDelivery onClose={() => setCreating(false)} />}
      {sel && <DeliveryModal note={sel} onClose={() => setSelId(null)} />}
    </div>)
}
