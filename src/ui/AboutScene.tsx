import { useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { clearHash, go, replace } from '../hooks/useHash'
import { useDialogFocus } from '../hooks/useDialogFocus'
import { pointer } from '../store/pointer'
import { useUi } from '../store/journey'
import { replayWalk } from '../store/story'

/** About is a live scene: the camera comes round to the rider (scene/Rig) and this panel tilts with the mouse. */
export default function AboutScene() {
  const { t } = useTranslation(['content', 'ui'])
  const dlg = useDialogFocus<HTMLDivElement>(true, '#about')
  const card = useRef<HTMLElement>(null)
  useEffect(() => {
    const armed = performance.now() + 700
    const seen = () => useUi.getState().setAboutSeen() // the wheel flick that opened About must not close it
    let ty = 0
    const leave = () => { if (performance.now() < armed) return; replayWalk(); clearHash() } // scroll on = About leaves, the ride resumes
    const k = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.repeat) clearHash()
      else if (['ArrowDown', 'PageDown'].includes(e.key) || (e.key === ' ' && !(e.target as HTMLElement | null)?.closest?.('button, a'))) { e.preventDefault(); leave() }
    }
    const w = (e: WheelEvent) => { if (e.deltaY > 8) leave() }
    const ts = (e: TouchEvent) => { ty = e.touches[0].clientY }
    const tm = (e: TouchEvent) => { if (ty - e.touches[0].clientY > 56) leave() }
    window.addEventListener('keydown', k); window.addEventListener('wheel', w, { passive: true })
    window.addEventListener('touchstart', ts, { passive: true }); window.addEventListener('touchmove', tm, { passive: true })
    let raf = 0, x = 0, y = 0
    const loop = () => {
      const on = !useUi.getState().reduced
      x += ((on ? pointer.x : 0) - x) * 0.08; y += ((on ? pointer.y : 0) - y) * 0.08
      if (card.current) card.current.style.transform = `perspective(1100px) rotateY(${9 + x * 9}deg) rotateX(${y * 7}deg) translate3d(${x * 10}px, ${-y * 8}px, 0)`
      raf = requestAnimationFrame(loop)
    }
    raf = requestAnimationFrame(loop)
    return () => { seen(); window.removeEventListener('keydown', k); window.removeEventListener('wheel', w); window.removeEventListener('touchstart', ts); window.removeEventListener('touchmove', tm); cancelAnimationFrame(raf) }
  }, [])
  const facts = t('content:about.facts', { returnObjects: true }) as unknown as { k: string; v: string }[]
  return (
    <div className="about" role="dialog" aria-label={t('content:about.title')} ref={dlg} tabIndex={-1}>
      <article ref={card} className="about-card">
        <h2>{t('content:about.title')}</h2>
        <p className="about-lead">{t('content:about.lead')}</p>
        <p>{t('content:about.body')}</p>
        <dl>{facts.map((f) => <div key={f.k}><dt>{f.k}</dt><dd>{f.v}</dd></div>)}</dl>
        <div className="about-links">
          <button onClick={() => replace('#philosophy')}>{t('content:philosophy.title')}</button>
          <button onClick={() => replace('#skills')}>{t('content:skills.title')}</button>
          <button onClick={() => go('#works')}>{t('ui:works')}</button>
        </div>
      </article>
    </div>
  )
}
