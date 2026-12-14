import { useState, type FormEvent } from 'react'
import { supabase } from '../lib/supabase'
import { t } from '../i18n/sr'
import logo from '../assets/brand/logo.png'
import logoDark from '../assets/brand/logo-dark.png'
import { useDark } from '../lib/theme'
export default function Login() {
  const [email, setEmail] = useState(''), [password, setPassword] = useState(''), [err, setErr] = useState(''), [busy, setBusy] = useState(false)
  async function submit(e: FormEvent) {
    e.preventDefault(); setBusy(true); setErr('')
    const { error } = await supabase.auth.signInWithPassword({ email, password })
    if (error) setErr(t.wrongLogin); setBusy(false)
  }
  const dark = useDark()
  const input = 'field mt-1 w-full'
  return (
    <div className="grid min-h-screen place-items-center p-4">
      <form onSubmit={submit} className="card relative w-full max-w-sm space-y-4 overflow-hidden p-6 sm:p-8">
        <div aria-hidden className="absolute -top-20 -right-20 size-56 rounded-full bg-brand-50" />
        <img src={dark ? logoDark : logo} alt={t.company} className="relative mx-auto h-20 w-auto" />
        <h1 className="relative pt-2 text-center text-2xl font-semibold tracking-tight">{t.appName} — {t.signIn}</h1>
        <label className="block text-sm font-medium text-slate-600">{t.email}<input type="email" required autoComplete="username" className={input} value={email} onChange={e => setEmail(e.target.value)} /></label>
        <label className="block text-sm font-medium text-slate-600">{t.password}<input type="password" required autoComplete="current-password" className={input} value={password} onChange={e => setPassword(e.target.value)} /></label>
        {err && <p role="alert" className="text-sm text-red-600">{err}</p>}
        <button disabled={busy} className="btn-primary w-full">{t.signIn}</button>
      </form>
    </div>)
}
