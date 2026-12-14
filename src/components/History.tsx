import { useState } from 'react'
import { t } from '../i18n/sr'
import { fmtQty } from '../lib/supabase'
import { fmtDate } from '../lib/hooks'
import Modal from './Modal'
export type Doc = { id: string; number: string; created_at: string; who?: string; note?: string; lines: { name: string; sku: string; unit: string; qty: number; loc?: string }[] }
export default function History({ docs, empty, noteLabel }: { docs: Doc[]; empty: string; noteLabel: string }) {
  const [sel, setSel] = useState<Doc | null>(null)
  if (!docs.length) return <p className="empty-card">{empty}</p>
  return (
    <>
      <div className="space-y-3">{docs.map(d => (
        <section key={d.id} role="button" tabIndex={0} onClick={() => setSel(d)} onKeyDown={e => e.key === 'Enter' && setSel(d)}
          className="card cursor-pointer overflow-hidden transition hover:-translate-y-0.5 hover:ring-brand-300">
          <header className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-slate-100 px-4 py-2 text-sm">
            <strong className="font-mono">{d.number}</strong><span>{fmtDate(d.created_at)}</span>
            {d.who && <span className="text-slate-500">{t.by}: {d.who}</span>}{d.note && <span className="text-slate-500">{d.note}</span>}</header>
          <div className="overflow-x-auto"><table className="w-full text-sm"><tbody>{d.lines.map((l, i) => (
            <tr key={i} className="border-t border-slate-50 first:border-0"><td className="px-4 py-1.5 font-mono">{l.sku}</td><td className="px-4 py-1.5">{l.name}</td>
              <td className="px-4 py-1.5 text-right whitespace-nowrap">{fmtQty(l.qty)} {l.unit}</td></tr>))}</tbody></table></div>
        </section>))}</div>
      {sel && (
        <Modal title={sel.number} onClose={() => setSel(null)} wide>
          <dl className="mb-5 grid grid-cols-1 gap-x-6 gap-y-3 text-lg sm:grid-cols-3">
            <div><dt className="text-sm text-slate-500">{t.detail.date}</dt><dd>{fmtDate(sel.created_at)}</dd></div>
            <div><dt className="text-sm text-slate-500">{t.by}</dt><dd className="break-words">{sel.who ?? '—'}</dd></div>
            <div><dt className="text-sm text-slate-500">{noteLabel}</dt><dd className="break-words">{sel.note ?? '—'}</dd></div>
          </dl>
          <h3 className="mb-1 font-medium">{t.detail.items} ({sel.lines.length})</h3>
          <div className="overflow-x-auto rounded-2xl ring-1 ring-slate-200"><table className="w-full text-lg"><tbody>{sel.lines.map((l, i) => (
            <tr key={i} className="border-t border-slate-100 first:border-0"><td className="px-3 py-2 font-mono">{l.sku}</td><td className="px-3 py-2">{l.name}</td><td className="px-3 py-2 font-mono text-slate-500">{l.loc ?? ''}</td>
              <td className="px-3 py-2 text-right whitespace-nowrap font-medium">{fmtQty(l.qty)} {l.unit}</td></tr>))}</tbody></table></div>
        </Modal>)}
    </>)
}
