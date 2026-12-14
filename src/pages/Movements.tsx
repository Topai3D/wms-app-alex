import { useMemo, useState } from 'react'
import { useInfiniteQuery } from '@tanstack/react-query'
import { Download } from 'lucide-react'
import { supabase, fmtQty } from '../lib/supabase'
import { fmtDate, useLocations } from '../lib/hooks'
import { useQuery } from '@tanstack/react-query'
import { t } from '../i18n/sr'
import LocationOptions from '../components/LocationOptions'
import MovementModal from '../components/MovementModal'
import PageHeader from '../components/PageHeader'
import { TypeBadge, route, sign, typeLabel, type MV } from '../components/mvCommon'

const PAGE = 50, CSV_CAP = 5000
const field = 'w-full field'
type F = { from: string; to: string; q: string; doc: string; type: string; place: string; user: string }
const EMPTY: F = { from: '', to: '', q: '', doc: '', type: '', place: '', user: '' }
const TYPES = ['receipt', 'issue', 'transfer', 'adjustment', 'return', 'reversal']
// user text goes into PostgREST filter strings: drop characters that would break the syntax or act as wildcards
const clean = (s: string) => s.replace(/[,()%*_\\]/g, ' ').trim()

function applyFilters<T extends { gte: any; lte: any; eq: any; or: any; ilike: any }>(qb: T, f: F): T {
  let x: any = qb
  if (f.from) x = x.gte('created_at', new Date(`${f.from}T00:00:00`).toISOString())
  if (f.to) x = x.lte('created_at', new Date(`${f.to}T23:59:59.999`).toISOString())
  if (f.type) x = x.eq('type', f.type)
  if (f.user) x = x.eq('user_id', f.user)
  if (f.place.startsWith('l:')) { const id = f.place.slice(2); x = x.or(`from_location_id.eq.${id},to_location_id.eq.${id}`) }
  if (f.place.startsWith('w:')) { const id = f.place.slice(2); x = x.or(`from_warehouse_id.eq.${id},to_warehouse_id.eq.${id}`) }
  const q = clean(f.q); if (q) x = x.or(`product_name.ilike.%${q}%,sku.ilike.%${q}%`)
  const d = clean(f.doc); if (d) x = x.ilike('doc_number', `%${d}%`)
  return x
}

const csvCell = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`
const qtyCsv = (n: number) => String(n).replace('.', ',') // Serbian Excel expects a decimal comma and ; as separator

export default function Movements() {
  const [f, setF] = useState<F>(EMPTY); const [sel, setSel] = useState<MV | null>(null); const [csvBusy, setCsvBusy] = useState(false); const [csvMsg, setCsvMsg] = useState('')
  const locs = useLocations()
  const users = useQuery({ queryKey: ['mv-users'], queryFn: async () => {
    const { data, error } = await supabase.from('profiles').select('id, full_name').order('full_name'); if (error) throw error; return data as { id: string; full_name: string }[] } })
  const set = (p: Partial<F>) => setF(x => ({ ...x, ...p }))
  const key = useMemo(() => JSON.stringify(f), [f])

  const list = useInfiniteQuery({ queryKey: ['movements-all', key], initialPageParam: 0,
    queryFn: async ({ pageParam }) => {
      const qb = applyFilters(supabase.from('movement_history').select('*', { count: 'exact' }), f) as any
      const { data, error, count } = await qb.order('created_at', { ascending: false }).order('id', { ascending: false }).range(pageParam, pageParam + PAGE - 1)
      if (error) throw error; return { rows: data as MV[], count: count ?? 0, next: pageParam + PAGE } },
    getNextPageParam: last => (last.next < last.count ? last.next : undefined) })
  const rows = list.data?.pages.flatMap(p => p.rows) ?? []; const total = list.data?.pages[0]?.count ?? 0

  async function exportCsv() {
    setCsvBusy(true); setCsvMsg('')
    try {
      const qb = applyFilters(supabase.from('movement_history').select('*'), f) as any
      const { data, error } = await qb.order('created_at', { ascending: false }).order('id', { ascending: false }).limit(CSV_CAP)
      if (error) throw error
      const head = [t.mv.time, t.mv.type, t.products.sku, t.products.name, t.mv.qty, t.products.unit, t.mv.route, t.mv.document, t.mv.user2, t.mv.reason]
      const body = (data as MV[]).map(m => [new Date(m.created_at).toLocaleString('sr-RS'), typeLabel(m.type), m.sku, m.product_name, `${sign(m) === '−' ? '-' : ''}${qtyCsv(Number(m.quantity))}`, m.unit, route(m), m.doc_number ?? '', m.user_name ?? '', m.reason ?? ''])
      const csv = '﻿' + [head, ...body].map(r => r.map(csvCell).join(';')).join('\r\n')
      const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' })); a.download = `kretanja-${new Date().toISOString().slice(0, 10)}.csv`; a.click()
      setTimeout(() => URL.revokeObjectURL(a.href), 2000)
      if ((data as MV[]).length >= CSV_CAP) setCsvMsg(t.mv.csvCap)
    } catch (e) { setCsvMsg((e as Error).message) } finally { setCsvBusy(false) }
  }

  const dirty = key !== JSON.stringify(EMPTY)
  return (
    <div className="space-y-4">
      <PageHeader title={t.nav.movements} art="movements">
        <button onClick={exportCsv} disabled={csvBusy || total === 0} className="btn-secondary"><Download size={16} />{t.mv.csv}</button></PageHeader>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <label className="block text-sm font-medium text-slate-600">{t.mv.dateFrom}<input type="date" value={f.from} max={f.to || undefined} onChange={e => set({ from: e.target.value })} className={`${field} mt-1`} /></label>
        <label className="block text-sm font-medium text-slate-600">{t.mv.dateTo}<input type="date" value={f.to} min={f.from || undefined} onChange={e => set({ to: e.target.value })} className={`${field} mt-1`} /></label>
        <label className="block text-sm font-medium text-slate-600">{t.mv.product}<input type="search" value={f.q} onChange={e => set({ q: e.target.value })} className={`${field} mt-1`} /></label>
        <label className="block text-sm font-medium text-slate-600">{t.mv.doc}<input type="search" value={f.doc} onChange={e => set({ doc: e.target.value })} placeholder="PR-2026-…" className={`${field} mt-1`} /></label>
        <label className="block text-sm font-medium text-slate-600">{t.mv.type}<select value={f.type} onChange={e => set({ type: e.target.value })} className={`${field} mt-1`}>
          <option value="">{t.mv.allTypes}</option>{TYPES.map(k => <option key={k} value={k}>{typeLabel(k)}</option>)}</select></label>
        <label className="block text-sm font-medium text-slate-600">{t.opts.placeFilter}<select value={f.place} onChange={e => set({ place: e.target.value })} className={`${field} mt-1`}>
          <option value="">{t.opts.allPlaces}</option><LocationOptions locs={locs.data ?? []} withWarehouse /></select></label>
        <label className="block text-sm font-medium text-slate-600">{t.mv.user}<select value={f.user} onChange={e => set({ user: e.target.value })} className={`${field} mt-1`}>
          <option value="">{t.mv.allUsers}</option>{users.data?.map(u => <option key={u.id} value={u.id}>{u.full_name}</option>)}</select></label>
        {dirty && <div className="flex items-end"><button type="button" onClick={() => setF(EMPTY)} className="pb-2 link text-sm">{t.opts.reset}</button></div>}
      </div>
      {csvMsg && <p role="status" className="text-sm text-amber-700">{csvMsg}</p>}

      {list.isLoading ? <p>{t.loading}</p> : list.error ? <p role="alert" className="text-red-600">{(list.error as Error).message}</p>
        : rows.length === 0 ? <p className="empty-card">{t.mv.empty}</p> : (
        <>
          <p className="text-sm text-slate-500">{t.mv.showing} {rows.length} {t.mv.of} {total}</p>
          <div className="card overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-left text-slate-600"><tr>{[t.mv.time, t.mv.type, t.products.name, t.mv.qty, t.mv.route, t.mv.document, t.mv.user2].map(h => <th key={h} className="whitespace-nowrap px-3 py-2 font-medium">{h}</th>)}</tr></thead>
              <tbody>{rows.map(m => (
                <tr key={m.id} tabIndex={0} onClick={() => setSel(m)} onKeyDown={e => e.key === 'Enter' && setSel(m)} className={`cursor-pointer border-t border-slate-100 hover:bg-slate-50 ${m.reversed_by ? 'text-slate-400' : ''}`}>
                  <td className="whitespace-nowrap px-3 py-2">{fmtDate(m.created_at)}</td>
                  <td className="px-3 py-2"><TypeBadge type={m.type} /></td>
                  <td className="px-3 py-2"><div className="font-medium">{m.product_name}</div><div className="font-mono text-xs text-slate-500">{m.sku}</div></td>
                  <td className={`whitespace-nowrap px-3 py-2 font-medium ${sign(m) === '−' ? 'text-amber-700' : sign(m) === '+' ? 'text-green-700' : ''}`}>{sign(m)}{fmtQty(Number(m.quantity))} {m.unit}</td>
                  <td className="whitespace-nowrap px-3 py-2 font-mono text-xs">{route(m)}</td>
                  <td className="whitespace-nowrap px-3 py-2 font-mono text-xs">{m.doc_number ?? '—'}</td>
                  <td className="px-3 py-2">{m.user_name ?? '—'}</td>
                </tr>))}</tbody>
            </table>
          </div>
          {list.hasNextPage && <button onClick={() => list.fetchNextPage()} disabled={list.isFetchingNextPage} className="btn-secondary">{list.isFetchingNextPage ? t.loading : t.mv.more}</button>}
        </>)}
      {sel && <MovementModal m={sel} onClose={() => setSel(null)} />}
    </div>)
}
