import { useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { inspection } from '../hooks/useInput'
import { journey, useUi } from '../store/journey'
import { sydP } from '../scene/path'

/**
 * Seoul → Sydney: a film-style cross-dissolve. Letterbox bars close in, a dark veil under the gate swells while the world
 * changes underneath (sky/fog palettes blend in env.ts), and a thin flight line with the two city names draws across
 * the frame. Driven directly by journey.current (no React re-render per frame), so it also plays in reverse.
 */
export default function Transition() {
  const { t } = useTranslation('ui')
  const root = useRef<HTMLDivElement>(null)
  useEffect(() => {
    let raf = 0
    let opacity = 1, last = performance.now()
    const loop = (now: number) => {
      const target = inspection.active ? 0 : 1
      const dt = Math.min(80, Math.max(0, now - last))
      last = now
      opacity += (target - opacity) * (useUi.getState().reduced ? 1 : 1 - Math.exp(-dt / 100))
      const el = root.current
      if (el) {
        const p = sydP(journey.current)
        const k = Math.sin(Math.PI * p) ** 1.4               // 0 → 1 → 0 across the window
        const veil = Math.max(0, Math.sin(Math.PI * Math.min(1, Math.max(0, (p - 0.22) / 0.56)))) // veil peaks mid-window only
        el.style.opacity = opacity.toFixed(3)
        el.style.setProperty('--k', k.toFixed(3))
        el.style.setProperty('--v', veil.toFixed(3))
        el.style.setProperty('--p', p.toFixed(3))
        document.documentElement.style.setProperty('--syd', k.toFixed(3))      // lets the chapter card fade out under the film bars
        el.style.visibility = p > 0 && p < 1 ? 'visible' : 'hidden'
      }
      raf = requestAnimationFrame(loop)
    }
    raf = requestAnimationFrame(loop)
    return () => { cancelAnimationFrame(raf); document.documentElement.style.removeProperty('--syd') }
  }, [])
  return (
    <div className="syd" ref={root} aria-hidden>
      <div className="syd-veil" />
      <div className="syd-bar top" /><div className="syd-bar bottom" />
      <div className="syd-card">
        <span>{t('transition.from')}</span>
        <div className="syd-line"><i /><b /></div>
        <span>{t('transition.to')}</span>
        <em>{t('transition.note')}</em>
      </div>
    </div>
  )
}
