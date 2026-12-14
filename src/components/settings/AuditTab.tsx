import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { supabase } from '../../lib/supabase'
import { fmtDate } from '../../lib/hooks'
import { t } from '../../i18n/sr'

type A = { id: number; created_at: string; action: string; entity: string | null; entity_id: string | null; details: unknown; user_name: string | null }
const label = (map: Record<string, string>, k: string | null) => (k ? map[k] ?? k : '—')

export default function AuditTab() {
  const [entity, setEntity] = useState('')
  const { data, isLoading, error } = useQuery({ queryKey: ['audit'], queryFn: async () => {
    const { data, error } = await supabase.from('audit_history').select('id, created_at, action, entity, entity_id, details, user_name').order('created_at', { ascending: false }).order('id', { ascending: false }).limit(300)
    if (error) throw error; return data as A[] } })
  const entities = [...new Set((data ?? []).map(a => a.entity).filter(Boolean) as string[])].sort()
  const rows = (data ?? []).filter(a => !entity || a.entity === entity)
  if (isLoading) return <p>{t.loading}</p>
  if (error) return <p role="alert" className="text-red-600">{(error as Error).message}</p>
  return (
    <div className="space-y-3">
      <select aria-label={t.set.allEntities} value={entity} onChange={e => setEntity(e.target.value)} className="w-full max-w-xs field">
        <option value="">{t.set.allEntities}</option>{entities.map(k => <option key={k} value={k}>{label(t.set.entities, k)}</option>)}</select>
      {rows.length === 0 ? <p className="empty-card">{t.set.auditEmpty}</p> : (
        <div className="card overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-left text-slate-600"><tr>{[t.set.auditWhen, t.set.auditWho, t.set.auditWhat, t.set.auditEntity, t.set.auditDetails].map(h => <th key={h} className="whitespace-nowrap px-3 py-2 font-medium">{h}</th>)}</tr></thead>
            <tbody>{rows.map(a => (
              <tr key={a.id} className="border-t border-slate-100 align-top">
                <td className="whitespace-nowrap px-3 py-2">{fmtDate(a.created_at)}</td><td className="px-3 py-2">{a.user_name ?? '—'}</td>
                <td className="px-3 py-2">{label(t.set.actions, a.action)}</td>
                <td className="px-3 py-2">{label(t.set.entities, a.entity)}{a.entity_id && <span className="ml-1 font-mono text-xs text-slate-400">{a.entity_id.slice(0, 8)}</span>}</td>
                <td className="px-3 py-2">{a.details ? <details><summary className="cursor-pointer font-medium text-brand-600 dark:text-brand-300">{t.set.auditDetails}</summary><pre className="mt-1 max-w-md overflow-x-auto whitespace-pre-wrap break-words text-xs text-slate-600">{JSON.stringify(a.details, null, 1)}</pre></details> : '—'}</td>
              </tr>))}</tbody>
          </table>
        </div>)}
      <p className="text-xs text-slate-500">{t.set.auditMore}</p>
    </div>)
}
