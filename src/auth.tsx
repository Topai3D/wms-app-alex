import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import type { Session } from '@supabase/supabase-js'
import { supabase } from './lib/supabase'
export type Role = 'administrator' | 'magacioner' | 'majstor' | 'vozac'
type Profile = { id: string; full_name: string; role: Role; active: boolean }
type Ctx = { session: Session | null; profile: Profile | null; loading: boolean }
const AuthCtx = createContext<Ctx>({ session: null, profile: null, loading: true })
export const useAuth = () => useContext(AuthCtx)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null)
  const [profile, setProfile] = useState<Profile | null>(null)
  const [loading, setLoading] = useState(true)
  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session))
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => setSession(s))
    return () => sub.subscription.unsubscribe()
  }, [])
  useEffect(() => {
    if (!session) { setProfile(null); setLoading(false); return }
    // Role comes from the DB (RLS-protected), never from client-supplied data.
    supabase.from('profiles').select('id, full_name, role, active').eq('id', session.user.id).maybeSingle()
      .then(({ data }) => { setProfile(data as Profile | null); setLoading(false) })
  }, [session])
  return <AuthCtx.Provider value={{ session, profile, loading }}>{children}</AuthCtx.Provider>
}
