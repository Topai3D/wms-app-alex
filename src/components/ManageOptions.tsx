import { useState, type FormEvent } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Plus, Trash2 } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { dbError, useLocations, useNames, useWarehouses, type NameKey, type NameTable } from '../lib/hooks'
import { t } from '../i18n/sr'
import Modal from './Modal'

type Tab = 'manufacturers' | 'categories' | 'warehouses' | 'locations'
const cell = 'field'
const addBtn = 'btn-primary'

function useRun() {
  const qc = useQueryClient(); const [err, setErr] = useState('')
  async function run(fn: () => PromiseLike<{ error: unknown }>, keys: string[]) {
    setErr(''); const { error } = await fn()
    if (error) { setErr(dbError(error)); return false }
    await Promise.all(keys.map(k => qc.invalidateQueries({ queryKey: [k] }))); return true
  }
  return { err, run }
}
const Del = ({ onClick }: { onClick: () => void }) => <button type="button" aria-label={t.opts.delete} onClick={onClick} className="p-2 text-red-600 hover:bg-red-50"><Trash2 size={16} /></button>
const Err = ({ msg }: { msg: string }) => (msg ? <p role="alert" className="text-sm text-red-600">{msg}</p> : null)

function NameList({ table, qk }: { table: NameTable; qk: NameKey }) {
  const { err, run } = useRun(); const list = useNames(table, qk); const [name, setName] = useState('')
  const keys = [qk, 'products']
  async function add(e: FormEvent) { e.preventDefault(); const n = name.trim(); if (n && (await run(() => supabase.from(table).insert({ name: n }), keys))) setName('') }
  return (
    <div className="space-y-3">
      <ul className="space-y-2">
        {list.data?.length === 0 && <li className="text-slate-500">{t.opts.emptyList}</li>}
        {list.data?.map(o => (
          <li key={`${o.id}-${o.name}`} className="flex gap-2">
            <input aria-label={t.opts.name} defaultValue={o.name} className={`${cell} flex-1`}
              onBlur={async e => { const el = e.target; const v = el.value.trim()
                if (!v) el.value = o.name
                else if (v !== o.name && !(await run(() => supabase.from(table).update({ name: v }).eq('id', o.id), keys))) el.value = o.name }} />
            <Del onClick={() => { if (window.confirm(`${t.opts.confirmDelete} „${o.name}“?`)) run(() => supabase.from(table).delete().eq('id', o.id), keys) }} />
          </li>))}
      </ul>
      <form onSubmit={add} className="flex gap-2">
        <input required aria-label={t.opts.name} placeholder={t.opts.name} value={name} onChange={e => setName(e.target.value)} className={`${cell} flex-1`} />
        <button className={addBtn}><Plus size={16} />{t.opts.add}</button></form>
      <Err msg={err} />
    </div>)
}

function WarehouseList() {
  const { err, run } = useRun(); const list = useWarehouses(); const [code, setCode] = useState(''); const [name, setName] = useState('')
  const keys = ['warehouses', 'locations', 'products']
  async function add(e: FormEvent) {
    e.preventDefault()
    if (await run(() => supabase.from('warehouses').insert({ code: code.trim().toUpperCase(), name: name.trim() }), keys)) { setCode(''); setName('') } }
  return (
    <div className="space-y-3">
      <ul className="space-y-2">
        {list.data?.length === 0 && <li className="text-slate-500">{t.opts.emptyList}</li>}
        {list.data?.map(w => (
          <li key={`${w.id}-${w.name}`} className="flex items-center gap-2">
            <span className="w-24 shrink-0 font-mono">{w.code}</span>
            <input aria-label={t.opts.name} defaultValue={w.name} className={`${cell} flex-1`}
              onBlur={async e => { const el = e.target; const v = el.value.trim()
                if (!v) el.value = w.name
                else if (v !== w.name && !(await run(() => supabase.from('warehouses').update({ name: v }).eq('id', w.id), keys))) el.value = w.name }} />
            <Del onClick={() => { if (window.confirm(`${t.opts.confirmDelete} „${w.name}“?`)) run(() => supabase.from('warehouses').delete().eq('id', w.id), keys) }} />
          </li>))}
      </ul>
      <form onSubmit={add} className="flex flex-wrap gap-2">
        <input required aria-label={t.opts.code} placeholder={`${t.opts.code} (MAG2)`} value={code} onChange={e => setCode(e.target.value)} className={`${cell} w-32`} />
        <input required aria-label={t.opts.name} placeholder={t.opts.name} value={name} onChange={e => setName(e.target.value)} className={`${cell} min-w-0 flex-1`} />
        <button className={addBtn}><Plus size={16} />{t.opts.add}</button></form>
      <Err msg={err} />
    </div>)
}

function LocationList() {
  const { err, run } = useRun(); const whs = useWarehouses(); const locs = useLocations()
  const [wh, setWh] = useState(''); const [code, setCode] = useState('')
  const cur = wh || whs.data?.[0]?.id || ''
  const rows = (locs.data ?? []).filter(l => l.warehouse_id === cur)
  const keys = ['locations', 'products']
  if (whs.data && whs.data.length === 0) return <p className="text-slate-500">{t.opts.noWarehouses}</p>
  async function add(e: FormEvent) {
    e.preventDefault()
    if (await run(() => supabase.from('storage_locations').insert({ warehouse_id: cur, code: code.trim(), loc_type: 'bin' }), keys)) setCode('') }
  return (
    <div className="space-y-3">
      <label className="block text-sm font-medium text-slate-600">{t.opts.warehouse}
        <select value={cur} onChange={e => setWh(e.target.value)} className={`${cell} mt-1 w-full`}>{whs.data?.map(w => <option key={w.id} value={w.id}>{w.code} — {w.name}</option>)}</select></label>
      <ul className="space-y-2">
        {rows.length === 0 && <li className="text-slate-500">{t.opts.emptyList}</li>}
        {rows.map(l => (
          <li key={`${l.id}-${l.code}`} className="flex gap-2">
            <input aria-label={t.opts.code} defaultValue={l.code} className={`${cell} flex-1 font-mono`}
              onBlur={async e => { const el = e.target; const v = el.value.trim()
                if (!v) el.value = l.code
                else if (v !== l.code && !(await run(() => supabase.from('storage_locations').update({ code: v }).eq('id', l.id), keys))) el.value = l.code }} />
            <Del onClick={() => { if (window.confirm(`${t.opts.confirmDelete} „${l.code}“?`)) run(() => supabase.from('storage_locations').delete().eq('id', l.id), keys) }} />
          </li>))}
      </ul>
      <form onSubmit={add} className="flex gap-2">
        <input required aria-label={t.opts.code} placeholder={`${t.opts.code} (MAG1-A-01-01-01)`} value={code} onChange={e => setCode(e.target.value)} className={`${cell} flex-1 font-mono`} />
        <button className={addBtn}><Plus size={16} />{t.opts.add}</button></form>
      <Err msg={err} />
    </div>)
}

export default function ManageOptions({ onClose, start = 'manufacturers' }: { onClose: () => void; start?: Tab }) {
  const [tab, setTab] = useState<Tab>(start)
  const tabs: Tab[] = ['manufacturers', 'categories', 'warehouses', 'locations']
  return (
    <Modal title={t.opts.manageTitle} onClose={onClose}>
      <div role="tablist" className="mb-4 flex w-fit max-w-full flex-wrap gap-1 rounded-2xl bg-surface p-1 shadow-sm ring-1 ring-slate-100">
        {tabs.map(k => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)}
            className={`rounded-xl px-3 py-2 font-medium transition text-sm ${tab === k ? 'bg-brand-600 text-white' : 'text-slate-500 hover:text-slate-900'}`}>{t.opts.tabs[k]}</button>))}
      </div>
      {tab === 'manufacturers' && <NameList table="manufacturers" qk="manufacturers" />}
      {tab === 'categories' && <NameList table="product_categories" qk="categories" />}
      {tab === 'warehouses' && <WarehouseList />}
      {tab === 'locations' && <LocationList />}
    </Modal>)
}
