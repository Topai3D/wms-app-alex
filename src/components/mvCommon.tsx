import { t } from '../i18n/sr'

export type MV = { id: string; created_at: string; type: string; quantity: number; reason: string | null; doc_type: string | null; doc_id: string | null; doc_number: string | null
  reverses: string | null; reversed_by: string | null; product_id: string; sku: string; product_name: string; unit: string
  from_location_id: string | null; from_code: string | null; to_location_id: string | null; to_code: string | null; user_name: string | null }

export const typeLabel = (k: string) => (t.movement as Record<string, string>)[k] ?? k
const COLOR: Record<string, string> = { receipt: 'bg-green-100 text-green-800', issue: 'bg-amber-100 text-amber-800', transfer: 'bg-blue-100 text-blue-800',
  adjustment: 'bg-purple-100 text-purple-800', reversal: 'bg-red-100 text-red-800', return: 'bg-teal-100 text-teal-800' }
export const TypeBadge = ({ type }: { type: string }) => <span className={`rounded-full px-2.5 py-0.5 text-sm font-medium ${COLOR[type] ?? 'bg-slate-100 text-slate-700'}`}>{typeLabel(type)}</span>

// +qty into stock, −qty out of stock, ± between locations
export const sign = (m: MV) => (m.to_location_id && !m.from_location_id ? '+' : m.from_location_id && !m.to_location_id ? '−' : '±')
export const route = (m: MV) => `${m.from_code ?? t.mv.outside} → ${m.to_code ?? t.mv.outside}`
