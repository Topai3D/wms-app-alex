import { useEffect, useRef, type ReactNode } from 'react'
import { X } from 'lucide-react'
import { t } from '../i18n/sr'

// Open modals, topmost last: Esc closes only the one on top (a window can open over another).
const stack: object[] = []
type P = { title: string; onClose: () => void; wide?: boolean; locked?: boolean; children: ReactNode }
export default function Modal({ title, onClose, wide, locked, children }: P) {
  const close = useRef(onClose); close.current = onClose
  useEffect(() => {
    const me = {}; stack.push(me)
    const h = (e: KeyboardEvent) => { if (e.key === 'Escape' && stack[stack.length - 1] === me) close.current() }
    window.addEventListener('keydown', h)
    return () => { window.removeEventListener('keydown', h); stack.splice(stack.indexOf(me), 1) }
  }, [])
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/50 p-4 backdrop-blur-sm" onMouseDown={() => !locked && onClose()}>
      <div role="dialog" aria-modal="true" aria-label={title} onMouseDown={e => e.stopPropagation()}
        className={`max-h-[92vh] w-full overflow-y-auto rounded-3xl bg-surface p-6 shadow-2xl sm:p-8 ${wide ? 'max-w-4xl' : 'max-w-lg'}`}>
        <div className="mb-4 flex items-start justify-between gap-4"><h2 className="text-2xl font-semibold tracking-tight">{title}</h2>
          <button type="button" aria-label={t.close} onClick={onClose} className="grid size-10 shrink-0 place-items-center rounded-full bg-slate-100 transition hover:bg-slate-200"><X size={20} /></button></div>
        {children}
      </div>
    </div>)
}
