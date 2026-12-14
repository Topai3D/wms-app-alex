import { useMemo, useRef, useState, type FormEvent, type MouseEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Pencil, Plus, Trash2, X } from 'lucide-react'
import { supabase, fmtQty } from '../lib/supabase'
import { dbError, useWarehouses } from '../lib/hooks'
import { useAuth } from '../auth'
import PageHeader from '../components/PageHeader'
import { t } from '../i18n/sr'

type Layout = { x: number; y: number; w: number; h: number }
type MLoc = { id: string; code: string; loc_type: string; warehouse_id: string; parent_id: string | null; shelf_no: number | null; slot_no: number | null; layout: Layout | null }
type Bal = { product_id: string; location_id: string; quantity: number; products: { sku: string; name: string; unit: string; min_stock: number } }

const CELL = 40, MAX_W = 60, MAX_H = 40
// fill steps by how much a location holds compared with the fullest one on this map
// theme-aware: values live in index.css (:root and :root.dark)
const FILL = [0, 1, 2, 3].map(i => `var(--map-${i})`), INK = [0, 1, 2, 3].map(i => `var(--map-ink-${i})`)
const level = (qty: number, max: number) => (qty <= 0 ? 0 : qty / max > 0.66 ? 3 : qty / max > 0.33 ? 2 : 1)
const sum = (bs: Bal[]) => bs.reduce((s, b) => s + Number(b.quantity), 0)
const field = 'mt-1 w-full field-sm'

export default function WarehouseMap() {
  const { profile } = useAuth(); const qc = useQueryClient()
  const staff = profile?.role === 'administrator' || profile?.role === 'magacioner'
  const whs = useWarehouses()
  const [wh, setWh] = useState(''); const [sel, setSel] = useState<string | null>(null); const [slot, setSlot] = useState<string | null>(null)
  const [q, setQ] = useState(''); const [edit, setEdit] = useState(false)
  const svg = useRef<SVGSVGElement>(null)
  const cur = wh || whs.data?.[0]?.id || ''
  const pick = (id: string | null) => { setSel(id); setSlot(null) }

  const locs = useQuery({ queryKey: ['map-locations'], queryFn: async () => {
    const { data, error } = await supabase.from('storage_locations').select('id, code, loc_type, warehouse_id, parent_id, shelf_no, slot_no, layout').eq('active', true).order('code'); if (error) throw error
    return data as MLoc[] } })
  const bals = useQuery({ queryKey: ['map-stock'], queryFn: async () => {
    const { data, error } = await supabase.from('stock_balances').select('product_id, location_id, quantity, products(sku, name, unit, min_stock)').gt('quantity', 0); if (error) throw error
    return data as unknown as Bal[] } })
  const changed = () => { qc.invalidateQueries({ queryKey: ['map-locations'] }); qc.invalidateQueries({ queryKey: ['locations'] }) }
  const place = useMutation({
    mutationFn: async (a: { id: string; l: Layout | null }) => {
      const { error } = await supabase.rpc('set_location_layout', a.l ? { p_id: a.id, p_x: a.l.x, p_y: a.l.y, p_w: a.l.w, p_h: a.l.h } : { p_id: a.id, p_x: null, p_y: null }); if (error) throw error },
    onSuccess: changed })
  const rack = useMutation({
    mutationFn: async (a: { code: string; shelves: number; slots: number }) => {
      const { data, error } = await supabase.rpc('set_rack', { p_warehouse: cur, p_code: a.code, p_shelves: a.shelves, p_slots: a.slots }); if (error) throw error
      return data as string },
    onSuccess: id => { changed(); setSel(id) } })
  const unrack = useMutation({
    mutationFn: async (id: string) => { const { error } = await supabase.rpc('remove_rack', { p_id: id }); if (error) throw error },
    onSuccess: () => { changed(); pick(null) } })

  const here = (locs.data ?? []).filter(l => l.warehouse_id === cur)
  // only top-level locations sit on the map; a rack's pallet slots are shown in its front view
  const top = here.filter(l => !l.parent_id)
  const slotsOf = new Map<string, MLoc[]>()
  for (const l of here) if (l.parent_id) slotsOf.set(l.parent_id, [...(slotsOf.get(l.parent_id) ?? []), l])
  const placed = top.filter(l => l.layout), unplaced = top.filter(l => !l.layout)
  const { byLoc, overall } = useMemo(() => {
    const byLoc = new Map<string, Bal[]>(), overall = new Map<string, number>()
    for (const b of bals.data ?? []) { byLoc.set(b.location_id, [...(byLoc.get(b.location_id) ?? []), b]); overall.set(b.product_id, (overall.get(b.product_id) ?? 0) + Number(b.quantity)) }
    return { byLoc, overall }
  }, [bals.data])
  // what a location holds; for a rack, everything on its slots summed per product
  const items = (id: string): Bal[] => {
    const kids = slotsOf.get(id); if (!kids) return byLoc.get(id) ?? []
    const per = new Map<string, Bal>()
    for (const b of kids.flatMap(k => byLoc.get(k.id) ?? [])) { const p = per.get(b.product_id); per.set(b.product_id, p ? { ...p, quantity: Number(p.quantity) + Number(b.quantity) } : b) }
    return [...per.values()] }
  const low = (id: string) => items(id).some(b => (overall.get(b.product_id) ?? 0) < Number(b.products.min_stock))
  const needle = q.trim().toLowerCase()
  const matches = (b: Bal) => `${b.products.sku} ${b.products.name}`.toLowerCase().includes(needle)
  const hit = (id: string) => !needle || items(id).some(matches)
  const max = Math.max(1, ...placed.map(l => sum(items(l.id))))
  const cols = Math.min(MAX_W, Math.max(16, ...placed.map(l => l.layout!.x + l.layout!.w)) + (edit ? 4 : 0))
  const rows = Math.min(MAX_H, Math.max(10, ...placed.map(l => l.layout!.y + l.layout!.h)) + (edit ? 3 : 0))
  const s = top.find(l => l.id === sel)
  const isRack = s?.loc_type === 'rack', rackSlots = s ? slotsOf.get(s.id) ?? [] : []
  const sl = rackSlots.find(l => l.id === slot)
  const shown = sl ? byLoc.get(sl.id) ?? [] : s ? items(s.id) : []
  const size = (k: 'shelf_no' | 'slot_no') => Math.max(1, ...rackSlots.map(l => l[k] ?? 1))

  // edit mode: clicking an empty cell puts the selected location there (keeping its size)
  const onGrid = (e: MouseEvent<SVGRectElement>) => {
    if (!edit || !s || !svg.current) return
    const pt = svg.current.createSVGPoint(); pt.x = e.clientX; pt.y = e.clientY
    const p = pt.matrixTransform(svg.current.getScreenCTM()!.inverse())
    const x = Math.floor(p.x / CELL), y = Math.floor(p.y / CELL)
    place.mutate({ id: s.id, l: { x, y, w: s.layout?.w ?? 1, h: s.layout?.h ?? 1 } })
  }
  const resize = (k: 'w' | 'h', v: number) => { if (s?.layout && v >= 1) place.mutate({ id: s.id, l: { ...s.layout, [k]: v } }) }
  const reset = () => { place.reset(); rack.reset(); unrack.reset() }

  if (whs.isLoading || locs.isLoading) return <p>{t.loading}</p>
  const err = whs.error || locs.error || bals.error
  if (err) return <p role="alert" className="text-red-600">{dbError(err)}</p>
  const mutErr = place.error || rack.error || unrack.error

  return (
    <div className="space-y-4">
      <PageHeader title={t.nav.map} art="map">
        {staff && <button type="button" onClick={() => { setEdit(!edit); reset() }} aria-pressed={edit}
          className={edit ? 'btn-dark' : 'btn-secondary'}>
          {edit ? <X size={16} /> : <Pencil size={16} />}{edit ? t.map.done : t.map.edit}</button>}</PageHeader>
      <div className="grid gap-3 sm:grid-cols-2">
        <select aria-label={t.map.warehouse} value={cur} onChange={e => { setWh(e.target.value); pick(null) }} className="field">
          {whs.data?.map(w => <option key={w.id} value={w.id}>{w.name}</option>)}</select>
        <input type="search" value={q} onChange={e => setQ(e.target.value)} placeholder={t.map.search} aria-label={t.map.search} className="field" />
      </div>
      {edit && <p className="rounded-2xl bg-amber-50 px-4 py-3 text-sm text-amber-900">{s ? `${t.map.placeHint} ${s.code}` : t.map.pickHint}</p>}
      {mutErr && <p role="alert" className="text-sm text-red-600">{dbError(mutErr)}</p>}

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_18rem]">
        <div className="min-w-0 space-y-4">
          <div className="overflow-auto card p-2">
            {placed.length === 0 && !edit ? <p className="p-6 text-center text-slate-500">{staff ? t.map.emptyStaff : t.map.empty}</p> :
            <svg ref={svg} viewBox={`0 0 ${cols * CELL} ${rows * CELL}`} className="h-auto" style={{ width: cols * CELL, maxWidth: 'none', minWidth: '100%' }} role="group" aria-label={t.nav.map}>
              <defs><pattern id="grid" width={CELL} height={CELL} patternUnits="userSpaceOnUse"><path d={`M ${CELL} 0 L 0 0 0 ${CELL}`} fill="none" stroke="var(--map-grid)" strokeWidth="1" /></pattern></defs>
              <rect width={cols * CELL} height={rows * CELL} fill="url(#grid)" onClick={onGrid} className={edit && s ? 'cursor-crosshair' : ''} />
              {placed.map(l => {
                const { x, y, w, h } = l.layout!; const lv = level(sum(items(l.id)), max); const on = sel === l.id; const match = hit(l.id); const r = l.loc_type === 'rack'
                const shelfLines = r ? Math.min(Math.max(1, ...(slotsOf.get(l.id) ?? []).map(k => k.shelf_no ?? 1)), h * 4) : 0
                return <g key={l.id} role="button" tabIndex={0} aria-label={`${r ? `${t.map.rack} ` : ''}${l.code}, ${items(l.id).length} ${t.map.products}`} aria-pressed={on}
                  onClick={() => pick(on ? null : l.id)} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(on ? null : l.id) } }}
                  className="cursor-pointer focus:outline-none" opacity={needle && !match ? 0.25 : 1}>
                  <rect x={x * CELL + 2} y={y * CELL + 2} width={w * CELL - 4} height={h * CELL - 4} rx={r ? 2 : 6} fill={FILL[lv]}
                    stroke={on ? 'var(--map-sel)' : needle && match ? '#f59e0b' : 'var(--map-stroke)'} strokeWidth={on || (needle && match) ? 3 : 1} strokeDasharray={lv === 0 ? '4 3' : undefined} />
                  {/* racks get shelf lines so they read as racks, not bins */}
                  {Array.from({ length: shelfLines - 1 }, (_, i) => {
                    const yy = y * CELL + 2 + ((h * CELL - 4) * (i + 1)) / shelfLines
                    return <line key={i} x1={x * CELL + 4} x2={(x + w) * CELL - 4} y1={yy} y2={yy} stroke={INK[lv]} strokeOpacity="0.25" className="pointer-events-none" /> })}
                  <text x={x * CELL + (w * CELL) / 2} y={y * CELL + (h * CELL) / 2} textAnchor="middle" dominantBaseline="central" fontSize={w * CELL < 70 ? 9 : 11} fill={INK[lv]} className="pointer-events-none select-none font-medium">
                    {l.code.length > w * 7 ? `…${l.code.slice(-(w * 7 - 1))}` : l.code}</text>
                  {low(l.id) && <circle cx={(x + w) * CELL - 9} cy={y * CELL + 9} r="4" fill="#dc2626"><title>{t.products.low}</title></circle>}
                </g> })}
            </svg>}
            <div className="flex flex-wrap gap-4 px-2 pt-2 text-xs text-slate-600">
              {[t.map.lEmpty, t.map.lLow, t.map.lMid, t.map.lHigh].map((label, i) => <span key={i} className="flex items-center gap-1.5">
                <i className="size-3 rounded border border-slate-400" style={{ background: FILL[i], borderStyle: i === 0 ? 'dashed' : 'solid' }} />{label}</span>)}
              <span className="flex items-center gap-1.5"><i className="size-2.5 rounded-full bg-red-600" />{t.map.lMin}</span></div>
          </div>

          {s && isRack && rackSlots.length > 0 && <RackView code={s.code} slots={rackSlots} byLoc={byLoc} needle={needle} matches={matches} sel={slot} onSel={id => setSlot(slot === id ? null : id)} />}
        </div>

        <aside className="space-y-3">
          {s ? <div className="card p-4">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                {isRack && <p className="text-xs uppercase tracking-wide text-slate-500">{t.map.rack} · {size('shelf_no')} × {size('slot_no')} {t.map.slotsShort}</p>}
                <h2 className="font-mono text-lg font-semibold">{sl ? sl.code : s.code}</h2>
                {sl && <p className="text-sm text-slate-600">{t.map.shelf} {sl.shelf_no} · {t.map.slot} {sl.slot_no}</p>}</div>
              <button type="button" aria-label={t.close} onClick={() => sl ? setSlot(null) : pick(null)} className="text-slate-400 hover:text-slate-900"><X size={18} /></button></div>
            {edit && !sl && s.layout && <div className="mt-3 space-y-2">
              <div className="grid grid-cols-2 gap-2">
                {(['w', 'h'] as const).map(k => <label key={k} className="block text-sm">{k === 'w' ? t.map.width : t.map.height}
                  <input type="number" min={1} max={20} value={s.layout![k]} onChange={e => resize(k, Number(e.target.value))} className={field} /></label>)}</div>
              <button type="button" disabled={place.isPending} onClick={() => { place.mutate({ id: s.id, l: null }); pick(null) }} className="text-sm text-red-700 underline">{t.map.remove}</button></div>}
            {edit && !sl && isRack && <div className="mt-4 space-y-2 border-t border-slate-100 pt-3">
              <RackForm key={s.id} shelves={size('shelf_no')} slots={size('slot_no')} busy={rack.isPending} submit={t.map.saveRack}
                onSave={(shelves, slots) => rack.mutate({ code: s.code, shelves, slots })} />
              <button type="button" disabled={unrack.isPending} onClick={() => { if (window.confirm(`${t.map.confirmRemoveRack} „${s.code}“?`)) unrack.mutate(s.id) }}
                className="flex items-center gap-1 text-sm text-red-700 underline"><Trash2 size={14} />{t.map.removeRack}</button></div>}
            <ul className="mt-3 divide-y divide-slate-100">
              {shown.length === 0 ? <li className="py-2 text-sm text-slate-500">{t.map.noStock}</li>
                : shown.map(b => <li key={b.product_id} className={`flex justify-between gap-3 py-2 ${needle && !matches(b) ? 'opacity-50' : ''}`}>
                  <span className="min-w-0"><span className="block truncate">{b.products.name}</span><span className="font-mono text-xs text-slate-500">{b.products.sku}</span></span>
                  <span className="shrink-0 font-medium tabular-nums">{fmtQty(Number(b.quantity))} {b.products.unit}</span></li>)}</ul>
            {isRack && !sl && <p className="mt-2 text-xs text-slate-500">{t.map.slotHint}</p>}
          </div> : !edit && <p className="rounded-2xl border-2 border-dashed border-slate-200 p-4 text-sm text-slate-500">{t.map.clickHint}</p>}

          {edit && <div className="card p-4">
            <h2 className="font-medium">{t.map.newRack}</h2>
            <p className="mt-1 text-xs text-slate-500">{t.map.rackHint}</p>
            <div className="mt-2"><RackForm withCode shelves={4} slots={3} busy={rack.isPending} submit={t.map.createRack} onSave={(shelves, slots, code) => rack.mutate({ code: code!, shelves, slots })} /></div>
          </div>}

          {edit && <div className="card p-4">
            <h2 className="font-medium">{t.map.unplaced} ({unplaced.length})</h2>
            {unplaced.length === 0 ? <p className="mt-2 text-sm text-slate-500">{t.map.allPlaced}</p> :
              <ul className="mt-2 flex flex-wrap gap-2">{unplaced.map(l => <li key={l.id}>
                <button type="button" aria-pressed={sel === l.id} onClick={() => pick(sel === l.id ? null : l.id)}
                  className={`rounded-xl px-2.5 py-1 font-mono text-sm ring-1 ${sel === l.id ? 'bg-slate-900 text-surface ring-slate-900' : 'bg-surface ring-slate-200 hover:ring-brand-400'}`}>{l.code}</button></li>)}</ul>}
          </div>}
        </aside>
      </div>
    </div>)
}

// front view of one rack: shelves top to bottom (shelf 1 is the floor), pallet slots left to right
function RackView({ code, slots, byLoc, needle, matches, sel, onSel }: {
  code: string; slots: MLoc[]; byLoc: Map<string, Bal[]>; needle: string; matches: (b: Bal) => boolean; sel: string | null; onSel: (id: string) => void }) {
  const shelves = Math.max(...slots.map(l => l.shelf_no ?? 1)), n = Math.max(...slots.map(l => l.slot_no ?? 1))
  const at = new Map(slots.map(l => [`${l.shelf_no}-${l.slot_no}`, l]))
  const max = Math.max(1, ...slots.map(l => sum(byLoc.get(l.id) ?? [])))
  return (
    <section className="card p-3" aria-label={`${t.map.frontView} ${code}`}>
      <h2 className="mb-2 font-medium">{t.map.frontView} <span className="font-mono">{code}</span></h2>
      <div className="overflow-x-auto">
        <div className="grid min-w-max gap-1.5" style={{ gridTemplateColumns: `auto repeat(${n}, minmax(7.5rem, 1fr))` }}>
          {Array.from({ length: shelves }, (_, i) => shelves - i).map(sh => [
            <div key={`h${sh}`} className="flex items-center pr-2 text-xs font-medium whitespace-nowrap text-slate-500">{t.map.shelf} {sh}</div>,
            ...Array.from({ length: n }, (_, j) => {
              const l = at.get(`${sh}-${j + 1}`)
              if (!l) return <div key={`${sh}-${j}`} />
              const bs = byLoc.get(l.id) ?? [], lv = level(sum(bs), max), on = sel === l.id, match = needle !== '' && bs.some(matches)
              return <button key={l.id} type="button" aria-pressed={on} onClick={() => onSel(l.id)} title={l.code}
                className={`min-h-16 rounded-lg border p-1.5 text-left text-xs ${lv === 0 ? 'border-dashed' : ''} ${on ? 'ring-2 ring-slate-900' : match ? 'ring-2 ring-amber-500' : ''} ${needle && !match ? 'opacity-40' : ''}`}
                style={{ background: FILL[lv], color: INK[lv], borderColor: 'var(--map-stroke)' }}>
                <span className="block font-mono opacity-75">{l.code}</span>
                {bs.length === 0 ? <span className="block opacity-60">{t.map.lEmpty}</span> : <>
                  <span className="block truncate font-medium">{bs[0].products.name}</span>
                  <span className="block tabular-nums">{fmtQty(Number(bs[0].quantity))} {bs[0].products.unit}{bs.length > 1 && ` · ${t.map.more} ${bs.length - 1}`}</span></>}
              </button> })])}
          <div />
          {Array.from({ length: n }, (_, j) => <div key={`f${j}`} className="text-center text-xs text-slate-500">{t.map.slot} {j + 1}</div>)}
        </div>
      </div>
    </section>)
}

function RackForm({ withCode, shelves, slots, busy, submit, onSave }: {
  withCode?: boolean; shelves: number; slots: number; busy: boolean; submit: string; onSave: (shelves: number, slots: number, code?: string) => void }) {
  const [code, setCode] = useState(''); const [sh, setSh] = useState(shelves); const [sl, setSl] = useState(slots)
  const save = (e: FormEvent) => { e.preventDefault(); onSave(sh, sl, withCode ? code.trim() : undefined); if (withCode) setCode('') }
  return (
    <form onSubmit={save} className="space-y-2">
      {withCode && <label className="block text-sm font-medium text-slate-600">{t.map.rackCode}
        <input required value={code} onChange={e => setCode(e.target.value)} placeholder={t.map.rackCodePh} className={`${field} font-mono`} /></label>}
      <div className="grid grid-cols-2 gap-2">
        <label className="block text-sm font-medium text-slate-600">{t.map.shelves}<input type="number" required min={1} max={20} value={sh} onChange={e => setSh(Number(e.target.value))} className={field} /></label>
        <label className="block text-sm font-medium text-slate-600">{t.map.slotsPerShelf}<input type="number" required min={1} max={50} value={sl} onChange={e => setSl(Number(e.target.value))} className={field} /></label></div>
      <button disabled={busy} className="btn-dark text-sm">{withCode && <Plus size={14} />}{submit}</button>
    </form>)
}
