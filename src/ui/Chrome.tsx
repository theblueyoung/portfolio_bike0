import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useUi } from '../store/journey'
import { go } from '../hooks/useHash'
import { jumpTo } from './nav'
import { openGallery, closeGallery, goContact, leaveFilm, useStory, WALK_LOCK_S } from '../store/story'

const NAV: [string, string, () => void][] = [
  ['home', 'M3 11.5 12 4l9 7.5M6 10v10h12V10M10 20v-6h4v6', () => jumpTo(0.004)],
  ['about', 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8M4.5 20c.8-4 3.8-5.5 7.5-5.5s6.700 1.500 7.500 5.500', () => { leaveFilm(); const u = useUi.getState(); if (!u.started) u.setStarted(true); go('#about') }],
  ['projects', 'M12 2.5c3 2.2 4.5 5.6 4 9.5l-2 3h-4l-2-3c-.5-3.9 1-7.3 4-9.5zM12 8.2v.1M8 12.5 5 16l3.5-.7M16 12.5l3 3.5-3.5-.7M10 17.5 12 21.5l2-4', openGallery],
  ['contact', 'M3 6h18v12H3zM3.500 7 12 13.500 20.500 7', goContact],
]

/** Always-on chrome (from the moment loading ends, intro included): top-centre SCROLL cue + top-right hamburger menu. */
export default function Chrome() {
  const { t } = useTranslation('ui')
  const scrolled = useUi((u) => u.scrolled)
  const [steerCue, setSteerCue] = useState(false) // shown for a few seconds once riding starts, then gone for good
  useEffect(() => { if (!scrolled) return; const a = setTimeout(() => setSteerCue(true), (WALK_LOCK_S + 1) * 1000), b = setTimeout(() => setSteerCue(false), (WALK_LOCK_S + 7) * 1000); return () => { clearTimeout(a); clearTimeout(b) } }, [scrolled])
  const riding = useStory((s) => s.phase === 'ride') // no steer cue over the pass / flight (e.g. direct flight seeks)
  const open = useUi((u) => u.menuOpen)
  const setOpen = useUi((u) => u.setMenuOpen)
  const burger = useRef<HTMLButtonElement>(null)
  const first = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!open) return
    first.current?.focus()
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') { setOpen(false); burger.current?.focus() } }
    const w = (e: WheelEvent) => { if (e.deltaY > 0) setOpen(false) } // owner 12/24: scrolling down to start the ride closes the menu
    window.addEventListener('keydown', k); window.addEventListener('wheel', w, { passive: true })
    return () => { window.removeEventListener('keydown', k); window.removeEventListener('wheel', w) }
  }, [open, setOpen])

  const close = () => setOpen(false)
  return (
    <>
      {!scrolled && (
        <div className="scroll-cue" role="note" aria-label={t('ui:scrollCueLabel')}>
          <span className="mouse" aria-hidden><i /></span>
          <span className="scroll-cue-text">{t('ui:scrollCue')}</span>
        </div>
      )}
      {false && steerCue && riding && <div className="scroll-cue steer-cue" role="note">{t(matchMedia('(hover: none)').matches ? 'ui:steerCueTouch' : 'ui:steerCue')}</div>}
      <button ref={burger} className={'burger' + (open ? ' on' : '')} aria-label={t('ui:menu')} aria-expanded={open} aria-controls="main-menu" onClick={() => setOpen(!open)}>
        <span /><span /><span /><small>{t('ui:menu')}</small>
      </button>
      {open && (
        <nav id="main-menu" className="nm" aria-label={t('ui:menu')} onClick={close}>
          <div className="nm-row" onClick={(e) => e.stopPropagation()}>
            {NAV.map(([k, icon, run], i) => (
              <button key={k} ref={i === 0 ? first : undefined} className="nm-item" onClick={() => { closeGallery(); close(); run() }}>
                <small className="nm-n">0{i + 1}</small>{t(`ui:nav.${k}`)}
              </button>
            ))}
            <button className="nm-item nm-back" aria-label={t('ui:nav.back')} onClick={close}><span aria-hidden>←</span></button>
          </div>
        </nav>
      )}
    </>
  )
}
