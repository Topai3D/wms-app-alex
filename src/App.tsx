import { useState } from 'react'
import { BrowserRouter, Routes, Route, NavLink, Navigate } from 'react-router-dom'
import { Menu, X, LogOut, LayoutGrid, Package, PackagePlus, PackageMinus, ArrowLeftRight, ClipboardList, Truck, History, ScanLine, Map, ChartColumn, Settings as SettingsIcon, FlaskConical, Smartphone, type LucideIcon } from 'lucide-react'
import { useAuth, type Role } from './auth'
import { supabase } from './lib/supabase'
import { t } from './i18n/sr'
import logo from './assets/brand/logo.png'
import logoDark from './assets/brand/logo-dark.png'
import { useDark } from './lib/theme'
import Login from './pages/Login'
import Dashboard from './pages/Dashboard'
import Products from './pages/Products'
import Receipts from './pages/Receipts'
import Issues from './pages/Issues'
import Transfers from './pages/Transfers'
import Requisitions from './pages/Requisitions'
import Deliveries from './pages/Deliveries'
import Movements from './pages/Movements'
import Settings from './pages/Settings'
import Reports from './pages/Reports'
import StockCounts from './pages/StockCounts'
import WarehouseMap from './pages/WarehouseMap'
import UiTest from './pages/UiTest'
import MobileTest from './pages/MobileTest'

// UI convenience only — real enforcement is Row Level Security + RPC checks in the database.
const NAV: { path: string; label: string; roles: Role[]; icon: LucideIcon }[] = [
  { path: 'dashboard', icon: LayoutGrid, label: t.nav.dashboard, roles: ['administrator', 'magacioner'] },
  { path: 'products', icon: Package, label: t.nav.products, roles: ['administrator', 'magacioner', 'majstor'] },
  { path: 'receipts', icon: PackagePlus, label: t.nav.receipts, roles: ['administrator', 'magacioner'] },
  { path: 'issues', icon: PackageMinus, label: t.nav.issues, roles: ['administrator', 'magacioner'] },
  { path: 'transfers', icon: ArrowLeftRight, label: t.nav.transfers, roles: ['administrator', 'magacioner'] },
  { path: 'requisitions', icon: ClipboardList, label: t.nav.requisitions, roles: ['administrator', 'magacioner', 'majstor'] },
  { path: 'deliveries', icon: Truck, label: t.nav.deliveries, roles: ['administrator', 'magacioner', 'vozac'] },
  { path: 'movements', icon: History, label: t.nav.movements, roles: ['administrator', 'magacioner'] },
  { path: 'counts', icon: ScanLine, label: t.nav.counts, roles: ['administrator', 'magacioner'] },
  { path: 'map', icon: Map, label: t.nav.map, roles: ['administrator', 'magacioner', 'majstor'] },
  { path: 'reports', icon: ChartColumn, label: t.nav.reports, roles: ['administrator', 'magacioner'] },
  { path: 'settings', icon: SettingsIcon, label: t.nav.settings, roles: ['administrator'] },
  { path: 'ui-test', icon: FlaskConical, label: t.uiTest.nav, roles: ['administrator', 'magacioner'] },
  { path: 'm-test', icon: Smartphone, label: t.mobileTest.nav, roles: ['administrator', 'magacioner', 'majstor', 'vozac'] },
]
const Brand = ({ className }: { className: string }) => <img src={useDark() ? logoDark : logo} alt={t.company} className={`w-auto ${className}`} />
const Placeholder =({ title }: { title: string }) => <div><h1 className="text-xl font-semibold">{title}</h1><p className="mt-2 text-slate-500">{t.inProgress}</p></div>

export default function App() {
  const { session, profile, loading } = useAuth()
  const [open, setOpen] = useState(false)
  if (loading) return <p className="p-6">{t.loading}</p>
  if (!session) return <Login />
  if (!profile || !profile.active) return <div className="p-6"><p role="alert">{t.noProfile}</p><button className="mt-3 underline" onClick={() => supabase.auth.signOut()}>{t.signOut}</button></div>
  const items = NAV.filter(n => n.roles.includes(profile.role))
  return (
    <BrowserRouter>
      <div className="min-h-screen md:flex">
        <header className="sticky top-0 z-40 flex items-center justify-between bg-surface/90 px-4 py-3 shadow-sm backdrop-blur md:hidden print:hidden">
          <Brand className="h-9" /><button aria-label="Meni" aria-expanded={open} onClick={() => setOpen(!open)} className="grid size-10 place-items-center rounded-full bg-slate-100">{open ? <X size={20} /> : <Menu size={20} />}</button></header>
        <aside className={`${open ? 'flex' : 'hidden'} w-full flex-col bg-surface p-4 md:sticky md:top-0 md:flex md:h-screen md:w-64 md:shrink-0 md:overflow-y-auto md:shadow-[4px_0_30px_rgba(15,23,42,0.04)] print:hidden`}>
          <div className="mb-6 hidden px-2 pt-2 md:block"><Brand className="h-14" /><div className="mt-3 text-xs font-semibold tracking-[0.2em] text-ink uppercase">{t.appName}</div></div>
          <nav className="space-y-1">{items.map(n => <NavLink key={n.path} to={n.path} onClick={() => setOpen(false)}
            className={({ isActive }) => `flex items-center gap-3 rounded-2xl px-3 py-2.5 text-sm font-medium transition ${isActive ? 'bg-brand-600 text-white shadow-[0_8px_20px_rgba(4,128,198,0.3)]' : 'text-slate-500 hover:bg-slate-100 hover:text-slate-900'}`}>
            <n.icon size={19} aria-hidden />{n.label}</NavLink>)}</nav>
          <div className="mt-6 flex items-center gap-3 rounded-2xl bg-slate-50 p-3 text-sm md:mt-auto">
            <span aria-hidden className="grid size-10 shrink-0 place-items-center rounded-full bg-brand-100 font-semibold text-brand-700 dark:text-brand-300">{profile.full_name?.charAt(0).toUpperCase()}</span>
            <div className="min-w-0 flex-1"><div className="truncate font-medium">{profile.full_name}</div><div className="text-slate-500">{t.roles[profile.role]}</div></div>
            <button onClick={() => supabase.auth.signOut()} aria-label={t.signOut} title={t.signOut} className="grid size-9 shrink-0 place-items-center rounded-full text-slate-500 hover:bg-surface hover:text-slate-900"><LogOut size={17} /></button></div>
        </aside>
        <main className="min-w-0 flex-1 p-4 md:p-8 print:p-0"><Routes>
          <Route path="/" element={<Navigate to={items[0].path} replace />} />
          {items.some(n => n.path === 'dashboard') && <Route path="dashboard" element={<Dashboard />} />}
          <Route path="products" element={<Products />} />
          {items.some(n => n.path === 'receipts') && <Route path="receipts" element={<Receipts />} />}
          {items.some(n => n.path === 'issues') && <Route path="issues" element={<Issues />} />}
          {items.some(n => n.path === 'transfers') && <Route path="transfers" element={<Transfers />} />}
          {items.some(n => n.path === 'requisitions') && <Route path="requisitions" element={<Requisitions />} />}
          {items.some(n => n.path === 'deliveries') && <Route path="deliveries" element={<Deliveries />} />}
          {items.some(n => n.path === 'movements') && <Route path="movements" element={<Movements />} />}
          {items.some(n => n.path === 'settings') && <Route path="settings" element={<Settings />} />}
          {items.some(n => n.path === 'reports') && <Route path="reports" element={<Reports />} />}
          {items.some(n => n.path === 'counts') && <Route path="counts" element={<StockCounts />} />}
          {items.some(n => n.path === 'map') && <Route path="map" element={<WarehouseMap />} />}
          {items.some(n => n.path === 'ui-test') && <Route path="ui-test" element={<UiTest />} />}
          <Route path="m-test/:screen?" element={<MobileTest nav={NAV.filter(n => !['ui-test', 'm-test'].includes(n.path))} />} />
          {items.filter(n => !['dashboard', 'products', 'receipts', 'issues', 'transfers', 'requisitions', 'deliveries', 'movements', 'settings', 'reports', 'counts', 'map', 'ui-test', 'm-test'].includes(n.path)).map(n => <Route key={n.path} path={n.path} element={<Placeholder title={n.label} />} />)}
        </Routes></main>
      </div>
    </BrowserRouter>)
}
