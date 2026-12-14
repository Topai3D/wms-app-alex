import { Check, Monitor, Moon, Sun } from 'lucide-react'
import { t } from '../../i18n/sr'
import { setPref, usePref, type ThemePref } from '../../lib/theme'

// fixed colours: each preview shows its own theme, whatever theme is active
const PREVIEW = { light: ['#f8fafc', '#ffffff', '#cbd5e1'], dark: ['#0b1220', '#131c2e', '#3b475c'] }
const OPTIONS = [['light', Sun], ['dark', Moon], ['system', Monitor]] as const

function Mini({ mode }: { mode: 'light' | 'dark' }) {
  const [bg, panel, line] = PREVIEW[mode]
  return <span className="flex h-full flex-1 gap-1.5 p-2" style={{ background: bg }}>
    <span className="w-1/4 rounded-md" style={{ background: panel }} />
    <span className="flex flex-1 flex-col gap-1.5 rounded-md p-1.5" style={{ background: panel }}>
      <span className="h-1.5 w-2/3 rounded-full" style={{ background: line }} /><span className="h-1.5 w-1/2 rounded-full" style={{ background: line }} />
      <span className="mt-auto h-2.5 w-1/3 rounded-full bg-brand-600" /></span>
  </span>
}

export default function AppearanceTab() {
  const pref = usePref()
  const s = t.set.theme
  return <section className="card space-y-4 p-6">
    <div><h2 className="text-lg font-semibold">{s.title}</h2><p className="text-sm text-slate-500">{s.help}</p></div>
    <div role="radiogroup" aria-label={s.title} className="grid gap-4 sm:grid-cols-3">
      {OPTIONS.map(([k, Icon]) => { const on = pref === k
        return <button key={k} type="button" role="radio" aria-checked={on} onClick={() => setPref(k as ThemePref)}
          className={`overflow-hidden rounded-2xl text-left ring-2 transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500 ${on ? 'ring-brand-500' : 'ring-slate-200 hover:ring-slate-300'}`}>
          <span className="flex h-24">{k === 'system' ? <><Mini mode="light" /><Mini mode="dark" /></> : <Mini mode={k} />}</span>
          <span className="flex items-start gap-3 p-4">
            <Icon size={20} aria-hidden className="mt-0.5 shrink-0 text-slate-500" />
            <span className="min-w-0 flex-1"><span className="block font-medium">{s[k]}</span><span className="block text-sm text-slate-500">{s[`${k}Note`]}</span></span>
            <span aria-hidden className={`grid size-6 shrink-0 place-items-center rounded-full ${on ? 'bg-brand-600 text-white' : 'ring-2 ring-slate-200'}`}>{on && <Check size={14} />}</span>
          </span>
        </button> })}
    </div>
  </section>
}
