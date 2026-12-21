import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { CHAPTERS } from '../data/chapters'
import { useUi } from '../store/journey'
import { go } from '../hooks/useHash'
import { SECTION_IDS } from './Sections'
import { jumpTo } from './nav'
import { openGallery, useStory, WALK_LOCK_S } from '../store/story'

const pad = (i: number) => String(i + 1).padStart(2, '0')

/** Always-on chrome (from the moment loading ends, intro included): top-centre SCROLL cue + top-right hamburger menu. */
export default function Chrome() {
  const { t } = useTranslation(['ui', 'chapters', 'content'])
  const chapter = useUi((u) => u.chapter)
  const started = useUi((u) => u.started)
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
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k)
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
        <span /><span /><span />
      </button>
      {open && (
        <div className="menu-scrim" onClick={close}>
          <nav id="main-menu" className="menu" aria-label={t('ui:menuTitle')} onClick={(e) => e.stopPropagation()}>
            <h3>{t('ui:chapters')}</h3>
            <ol>
              {CHAPTERS.map((ch, i) => (
                <li key={ch.id}>
                  <button ref={i === 0 ? first : undefined} className={started && i === chapter ? 'on' : ''} onClick={() => { jumpTo(ch.start + 0.004); close() }}>
                    <b>{pad(i)}</b><span className="mt">{t(`chapters:${ch.id}.title`)}<small>{t(`chapters:${ch.id}.place`)}</small></span>
                  </button>
                </li>
              ))}
            </ol>
            <h3>{t('ui:portfolio')}</h3>
            <div className="menu-links">
              {SECTION_IDS.map((id) => <button key={id} className="ghost" onClick={() => { close(); go('#' + id) }}>{t(`content:${id}.title`)}</button>)}
              <button className="ghost on" onClick={() => { close(); go('#works') }}>{t('ui:works')}</button>
              <button className="ghost" onClick={() => { close(); openGallery() }}>{t('gate:gallery')}</button>
            </div>
          </nav>
        </div>
      )}
    </>
  )
}
