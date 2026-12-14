import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase } from '../../lib/supabase'
import { dbError } from '../../lib/hooks'
import { useAuth, type Role } from '../../auth'
import { t } from '../../i18n/sr'

type U = { id: string; full_name: string; email: string | null; role: Role; active: boolean }
const ROLES: Role[] = ['administrator', 'magacioner', 'majstor', 'vozac']
const cell = 'field-sm'

export default function UsersTab() {
  const { profile } = useAuth(); const qc = useQueryClient()
  const users = useQuery({ queryKey: ['users'], queryFn: async () => {
    const { data, error } = await supabase.from('profiles').select('id, full_name, email, role, active').order('full_name'); if (error) throw error; return data as U[] } })
  const run = useMutation({
    mutationFn: async (fn: () => PromiseLike<{ error: unknown }>) => { const { error } = await fn(); if (error) throw error },
    onSettled: () => qc.invalidateQueries({ queryKey: ['users'] }) })

  return (
    <div className="space-y-4">
      <p className="rounded-2xl bg-brand-50 px-4 py-3 text-sm text-brand-900">{t.set.usersHelp}</p>
      <p className="text-sm text-slate-500">{t.set.roleNote}</p>
      {run.error && <p role="alert" className="text-sm text-red-600">{dbError(run.error)}</p>}
      {users.isLoading ? <p>{t.loading}</p> : users.error ? <p role="alert" className="text-red-600">{(users.error as Error).message}</p> : (
        <div className="card overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-left text-slate-600"><tr>{[t.set.name, t.set.email, t.set.role, t.set.active].map(h => <th key={h} className="whitespace-nowrap px-3 py-2 font-medium">{h}</th>)}</tr></thead>
            <tbody>{users.data?.map(u => {
              const me = u.id === profile?.id
              return (
                <tr key={`${u.id}-${u.full_name}`} className={`border-t border-slate-100 ${u.active ? '' : 'text-slate-400'}`}>
                  <td className="px-3 py-2">
                    <input aria-label={t.set.name} defaultValue={u.full_name} className={`${cell} w-48`}
                      onBlur={e => { const v = e.target.value.trim(); if (!v) e.target.value = u.full_name; else if (v !== u.full_name) run.mutate(() => supabase.rpc('set_user_name', { p_id: u.id, p_name: v })) }} />
                    {me && <span className="ml-2 rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-600">{t.set.you}</span>}</td>
                  <td className="px-3 py-2">{u.email ?? '—'}</td>
                  <td className="px-3 py-2">
                    <select aria-label={t.set.role} value={u.role} disabled={me || run.isPending} title={me ? t.set.ownLocked : undefined} className={cell}
                      onChange={e => { const r = e.target.value as Role
                        if (r === 'administrator' && !window.confirm(`${t.set.confirmAdmin} „${u.full_name}“?`)) return
                        run.mutate(() => supabase.rpc('set_user_role', { p_id: u.id, p_role: r })) }}>
                      {ROLES.map(r => <option key={r} value={r}>{t.roles[r]}</option>)}</select></td>
                  <td className="px-3 py-2">
                    <input type="checkbox" aria-label={`${t.set.active}: ${u.full_name}`} checked={u.active} disabled={me || run.isPending} title={me ? t.set.ownLocked : undefined} className="h-5 w-5"
                      onChange={e => { const a = e.target.checked
                        if (!a && !window.confirm(`${t.set.confirmDeactivate} „${u.full_name}“?`)) return
                        run.mutate(() => supabase.rpc('set_user_active', { p_id: u.id, p_active: a })) }} /></td>
                </tr>) })}</tbody>
          </table>
        </div>)}
    </div>)
}
