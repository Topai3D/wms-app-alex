import { t } from '../i18n/sr'

export type ReqItem = { id: string; product_id: string; requested: number; approved: number; issued: number; notes: string | null; products: { sku: string; name: string; unit: string } }
export type Req = { id: string; number: string; created_at: string; status: string; priority: string; department: string | null; required_date: string | null
  reason: string | null; decision_note: string | null; requester_id: string; received_at: string | null; receipt_note: string | null
  requester: { full_name: string } | null; approver: { full_name: string } | null; requisition_items: ReqItem[] }

export const REQ_SELECT = 'id, number, created_at, status, priority, department, required_date, reason, decision_note, requester_id, received_at, receipt_note, requester:profiles!requester_id(full_name), approver:profiles!approved_by(full_name), requisition_items(id, product_id, requested, approved, issued, notes, products(sku, name, unit))'

const COLOR: Record<string, string> = {
  draft: 'bg-slate-100 text-slate-700', submitted: 'bg-amber-100 text-amber-800', pending_approval: 'bg-amber-100 text-amber-800',
  approved: 'bg-blue-100 text-blue-800', partially_issued: 'bg-indigo-100 text-indigo-800', issued: 'bg-green-100 text-green-800',
  rejected: 'bg-red-100 text-red-800', cancelled: 'bg-slate-100 text-slate-600' }
export const StatusBadge = ({ status }: { status: string }) => (
  <span className={`rounded-full px-2.5 py-0.5 text-sm font-medium ${COLOR[status] ?? 'bg-slate-100 text-slate-700'}`}>{(t.req.status as Record<string, string>)[status] ?? status}</span>)
export const prioLabel = (p: string) => (t.req.prio as Record<string, string>)[p] ?? p
