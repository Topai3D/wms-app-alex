import { useState } from 'react'
import { t } from '../i18n/sr'
import UsersTab from '../components/settings/UsersTab'
import CompanyTab from '../components/settings/CompanyTab'
import AuditTab from '../components/settings/AuditTab'
import PrefixesTab from '../components/settings/PrefixesTab'
import AppearanceTab from '../components/settings/AppearanceTab'
import PageHeader from '../components/PageHeader'
import ManageOptions from '../components/ManageOptions'

type Tab = 'users' | 'company' | 'numbers' | 'lists' | 'audit' | 'appearance'
const TABS: Tab[] = ['users', 'company', 'numbers', 'lists', 'audit', 'appearance']

export default function Settings() {
  const [tab, setTab] = useState<Tab>('users'); const [lists, setLists] = useState(false)
  return (
    <div className="space-y-4">
      <PageHeader title={t.nav.settings} art="settings" />
      <div role="tablist" className="flex w-fit max-w-full flex-wrap gap-1 rounded-2xl bg-surface p-1 shadow-sm ring-1 ring-slate-100">
        {TABS.map(k => (
          <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}
            className={`rounded-xl px-4 py-2 font-medium transition ${tab === k ? 'bg-brand-600 text-white' : 'text-slate-500 hover:text-slate-900'}`}>{t.set.tabs[k]}</button>))}
      </div>
      {tab === 'users' && <UsersTab />}
      {tab === 'company' && <CompanyTab />}
      {tab === 'numbers' && <PrefixesTab />}
      {tab === 'lists' && (
        <div className="space-y-3"><p className="text-slate-600">{t.set.listsHelp}</p>
          <button onClick={() => setLists(true)} className="btn-primary">{t.set.openLists}</button></div>)}
      {tab === 'audit' && <AuditTab />}
      {tab === 'appearance' && <AppearanceTab />}
      {lists && <ManageOptions onClose={() => setLists(false)} />}
    </div>)
}
