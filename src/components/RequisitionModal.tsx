import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase, fmtQty } from '../lib/supabase'
import { dbError, fmtDate } from '../lib/hooks'
import { useAuth } from '../auth'
import { t } from '../i18n/sr'
import Modal from './Modal'
import NewRequisition from './NewRequisition'
import { StatusBadge, prioLabel, type Req, type ReqItem } from './reqCommon'

type StockRow = { product_id: string; location_id: string; quantity: number; storage_locations: { code: string } | null }
const num = (s: string | undefined, fallback: number) => (s === undefined || s === '' ? fallback : Number(s))
const Meta = ({ label, value }: { label: string; value: string }) => <div><dt className="text-sm text-slate-500">{label}</dt><dd className="break-words text-lg">{value}</dd></div>
const qtyInput = 'w-24 field-sm'

export default function RequisitionModal({ req, onClose }: { req: Req; onClose: () => void }) {
  const { profile } = useAuth(); const qc = useQueryClient()
  const staff = profile?.role === 'administrator' || profile?.role === 'magacioner'
  const mine = req.requester_id === profile?.id
  const isOpen = req.status === 'submitted' || req.status === 'pending_approval'
  const issuable = req.status === 'approved' || req.status === 'partially_issued'
  const items = req.requisition_items
  const [appr, setAppr] = useState<Record<string, string>>({}); const [iss, setIss] = useState<Record<string, string>>({}); const [loc, setLoc] = useState<Record<string, string>>({})
  const [note, setNote] = useState(''); const [editing, setEditing] = useState(false)
  const isDraft = req.status === 'draft'
  // receipt is confirmed once, by the requester, when issuing is finished (or the rest was cancelled)
  const canConfirm = mine && !req.received_at && (req.status === 'issued' || (req.status === 'cancelled' && items.some(i => Number(i.issued) > 0)))

  const stock = useQuery({ queryKey: ['req-stock', req.id, req.status], queryFn: async () => {
    const { data, error } = await supabase.from('stock_balances').select('product_id, location_id, quantity, storage_locations(code)')
      .in('product_id', items.map(i => i.product_id)).gt('quantity', 0)
    if (error) throw error; return data as unknown as StockRow[] } })
  const rows = stock.data ?? []
  const avail = (pid: string) => rows.filter(r => r.product_id === pid).reduce((s, r) => s + Number(r.quantity), 0)
  const remaining = (i: ReqItem) => Math.max(0, Number(i.approved) - Number(i.issued))
  const defIssue = (i: ReqItem) => Math.min(remaining(i), avail(i.product_id))

  const run = useMutation({
    mutationFn: async (fn: () => PromiseLike<{ error: unknown }>) => { const { error } = await fn(); if (error) throw error },
    onSuccess: () => { qc.invalidateQueries(); setNote('') } })

  const issueLines = issuable ? items.map(i => ({ item_id: i.id, qty: num(iss[i.id], defIssue(i)), location_id: loc[i.id] || null })).filter(l => l.qty > 0) : []
  const lowStock = (isOpen && items.some(i => avail(i.product_id) < Number(i.requested))) || (issuable && items.some(i => remaining(i) > avail(i.product_id)))
  const canCancel = (mine && (isOpen || isDraft)) || (staff && !['issued', 'rejected', 'cancelled'].includes(req.status))
  const showApproved = !['submitted', 'pending_approval', 'rejected'].includes(req.status)
  const th = 'px-3 py-2 font-medium whitespace-nowrap'

  return (
    <Modal title={req.number} onClose={onClose} wide>
      <div className="mb-4"><StatusBadge status={req.status} /></div>
      <dl className="mb-5 grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-3">
        <Meta label={t.req.requester} value={req.requester?.full_name ?? '—'} />
        <Meta label={t.detail.date} value={fmtDate(req.created_at)} />
        <Meta label={t.req.priority} value={prioLabel(req.priority)} />
        <Meta label={t.req.department} value={req.department ?? '—'} />
        <Meta label={t.req.requiredDate} value={req.required_date ? new Date(req.required_date).toLocaleDateString('sr-RS') : '—'} />
        {req.approver && <Meta label={t.req.approver} value={req.approver.full_name} />}
        {req.reason && <div className="col-span-full"><Meta label={t.req.reason} value={req.reason} /></div>}
        {req.decision_note && <div className="col-span-full"><Meta label={t.req.decision} value={req.decision_note} /></div>}
        {req.received_at && <Meta label={t.req.received} value={fmtDate(req.received_at)} />}
        {req.receipt_note && <div className="col-span-full"><Meta label={t.req.receiptNote} value={req.receipt_note} /></div>}
      </dl>

      <div className="overflow-x-auto rounded-2xl ring-1 ring-slate-200">
        <table className="w-full text-base">
          <thead className="bg-slate-50 text-left text-sm text-slate-600"><tr>
            <th className={th}>{t.products.name}</th><th className={th}>{t.req.requested}</th><th className={th}>{t.req.approved}</th><th className={th}>{t.req.issued}</th><th className={th}>{t.req.available}</th>
            {issuable && staff && <><th className={th}>{t.req.issueNow}</th><th className={th}>{t.req.location}</th></>}</tr></thead>
          <tbody>{items.map(i => {
            const u = i.products.unit; const a = avail(i.product_id); const rem = remaining(i)
            const short = isOpen ? a < Number(i.requested) : issuable ? a < rem : false
            return (
              <tr key={i.id} className="border-t border-slate-100 align-top">
                <td className="px-3 py-2"><div className="font-medium">{i.products.name}</div><div className="font-mono text-sm text-slate-500">{i.products.sku}</div></td>
                <td className="whitespace-nowrap px-3 py-2">{fmtQty(Number(i.requested))} {u}</td>
                <td className="whitespace-nowrap px-3 py-2">
                  {isOpen && staff
                    ? <input type="number" step="any" min="0" max={Number(i.requested)} aria-label={`${t.req.approved}: ${i.products.name}`} className={qtyInput}
                        value={appr[i.id] ?? String(Number(i.requested))} onChange={e => setAppr(s => ({ ...s, [i.id]: e.target.value }))} />
                    : showApproved ? `${fmtQty(Number(i.approved))} ${u}` : '—'}</td>
                <td className="whitespace-nowrap px-3 py-2">{fmtQty(Number(i.issued))} {u}</td>
                <td className={`whitespace-nowrap px-3 py-2 ${short ? 'font-medium text-amber-700' : ''}`}>{fmtQty(a)} {u}</td>
                {issuable && staff && <>
                  <td className="px-3 py-2"><input type="number" step="any" min="0" max={rem} disabled={rem === 0} aria-label={`${t.req.issueNow}: ${i.products.name}`} className={qtyInput}
                    value={iss[i.id] ?? String(defIssue(i))} onChange={e => setIss(s => ({ ...s, [i.id]: e.target.value }))} /></td>
                  <td className="px-3 py-2"><select disabled={rem === 0} aria-label={`${t.req.location}: ${i.products.name}`} value={loc[i.id] ?? ''} onChange={e => setLoc(s => ({ ...s, [i.id]: e.target.value }))}
                    className="field-sm"><option value="">{t.req.auto}</option>
                    {rows.filter(r => r.product_id === i.product_id).map(r => <option key={r.location_id} value={r.location_id}>{r.storage_locations?.code} — {fmtQty(Number(r.quantity))}</option>)}</select></td></>}
              </tr>) })}</tbody>
        </table>
      </div>
      {lowStock && <p role="status" className="mt-2 text-sm text-amber-700">{t.req.insufficient}</p>}

      <div className="mt-5 space-y-3">
        {run.error && <p role="alert" className="text-sm text-red-600">{dbError(run.error)}</p>}
        {isDraft && mine && (
          <div className="space-y-2"><p className="text-sm text-slate-600">{t.req.draftNote}</p>
            <div className="flex flex-wrap gap-2">
              <button disabled={run.isPending} onClick={() => run.mutate(() => supabase.rpc('submit_requisition', { p_id: req.id }))}
                className="btn-primary">{t.req.submit}</button>
              <button disabled={run.isPending} onClick={() => setEditing(true)} className="btn-secondary">{t.req.edit}</button>
            </div></div>)}
        {canConfirm && (
          <div className="space-y-2"><p className="text-sm text-slate-600">{t.req.receiptHint}</p>
            <div className="flex flex-wrap items-end gap-3">
              <input value={note} onChange={e => setNote(e.target.value)} placeholder={t.req.receiptNote} aria-label={t.req.receiptNote} className="min-w-0 flex-1 field" />
              <button disabled={run.isPending} onClick={() => run.mutate(() => supabase.rpc('confirm_requisition_receipt', { p_id: req.id, p_note: note }))}
                className="btn-success">{t.req.confirmReceipt}</button>
            </div></div>)}
        {isOpen && staff && (
          <div className="flex flex-wrap items-end gap-3">
            <button disabled={run.isPending} className="btn-primary"
              onClick={() => run.mutate(() => supabase.rpc('approve_requisition', { p_id: req.id,
                p_lines: items.map(i => ({ item_id: i.id, approved: num(appr[i.id], Number(i.requested)) })) }))}>{t.req.approve}</button>
            <input value={note} onChange={e => setNote(e.target.value)} placeholder={t.req.rejectNote} aria-label={t.req.rejectNote} className="min-w-0 flex-1 field" />
            <button disabled={run.isPending} className="btn-danger-soft"
              onClick={() => run.mutate(() => supabase.rpc('reject_requisition', { p_id: req.id, p_note: note }))}>{t.req.reject}</button>
          </div>)}
        {issuable && staff && (
          <button disabled={run.isPending || issueLines.length === 0} className="btn-primary"
            onClick={() => run.mutate(() => supabase.rpc('issue_requisition', { p_id: req.id, p_lines: issueLines }))}>{t.req.issue}</button>)}
        {canCancel && (
          <button type="button" disabled={run.isPending} className="block text-sm text-red-700 underline"
            onClick={() => { if (window.confirm(isDraft ? t.req.confirmDiscard : t.req.confirmCancel)) run.mutate(() => supabase.rpc('cancel_requisition', { p_id: req.id })) }}>{isDraft ? t.req.discard : t.req.cancel}</button>)}
      </div>
      {editing && <NewRequisition draft={req} onClose={() => setEditing(false)} />}
    </Modal>)
}
