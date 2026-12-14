import type { ReactNode } from 'react'
import { IsoIcon } from './isoIcons'
import forklift from '../assets/illustrations/forklift.png'
import truck from '../assets/illustrations/truck.png'
import pallet from '../assets/illustrations/pallet.png'
import scanner from '../assets/illustrations/scanner.png'

// page title card: title and actions on the left, illustration on the right (photo-style cutout where one exists, else the isometric SVG)
const IMG: Record<string, string> = { products: pallet, receipts: forklift, deliveries: truck, counts: scanner }

export default function PageHeader({ title, art, sub, children }: { title: ReactNode; art: string; sub?: ReactNode; children?: ReactNode }) {
  return <section className="card relative overflow-hidden print:hidden">
    <div aria-hidden className="absolute -top-20 -right-16 size-64 rounded-full bg-brand-50" />
    <div className="relative flex items-center gap-4 p-5 sm:p-6">
      <div className="min-w-0 flex-1">
        <h1 className="text-3xl font-semibold tracking-tight">{title}</h1>
        {sub && <div className="mt-1 text-slate-500">{sub}</div>}
        {children && <div className="mt-4 flex flex-wrap items-center gap-3">{children}</div>}
      </div>
      <span aria-hidden className="hidden h-24 w-32 shrink-0 place-items-center sm:grid sm:h-28 sm:w-36">
        {IMG[art] ? <img src={IMG[art]} alt="" className="max-h-full w-auto object-contain" /> : <IsoIcon name={art} className="max-h-24 w-full" />}</span>
    </div>
  </section>
}
