import { useState, type ComponentType } from 'react'
import type { LucideIcon } from 'lucide-react'
import { Link, Navigate, useParams } from 'react-router-dom'
import { ArrowLeft, ChevronRight, X, LogOut } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useAuth, type Role } from '../auth'
import { t } from '../i18n/sr'
import { useDark } from '../lib/theme'
import logo from '../assets/brand/logo.png'
import logoDark from '../assets/brand/logo-dark.png'
import { IsoIcon } from '../components/isoIcons'
import forklift from '../assets/illustrations/forklift.png'
import truck from '../assets/illustrations/truck.png'
import pallet from '../assets/illustrations/pallet.png'
import scanner from '../assets/illustrations/scanner.png'
import Dashboard from './Dashboard'
import Products from './Products'
import Receipts from './Receipts'
import Issues from './Issues'
import Transfers from './Transfers'
import Requisitions from './Requisitions'
import Deliveries from './Deliveries'
import Movements from './Movements'
import StockCounts from './StockCounts'
import WarehouseMap from './WarehouseMap'
import Reports from './Reports'
import Settings from './Settings'

// Preview of a phone layout in the same look as the desktop app (brand blue, theme-aware cards): home grid of tiles, each tile opens its screen full-height. Reuses the real pages unchanged.
// img = existing illustration; otherwise an isometric SVG from isoIcons with the same key.
const SCREENS: Record<string, { page: ComponentType; img?: string }> = {
  dashboard: { page: Dashboard },
  products: { page: Products, img: pallet },
  receipts: { page: Receipts, img: forklift },
  issues: { page: Issues },
  transfers: { page: Transfers },
  requisitions: { page: Requisitions },
  deliveries: { page: Deliveries, img: truck },
  movements: { page: Movements },
  counts: { page: StockCounts, img: scanner },
  map: { page: WarehouseMap },
  reports: { page: Reports },
  settings: { page: Settings },
}

const bar = 'relative flex h-16 shrink-0 items-center justify-between px-4'
const iconBtn = 'grid size-10 shrink-0 place-items-center rounded-full bg-slate-100 text-slate-700 transition hover:text-slate-900 active:scale-95'

const ROLES: Role[] = ['administrator', 'magacioner', 'majstor', 'vozac']

export default function MobileTest({ nav }: { nav: { path: string; label: string; roles: Role[]; icon: LucideIcon }[] }) {
  const dark = useDark()
  const { screen } = useParams()
  const { profile } = useAuth()
  const isAdmin = profile?.role === 'administrator'
  // admin can preview the tile set of any role; the opened pages still run with the admin's own rights
  const [viewAs, setViewAs] = useState<Role>(profile?.role ?? 'vozac')
  const role = isAdmin ? viewAs : profile?.role
  const mine = nav.filter(n => profile && n.roles.includes(profile.role))
  const tiles = nav.filter(n => SCREENS[n.path] && role && n.roles.includes(role))
  const current = mine.find(n => n.path === screen && SCREENS[n.path])
  if (screen && !current) return <Navigate to="/m-test" replace />
  const Page = current && SCREENS[current.path].page

  return (
    <div className="fixed inset-0 z-40 bg-slate-200 text-slate-900 print:static">
      <div className="relative mx-auto flex h-full max-w-md flex-col overflow-hidden bg-slate-50 shadow-2xl">
        {current && Page ? <>
          <header className={`${bar} bg-surface/90 shadow-sm backdrop-blur`}>
            <Link to="/m-test" aria-label={t.mobileTest.back} className={iconBtn}><ArrowLeft size={20} /></Link>
            <h1 className="flex min-w-0 items-center gap-2 px-2 text-base font-semibold"><current.icon size={19} aria-hidden className="shrink-0 text-brand-600 dark:text-brand-300" /><span className="truncate">{current.label}</span></h1>
            <span className="size-10" />
          </header>
          <main className="flex-1 overflow-y-auto p-4"><Page /></main>
        </> : <>
          <header className={`${bar} bg-surface/90 shadow-sm backdrop-blur`}>
            <img src={dark ? logoDark : logo} alt={t.company} className="h-9 w-auto" />
            <Link to={`/${mine[0]?.path ?? ''}`} aria-label={t.mobileTest.exit} className={iconBtn}><X size={20} /></Link>
          </header>
          <main className="relative flex-1 space-y-4 overflow-y-auto p-4">
            <section className="card relative overflow-hidden p-5">
              <div aria-hidden className="absolute -top-20 -right-16 size-56 rounded-full bg-brand-50" />
              <div className="relative">
                <h1 className="text-3xl font-semibold tracking-tight">{t.dash.hello}, {profile?.full_name?.split(' ')[0]}</h1>
                <p className="mt-1 text-slate-500">{t.mobileTest.choose}</p>
              </div>
            </section>
            {isAdmin && <div>
              <div className="text-xs font-medium text-slate-500">{t.mobileTest.viewAs}</div>
              <div role="tablist" className="mt-1 flex gap-1 overflow-x-auto rounded-2xl bg-surface p-1 shadow-sm ring-1 ring-slate-100">{ROLES.map(r =>
                <button key={r} role="tab" aria-selected={role === r} onClick={() => setViewAs(r)}
                  className={`shrink-0 rounded-xl px-3 py-1.5 text-xs font-medium transition ${role === r ? 'bg-brand-600 text-white' : 'text-slate-500 hover:text-slate-900'}`}>{t.roles[r]}</button>)}</div>
              {role !== 'administrator' && <p className="mt-2 text-xs text-slate-400">{t.mobileTest.viewAsNote}</p>}
            </div>}
            <nav className="grid grid-cols-2 gap-4">{tiles.map(n => {
              const { img } = SCREENS[n.path]
              return <Link key={n.path} to={`/m-test/${n.path}`} className="card group flex flex-col p-4 transition hover:ring-brand-200 active:scale-95">
                <span className="grid h-24 place-items-center">{img
                  ? <img src={img} alt="" className="max-h-24 w-auto object-contain" />
                  : <IsoIcon name={n.path} className="max-h-20 w-full" />}</span>
                <span className="mt-3 flex items-center justify-between gap-2 text-sm font-semibold leading-tight">
                  <span className="flex min-w-0 items-center gap-2"><n.icon size={17} aria-hidden className="shrink-0 text-brand-600 dark:text-brand-300" />{n.label}</span>
                  <ChevronRight size={16} aria-hidden className="shrink-0 text-slate-400 transition group-hover:text-brand-600" /></span>
              </Link>
            })}</nav>
            {profile && <div className="flex items-center gap-3 rounded-2xl bg-surface p-3 text-sm shadow-sm ring-1 ring-slate-100">
              <span aria-hidden className="grid size-10 shrink-0 place-items-center rounded-full bg-brand-100 font-semibold text-brand-700 dark:text-brand-300">{profile.full_name?.charAt(0).toUpperCase()}</span>
              <div className="min-w-0 flex-1"><div className="truncate font-medium">{profile.full_name}</div><div className="text-slate-500">{t.roles[profile.role]}</div></div>
              <button onClick={() => supabase.auth.signOut()} aria-label={t.signOut} title={t.signOut} className="grid size-9 shrink-0 place-items-center rounded-full text-slate-500 hover:bg-slate-100 hover:text-slate-900"><LogOut size={17} /></button>
            </div>}
          </main>
        </>}
      </div>
    </div>)
}
