import { useMemo, useState, type FormEvent } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ArrowRight, Minus, Plus, Search, Trash2, User, CalendarDays, PackageMinus, Layers, Info } from 'lucide-react'
import { supabase, fmtQty } from '../lib/supabase'
import { fmtDate } from '../lib/hooks'
import { t } from '../i18n/sr'
import { card, pill, primary, field } from '../components/uiTestStyle'
import pallet from '../assets/illustrations/pallet.png'

// Visual preview of the issue screen in the new style. Reads real data, but never calls issue_goods.
type Opt = { id: string; sku: string; name: string; unit: string; available: number }
type Line = { product_id: string; qty: string }
type Issue = { id: string; number: string; created_at: string; who?: string; recipient?: string; reason?: string; lines: { sku: string; name: string; unit: string; qty: number; loc?: string }[] }

export default function UiTestIssues() {
  const u = t.uiTest
  const [lines, setLines] = useState<Line[]>([{ product_id: '', qty: '' }])
  const [recipient, setRecipient] = useState(''); const [reason, setReason] = useState('')
  const [q, setQ] = useState(''); const [shown, setShown] = useState(false)

  const opts = useQuery({ queryKey: ['stock-options'], queryFn: async () => {
    const { data, error } = await supabase.from('products').select('id, sku, name, unit, stock_balances(quantity)').eq('active', true).order('name'); if (error) throw error
    return (data as any[]).map(p => ({ ...p, available: p.stock_balances.reduce((s: number, b: any) => s + Number(b.quantity), 0) })) as Opt[] } })
  const issues = useQuery({ queryKey: ['issues-preview'], queryFn: async () => {
    const { data, error } = await supabase.from('outgoing_transactions')
      .select('id, number, created_at, recipient, reason, profiles(full_name), outgoing_transaction_items(quantity, storage_locations(code), products(sku, name, unit))').order('created_at', { ascending: false }).limit(100)
    if (error) throw error
    return (data as any[]).map(r => ({ id: r.id, number: r.number, created_at: r.created_at, who: r.profiles?.full_name, recipient: r.recipient, reason: r.reason,
      lines: r.outgoing_transaction_items.map((i: any) => ({ name: i.products.name, sku: i.products.sku, unit: i.products.unit, qty: Number(i.quantity), loc: i.storage_locations?.code })) })) as Issue[] } })

  const list = issues.data ?? []
  const today = new Date(); today.setHours(0, 0, 0, 0)
  const monthStart = new Date(today.getFullYear(), today.getMonth(), 1)
  const todayCount = list.filter(i => new Date(i.created_at) >= today).length
  const month = list.filter(i => new Date(i.created_at) >= monthStart)
  const monthLines = month.reduce((a, i) => a + i.lines.length, 0)
  const filtered = useMemo(() => { const s = q.trim().toLowerCase(); if (!s) return list
    return list.filter(i => [i.number, i.recipient, i.reason, i.who, ...i.lines.flatMap(l => [l.sku, l.name])].some(v => v?.toLowerCase().includes(s))) }, [list, q])

  const set = (i: number, p: Partial<Line>) => { setShown(false); setLines(ls => ls.map((l, j) => (j === i ? { ...l, ...p } : l))) }
  const find = (id: string) => opts.data?.find(o => o.id === id)
  const step = (i: number, d: number) => set(i, { qty: String(Math.max(0, (Number(lines[i].qty) || 0) + d)) })

  return (
    <div className="space-y-6">
      {/* header */}
      <section className={`${card} relative overflow-hidden`}>
        <div className="absolute -top-20 -right-16 size-72 rounded-full bg-amber-100" aria-hidden />
        <div className="relative grid items-center gap-4 p-6 sm:p-8 md:grid-cols-[1fr_auto]">
          <div><h1 className="text-3xl font-semibold tracking-tight">{t.nav.issues}</h1><p className="mt-2 max-w-md text-slate-500">{u.issuesSub}</p></div>
          <img src={pallet} alt="" className="mx-auto h-36 w-auto sm:h-44" />
        </div>
      </section>

      {/* figures */}
      <div className="grid grid-cols-3 gap-3 sm:gap-4">
        {([[u.today, todayCount, PackageMinus, 'from-amber-400 to-orange-500'], [u.thisMonth, month.length, CalendarDays, 'from-blue-500 to-blue-700'],
          [u.itemsOut, monthLines, Layers, 'from-violet-500 to-purple-700']] as const).map(([label, v, Icon, g]) =>
          <div key={label} className={`rounded-3xl bg-gradient-to-br ${g} p-4 text-white shadow-lg sm:p-5`}>
            <Icon size={24} className="opacity-90" /><div className="mt-3 text-2xl font-semibold tabular-nums sm:text-3xl">{issues.data ? v : '—'}</div>
            <div className="text-xs leading-tight opacity-90 sm:text-sm">{label}</div></div>)}
      </div>

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
        {/* new issue form */}
        <form onSubmit={(e: FormEvent) => { e.preventDefault(); setShown(true) }} className={`${card} space-y-5 p-6`}>
          <h2 className="text-xl font-semibold">{u.newIssue}</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block text-sm font-medium text-slate-600">{t.issues.recipient}<input className={field} placeholder={u.recipientPh} value={recipient} onChange={e => { setShown(false); setRecipient(e.target.value) }} /></label>
            <label className="block text-sm font-medium text-slate-600">{t.issues.reason}<input className={field} placeholder={u.reasonPh} value={reason} onChange={e => { setShown(false); setReason(e.target.value) }} /></label>
          </div>
          <div className="space-y-3">
            {lines.map((l, i) => { const o = find(l.product_id); const qty = Number(l.qty) || 0; const over = !!o && qty > o.available
              const pct = o && o.available > 0 ? Math.min(100, qty / o.available * 100) : 0
              return <div key={i} className={`rounded-2xl border-2 p-4 ${over ? 'border-red-200 bg-red-50/50' : 'border-slate-100'}`}>
                <div className="flex items-start gap-2">
                  <label className="block min-w-0 flex-1 text-sm font-medium text-slate-600">{t.issues.product}
                    <select required className={field} value={l.product_id} onChange={e => set(i, { product_id: e.target.value })}>
                      <option value="">{t.issues.choose}</option>{opts.data?.map(p => <option key={p.id} value={p.id}>{p.sku} — {p.name}</option>)}</select></label>
                  {lines.length > 1 && <button type="button" aria-label={t.remove} onClick={() => setLines(ls => ls.filter((_, j) => j !== i))} className="mt-7 grid size-11 shrink-0 place-items-center rounded-2xl text-red-600 hover:bg-red-50"><Trash2 size={18} /></button>}
                </div>
                <div className="mt-3 flex flex-wrap items-center gap-3">
                  <div className="flex items-center rounded-2xl bg-slate-100">
                    <button type="button" aria-label="−" onClick={() => step(i, -1)} className="grid size-11 place-items-center rounded-2xl hover:bg-slate-200"><Minus size={18} /></button>
                    <input required aria-label={t.issues.qty} type="number" step="any" min="0.001" value={l.qty} onChange={e => set(i, { qty: e.target.value })}
                      className="w-20 bg-transparent text-center text-lg font-semibold tabular-nums focus:outline-none" />
                    <button type="button" aria-label="+" onClick={() => step(i, 1)} className="grid size-11 place-items-center rounded-2xl hover:bg-slate-200"><Plus size={18} /></button>
                  </div>
                  {o && <div className="min-w-40 flex-1">
                    <div className="flex justify-between text-xs text-slate-500"><span>{t.issues.available}</span><span className="font-medium tabular-nums">{fmtQty(o.available)} {o.unit}</span></div>
                    <div className="mt-1 h-2 overflow-hidden rounded-full bg-slate-100"><div className={`h-full rounded-full ${over ? 'bg-red-500' : 'bg-amber-400'}`} style={{ width: `${over ? 100 : pct}%` }} /></div>
                    {over && <p className="mt-1 text-xs font-medium text-red-600">{u.overStock}</p>}
                  </div>}
                </div>
              </div> })}
            <button type="button" onClick={() => setLines(ls => [...ls, { product_id: '', qty: '' }])}
              className="flex w-full items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-slate-200 py-3 text-sm font-medium text-slate-500 hover:border-amber-400 hover:text-amber-700"><Plus size={16} />{t.addMore}</button>
          </div>
          {shown && <p role="status" className="flex gap-2 rounded-2xl bg-amber-50 p-4 text-sm text-amber-900"><Info size={18} className="shrink-0" />{u.previewOnly}</p>}
          <button className={`${pill} ${primary} w-full`}>{t.issues.add}<ArrowRight size={18} /></button>
        </form>

        {/* recent issues */}
        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="text-xl font-semibold">{u.recent}</h2>
            <label className="relative w-full sm:w-64"><Search size={18} className="absolute top-1/2 left-4 -translate-y-1/2 text-slate-400" />
              <input aria-label={u.searchPh} placeholder={u.searchPh} value={q} onChange={e => setQ(e.target.value)} className={`${field} mt-0 pl-11`} /></label></div>
          {issues.isLoading ? <p className="text-slate-500">{t.loading}</p>
            : issues.error ? <p role="alert" className="text-red-600">{(issues.error as Error).message}</p>
            : filtered.length === 0 ? <div className={`${card} p-8 text-center text-slate-500`}><img src={pallet} alt="" className="mx-auto mb-3 h-24 opacity-60" />{list.length ? u.noResults : t.issues.empty}</div>
            : filtered.slice(0, 20).map(i =>
              <article key={i.id} className={`${card} p-5`}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="rounded-full bg-amber-100 px-3 py-1 font-mono text-sm font-semibold text-amber-800">{i.number}</span>
                  <span className="text-sm text-slate-400">{fmtDate(i.created_at)}</span></div>
                {(i.recipient || i.reason) && <p className="mt-3 font-medium">{[i.recipient, i.reason].filter(Boolean).join(' · ')}</p>}
                <div className="mt-3 flex flex-wrap gap-2">{i.lines.map((l, k) =>
                  <span key={k} className="inline-flex items-center gap-2 rounded-xl bg-slate-50 px-3 py-1.5 text-sm ring-1 ring-slate-100">
                    <span className="font-mono text-xs text-slate-400">{l.sku}</span><span className="max-w-48 truncate">{l.name}</span>
                    <span className="font-semibold tabular-nums">{fmtQty(l.qty)} {l.unit}</span>{l.loc && <span className="text-xs text-slate-400">@{l.loc}</span>}</span>)}</div>
                {i.who && <p className="mt-3 flex items-center gap-1.5 text-sm text-slate-500"><User size={14} />{i.who}</p>}
              </article>)}
        </section>
      </div>
    </div>)
}
