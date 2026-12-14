import { useEffect, useRef, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Download, Printer } from 'lucide-react'
import { supabase, fmtQty } from '../lib/supabase'
import { dbError, fmtDate, useCompany } from '../lib/hooks'
import { useAuth } from '../auth'
import { t } from '../i18n/sr'
import Modal from './Modal'
import { makePdfBlob } from '../lib/deliveryPdf'
import { DNBadge, toPdfDoc, type DN } from './dnCommon'

const Meta = ({ label, value }: { label: string; value: string }) => <div><dt className="text-sm text-slate-500">{label}</dt><dd className="break-words text-lg">{value}</dd></div>
const btn = 'btn'

export default function DeliveryModal({ note, onClose }: { note: DN; onClose: () => void }) {
  const { profile } = useAuth(); const qc = useQueryClient()
  const staff = profile?.role === 'administrator' || profile?.role === 'magacioner'
  const myDriver = profile?.role === 'vozac' && note.driver_id === profile.id
  const [text, setText] = useState('')
  const company = useCompany()
  const [pdfUrl, setPdfUrl] = useState<string | null>(null); const [pdfErr, setPdfErr] = useState(''); const [pdfBlob, setPdfBlob] = useState<Blob | null>(null)
  const [showPdf, setShowPdf] = useState(false)

  // the note object is replaced on every background refetch; only regenerate the PDF when its content really changes
  const noteKey = JSON.stringify(note)
  const noteRef = useRef(note); noteRef.current = note
  useEffect(() => {
    if (!showPdf) return
    let url = ''; let alive = true; setPdfErr(''); setPdfUrl(null)
    makePdfBlob(toPdfDoc(noteRef.current), company).then(b => { if (!alive) return; url = URL.createObjectURL(b); setPdfBlob(b); setPdfUrl(url) }).catch(e => alive && setPdfErr(String(e?.message ?? e)))
    return () => { alive = false; if (url) URL.revokeObjectURL(url) }
  }, [showPdf, noteKey, company])

  const run = useMutation({
    mutationFn: async (status: string) => { const { error } = await supabase.rpc('set_delivery_status', { p_id: note.id, p_status: status, p_notes: text }); if (error) throw error },
    onSuccess: () => { qc.invalidateQueries(); setText('') } })

  const download = () => { if (!pdfBlob) return; const a = document.createElement('a'); a.href = URL.createObjectURL(pdfBlob); a.download = `${note.number}.pdf`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000) }
  const print = () => { const w = (document.getElementById('dn-pdf') as HTMLIFrameElement | null)?.contentWindow; w?.focus(); w?.print() }

  const s = note.status
  // delivery is confirmed by the assigned driver or the administrator; magacioner can only close notes that have no driver
  const staffDeliver: [string, string, string][] = note.driver_id && profile?.role !== 'administrator' ? [] : [['delivered', t.dn.deliver, 'bg-brand-600 text-white hover:bg-brand-700']]
  const staffActions: [string, string, string][] = !staff ? [] : s === 'draft' ? [['ready', t.dn.markReady, 'bg-brand-600 text-white hover:bg-brand-700']]
    : s === 'ready' ? [['collected', t.dn.collect, 'bg-brand-600 text-white hover:bg-brand-700']]
    : s === 'collected' ? [['in_transit', t.dn.inTransit, 'bg-surface ring-2 ring-inset ring-slate-200 hover:bg-slate-50'], ...staffDeliver]
    : s === 'in_transit' ? staffDeliver : []
  const driverActions: [string, string, string][] = !myDriver ? [] : s === 'ready' ? [['collected', t.dn.collect, 'bg-brand-600 text-white hover:bg-brand-700']]
    : s === 'collected' ? [['in_transit', t.dn.inTransit, 'bg-surface ring-2 ring-inset ring-slate-200 hover:bg-slate-50'], ['delivered', t.dn.deliver, 'bg-brand-600 text-white hover:bg-brand-700']]
    : s === 'in_transit' ? [['delivered', t.dn.deliver, 'bg-brand-600 text-white hover:bg-brand-700']] : []
  const actions = staff ? staffActions : driverActions
  const canCancel = staff && !['delivered', 'cancelled'].includes(s)
  const link = [note.requisitions?.number, note.outgoing_transactions?.number].filter(Boolean).join(' · ')

  return (
    <Modal title={note.number} onClose={onClose} wide>
      <div className="mb-4"><DNBadge status={s} /></div>
      <dl className="mb-5 grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-3">
        <Meta label={t.detail.date} value={fmtDate(note.created_at)} />
        <Meta label={t.dn.recipient} value={note.recipient} />
        <Meta label={t.dn.driver} value={note.driver_name ?? '—'} />
        <Meta label={t.dn.vehicle} value={note.vehicle_reg ?? '—'} />
        <Meta label={t.dn.preparedBy} value={note.prepared_by_name ?? '—'} />
        {note.collected_at && <Meta label={t.dn.collectedAt} value={fmtDate(note.collected_at)} />}
        {link && <Meta label={t.dn.sourceLine} value={link} />}
        {note.notes && <div className="col-span-full"><Meta label={t.dn.notes} value={note.notes} /></div>}
        {note.driver_note && <div className="col-span-full"><Meta label={t.dn.driverNote} value={note.driver_note} /></div>}
      </dl>
      <h3 className="mb-1 font-medium">{t.dn.items} ({note.delivery_note_items.length})</h3>
      <div className="overflow-x-auto rounded-2xl ring-1 ring-slate-200"><table className="w-full text-lg"><tbody>{note.delivery_note_items.map((i, k) => (
        <tr key={k} className="border-t border-slate-100 first:border-0"><td className="px-3 py-2 font-mono">{i.products.sku}</td><td className="px-3 py-2">{i.products.name}</td>
          <td className="whitespace-nowrap px-3 py-2 text-right font-medium">{fmtQty(Number(i.quantity))} {i.products.unit}</td></tr>))}</tbody></table></div>

      <div className="mt-5 space-y-3">
        {run.error && <p role="alert" className="text-sm text-red-600">{dbError(run.error)}</p>}
        {actions.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            <input value={text} onChange={e => setText(e.target.value)} placeholder={t.dn.driverHint} aria-label={t.dn.driverHint} className="min-w-0 flex-1 field" />
            {actions.map(([st, label, cls]) => <button key={st} disabled={run.isPending} onClick={() => run.mutate(st)} className={`${btn} ${cls}`}>{label}</button>)}
          </div>)}
        <div className="flex flex-wrap items-center gap-2">
          {!showPdf ? <button onClick={() => setShowPdf(true)} className={`${btn} border border-slate-300 hover:bg-slate-50`}>{t.dn.preview} {t.dn.pdf}</button> : (
            <>
              <button disabled={!pdfBlob} onClick={download} className={`${btn} flex items-center gap-1 border border-slate-300 hover:bg-slate-50`}><Download size={16} />{t.dn.download}</button>
              <button disabled={!pdfUrl} onClick={print} className={`${btn} flex items-center gap-1 border border-slate-300 hover:bg-slate-50`}><Printer size={16} />{t.dn.print}</button>
            </>)}
          {canCancel && <button disabled={run.isPending} className="ml-auto text-sm text-red-700 underline" onClick={() => { if (window.confirm(t.dn.confirmCancel)) run.mutate('cancelled') }}>{t.dn.cancel}</button>}
        </div>
        {showPdf && (pdfErr ? <p role="alert" className="text-sm text-red-600">{pdfErr}</p>
          : !pdfUrl ? <p>{t.dn.loadingPdf}</p> : <iframe id="dn-pdf" title={`${t.dn.pdf} ${note.number}`} src={pdfUrl} className="h-[70vh] w-full rounded-2xl ring-1 ring-slate-200" />)}
      </div>
    </Modal>)
}
