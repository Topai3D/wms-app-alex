import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { supabase, fmtQty } from '../lib/supabase'
import { dbError, fmtDate } from '../lib/hooks'
import { useAuth } from '../auth'
import { t } from '../i18n/sr'
import Modal from './Modal'
import { TypeBadge, route, sign, type MV } from './mvCommon'

const Meta = ({ label, value }: { label: string; value: string }) => <div><dt className="text-sm text-slate-500">{label}</dt><dd className="break-words text-lg">{value}</dd></div>

export default function MovementModal({ m, onClose }: { m: MV; onClose: () => void }) {
  const { profile } = useAuth(); const qc = useQueryClient()
  const isAdmin = profile?.role === 'administrator'
  const [reason, setReason] = useState(''); const [open, setOpen] = useState(false)
  const reversible = isAdmin && m.type !== 'reversal' && !m.reversed_by && m.doc_type !== 'requisition'
  const run = useMutation({
    mutationFn: async () => { const { error } = await supabase.rpc('reverse_movement', { p_id: m.id, p_reason: reason }); if (error) throw error },
    onSuccess: () => { qc.invalidateQueries(); onClose() } })
  return (
    <Modal title={`${t.nav.movements}`} onClose={onClose} wide locked={open}>
      <div className="mb-4 flex flex-wrap items-center gap-2"><TypeBadge type={m.type} />{m.reversed_by && <span className="rounded-full bg-red-50 px-2 py-0.5 text-sm text-red-700">{t.mv.reversed}</span>}
        {m.reverses && <span className="rounded-full bg-red-50 px-2 py-0.5 text-sm text-red-700">{t.mv.reversalOf}</span>}</div>
      <dl className="grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-3">
        <Meta label={t.mv.time} value={fmtDate(m.created_at)} />
        <Meta label={t.products.name} value={m.product_name} />
        <Meta label={t.products.sku} value={m.sku} />
        <Meta label={t.mv.qty} value={`${sign(m)}${fmtQty(Number(m.quantity))} ${m.unit}`} />
        <Meta label={t.mv.route} value={route(m)} />
        <Meta label={t.mv.document} value={m.doc_number ?? '—'} />
        <Meta label={t.mv.user2} value={m.user_name ?? '—'} />
        {m.reason && <div className="col-span-full"><Meta label={t.mv.reason} value={m.reason} /></div>}
      </dl>
      {m.doc_type === 'requisition' && isAdmin && m.type !== 'reversal' && <p className="mt-4 text-sm text-slate-600">{t.mv.noReqReverse}</p>}
      {reversible && (
        <div className="mt-5 space-y-3 border-t border-slate-200 pt-4">
          {!open ? <button onClick={() => setOpen(true)} className="btn-danger-soft">{t.mv.reverse}</button> : (
            <>
              <p className="text-sm text-slate-600">{t.mv.reverseNote}</p>
              <input value={reason} onChange={e => setReason(e.target.value)} placeholder={t.mv.reverseReason} aria-label={t.mv.reverseReason} className="w-full field" />
              {run.error && <p role="alert" className="text-sm text-red-600">{dbError(run.error)}</p>}
              <div className="flex gap-2">
                <button disabled={run.isPending || !reason.trim()} onClick={() => run.mutate()} className="btn-danger">{run.isPending ? t.saving : t.mv.reverseConfirm}</button>
                <button onClick={() => { setOpen(false); run.reset() }} className="btn-secondary">{t.cancel}</button>
              </div>
            </>)}
        </div>)}
    </Modal>)
}
