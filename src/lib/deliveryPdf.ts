import type { TDocumentDefinitions, Content } from 'pdfmake/interfaces'
import { COMPANY } from '../config'
import logoUrl from '../assets/brand/logo.png'

export type DeliveryDoc = {
  number: string; created_at: string; status: string
  recipient: string; driver_name: string | null; vehicle_reg: string | null
  prepared_by_name: string | null; notes: string | null; driver_note: string | null; collected_at: string | null
  items: { sku: string; name: string; unit: string; qty: number }[]
}

const qty = (n: number) => new Intl.NumberFormat('sr-RS', { maximumFractionDigits: 3 }).format(n)
const day = (s: string) => new Date(s).toLocaleDateString('sr-RS')
const stamp = (s: string) => new Date(s).toLocaleString('sr-RS')

export type Company = { name: string; address: string; taxId: string; phone: string }

export function buildDoc(d: DeliveryDoc, co: Company = COMPANY, logo?: string): TDocumentDefinitions {
  const label = (text: string): Content => ({ text: text.toUpperCase(), fontSize: 8, color: '#64748b', margin: [0, 0, 0, 2] })
  const sign = (title: string, name?: string | null) => ({
    width: '*', stack: [
      { text: ' ', margin: [0, 28, 0, 0] },
      { canvas: [{ type: 'line', x1: 0, y1: 0, x2: 150, y2: 0, lineWidth: 0.7, lineColor: '#334155' }] },
      { text: title, fontSize: 9, margin: [0, 3, 0, 0] },
      { text: name ?? '', fontSize: 8, color: '#64748b' },
    ] } as unknown as Content)
  const watermark = d.status === 'draft' ? 'NACRT' : d.status === 'cancelled' ? 'OTKAZANO' : undefined
  return {
    pageSize: 'A4', pageMargins: [40, 40, 40, 50],
    defaultStyle: { font: 'Roboto', fontSize: 10, color: '#0f172a' },
    ...(watermark ? { watermark: { text: watermark, color: '#94a3b8', opacity: 0.18, bold: true } } : {}),
    content: [
      { columns: [
        { width: '*', stack: [
          ...(logo ? [{ image: logo, width: 130, margin: [0, 0, 0, 8] } as Content] : []),
          { text: co.name, fontSize: 13, bold: true },
          { text: co.address, color: '#475569' },
          ...(co.taxId ? [{ text: `PIB: ${co.taxId}`, color: '#475569' }] : []),
          ...(co.phone ? [{ text: `Tel: ${co.phone}`, color: '#475569' }] : []),
        ] },
        { width: 'auto', alignment: 'right', stack: [
          { text: 'OTPREMNICA', fontSize: 18, bold: true },
          { text: `Broj: ${d.number}`, fontSize: 11, margin: [0, 2, 0, 0] },
          { text: `Datum izdavanja: ${day(d.created_at)}`, color: '#475569' },
        ] },
      ] },
      { canvas: [{ type: 'line', x1: 0, y1: 0, x2: 515, y2: 0, lineWidth: 1, lineColor: '#cbd5e1' }], margin: [0, 12, 0, 12] },
      { columns: [
        { width: '*', stack: [label('Pošiljalac'), { text: co.name, bold: true }, { text: co.address, color: '#475569' }] },
        { width: '*', stack: [label('Primalac / odredište'), { text: d.recipient, bold: true }] },
        { width: '*', stack: [label('Vozač'), { text: d.driver_name ?? '—' }, { text: `Vozilo: ${d.vehicle_reg ?? '—'}`, color: '#475569' }] },
      ], columnGap: 14, margin: [0, 0, 0, 14] },
      { table: { headerRows: 1, widths: [24, 78, '*', 36, 62], body: [
        ['R.br.', 'Šifra', 'Naziv', 'JM', 'Količina'].map((h, i) => ({ text: h, bold: true, fillColor: '#f1f5f9', alignment: i === 4 ? 'right' : 'left' } as Content)),
        ...d.items.map((it, i) => [
          { text: String(i + 1) }, { text: it.sku, font: 'Roboto' }, { text: it.name }, { text: it.unit }, { text: qty(it.qty), alignment: 'right' },
        ] as Content[]),
      ] }, layout: { hLineColor: () => '#cbd5e1', vLineColor: () => '#cbd5e1', hLineWidth: () => 0.5, vLineWidth: () => 0.5,
        paddingTop: () => 4, paddingBottom: () => 4 } },
      { text: `Ukupno stavki: ${d.items.length}`, alignment: 'right', margin: [0, 6, 0, 0], color: '#475569' },
      ...(d.notes ? [{ stack: [label('Napomena'), { text: d.notes }], margin: [0, 12, 0, 0] } as Content] : []),
      ...(d.driver_note ? [{ stack: [label('Napomena vozača'), { text: d.driver_note }], margin: [0, 8, 0, 0] } as Content] : []),
      ...(d.collected_at ? [{ text: `Preuzeto: ${stamp(d.collected_at)}`, margin: [0, 8, 0, 0], color: '#475569' } as Content] : []),
      { columns: [sign('Izdao', d.prepared_by_name), sign('Preuzeo (vozač)', d.driver_name), sign('Primio')], columnGap: 20, margin: [0, 36, 0, 0], unbreakable: true },
    ],
    footer: (page: number, pages: number) => ({ columns: [
      { text: d.number, fontSize: 8, color: '#64748b', margin: [40, 0, 0, 0] },
      { text: `Strana ${page} / ${pages}`, fontSize: 8, color: '#64748b', alignment: 'right', margin: [0, 0, 40, 0] },
    ] }),
  }
}

// pdfmake is large, so it is loaded only when someone actually opens a PDF.
export async function makePdfBlob(d: DeliveryDoc, co: Company = COMPANY): Promise<Blob> {
  const [{ default: pdfMake }, { default: vfs }] = await Promise.all([
    import('pdfmake/build/pdfmake') as Promise<any>,
    import('pdfmake/build/vfs_fonts') as Promise<any>,
  ])
  pdfMake.addVirtualFileSystem(vfs)
  const logo = await toDataUrl(logoUrl).catch(() => undefined) // a missing logo must not block the document
  return new Promise<Blob>((resolve, reject) => {
    try { pdfMake.createPdf(buildDoc(d, co, logo)).getBlob((b: Blob) => resolve(b)) } catch (e) { reject(e) }
  })
}

// pdfmake takes images as data URLs
async function toDataUrl(url: string): Promise<string> {
  const blob = await (await fetch(url)).blob()
  return new Promise((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(r.result as string); r.onerror = () => reject(r.error); r.readAsDataURL(blob) })
}
