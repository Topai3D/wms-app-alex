import { t } from '../i18n/sr'
import type { DeliveryDoc } from '../lib/deliveryPdf'

export type DNItem = { quantity: number; products: { sku: string; name: string; unit: string } }
export type DN = { id: string; number: string; created_at: string; status: string; recipient: string; driver_id: string | null; driver_name: string | null
  vehicle_reg: string | null; prepared_by_name: string | null; notes: string | null; driver_note: string | null; collected_at: string | null
  requisitions: { number: string } | null; outgoing_transactions: { number: string } | null; delivery_note_items: DNItem[] }

export const DN_SELECT = 'id, number, created_at, status, recipient, driver_id, driver_name, vehicle_reg, prepared_by_name, notes, driver_note, collected_at, requisitions(number), outgoing_transactions(number), delivery_note_items(quantity, products(sku, name, unit))'

const COLOR: Record<string, string> = { draft: 'bg-slate-100 text-slate-700', ready: 'bg-amber-100 text-amber-800', collected: 'bg-blue-100 text-blue-800',
  in_transit: 'bg-indigo-100 text-indigo-800', delivered: 'bg-green-100 text-green-800', cancelled: 'bg-slate-100 text-slate-600' }
export const DNBadge = ({ status }: { status: string }) => (
  <span className={`rounded-full px-2.5 py-0.5 text-sm font-medium ${COLOR[status] ?? 'bg-slate-100 text-slate-700'}`}>{(t.dn.status as Record<string, string>)[status] ?? status}</span>)

export const toPdfDoc = (n: DN): DeliveryDoc => ({
  number: n.number, created_at: n.created_at, status: n.status, recipient: n.recipient, driver_name: n.driver_name, vehicle_reg: n.vehicle_reg,
  prepared_by_name: n.prepared_by_name, notes: n.notes, driver_note: n.driver_note, collected_at: n.collected_at,
  items: n.delivery_note_items.map(i => ({ sku: i.products.sku, name: i.products.name, unit: i.products.unit, qty: Number(i.quantity) })) })
