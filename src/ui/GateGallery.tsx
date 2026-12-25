import { useEffect, useMemo, useRef, useState, type PointerEvent as RPointerEvent } from 'react'
import { useTranslation } from 'react-i18next'
import i18n, { type Lang } from '../i18n'
import { publishedProjects, type Localized } from '../data/projects'
import './GateGallery.css'

// Own namespace so no other locale file has to change.
i18n.addResourceBundle('en', 'gate', {
  title: 'Selected Works', hint: 'Scroll · drag · ← →', preview: 'Preview', previewNote: 'Case study in progress — layout preview only.',
  open: 'View', back: 'Back to works', sydney: 'Next stop: Sydney', end: 'Next stop: Sydney.', of: '/', gallery: 'Gallery', close: 'Close',
  flightHint: 'Scroll · swipe · drag · ← → to browse', flightGo: 'Press Sydney to fly on', left: 'Turn left', leftAlt: '← · swipe left · or scroll',
}, true, true)
i18n.addResourceBundle('ko', 'gate', {
  title: '선별 작업', hint: '스크롤 · 드래그 · ← →', preview: '미리보기', previewNote: '케이스 스터디 준비 중 — 레이아웃 미리보기입니다.',
  open: '자세히', back: '작업 목록으로', sydney: '다음 정거장: 시드니', end: '다음 정거장은 시드니입니다.', of: '/', gallery: '갤러리', close: '닫기',
  flightHint: '스크롤 · 스와이프 · 드래그 · ← → 로 둘러보기', flightGo: '시드니 버튼을 누르면 계속 날아갑니다', left: '왼쪽으로', leftAlt: '← · 왼쪽 스와이프 · 또는 스크롤',
}, true, true)

const asset = (p: string) => import.meta.env.BASE_URL + p
const KEYS = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', ' ', 'PageUp', 'PageDown', 'Home', 'End'])
const FWD_KEYS = new Set(['ArrowUp', 'PageDown', ' '])
/** in-flight: a wheel quiet gap this long starts a new gesture; only gestures begun after the carousel opened may continue the film */
const GAP_MS = 260, FWD_PX = 48, SWIPE_PX = 56

/** PM-FLIGHT post-bridge hold: minimal localized cue (the gesture itself is read by useInput). */
export function FlightCue() {
  const { t } = useTranslation('gate')
  return (
    <div className="flight-cue" role="status" aria-live="polite">
      <span className="flight-cue-arrow" aria-hidden>←</span>
      <span className="flight-cue-text"><strong>{t('left')}</strong><small>{t('leftAlt')}</small></span>
    </div>
  )
}

/**
 * Poster carousel. Menu mode (`onClose`): close button + Esc, vertical wheel browses.
 * Flight mode (`onContinue`): the film is held first-person in the clouds; horizontal wheel / drag / swipe / ← → browse,
 * click opens the detail; a fresh forward wheel, swipe up or ↓ / PageDown / Space continues the film (never while the detail is open).
 */
export default function GateGallery({ onFinish, onClose, onContinue }: { onFinish: () => void; onClose?: () => void; onContinue?: () => boolean }) {
  const inFlight = !!onContinue
  const root = useRef<HTMLElement>(null)
  const opened = useRef(performance.now())
  // a wheel stream already running at mount stays the old (non-fresh) gesture
  const gesture = useRef({ last: opened.current, t0: 0, x: 0, y: 0, axis: '' as '' | 'x' | 'y', used: false })
  const { t, i18n: inst } = useTranslation('gate')
  const lang = (inst.resolvedLanguage ?? 'en') as Lang
  const list = useMemo(publishedProjects, [])
  const track = useRef<HTMLDivElement>(null)
  const drag = useRef({ on: false, x: 0, left: 0, moved: false, lx: 0, lt: 0, v: 0 })
  const [active, setActive] = useState(0)
  const [openId, setOpenId] = useState<string | null>(null)
  const L = (p: (typeof list)[number]): Localized => p.content[lang] ?? p.content.en
  const project = list.find((p) => p.id === openId)

  // owner 12/25: every sideways move (wheel, arrows, drag release) glides to its target with an exponential ease instead of jumping
  const glideRaf = useRef(0), glideTo = useRef(0)
  const glide = (delta: number, abs = false) => {
    const el = track.current
    if (!el) return
    const max = el.scrollWidth - el.clientWidth
    glideTo.current = Math.max(0, Math.min(max, abs ? delta : (glideRaf.current ? glideTo.current : el.scrollLeft) + delta))
    if (glideRaf.current) return
    let last = performance.now()
    const step = (now: number) => {
      const e = track.current
      if (!e) { glideRaf.current = 0; return }
      const k = 1 - Math.exp(-Math.min(0.05, (now - last) / 1000) * 7.5); last = now
      const diff = glideTo.current - e.scrollLeft
      if (Math.abs(diff) < 0.4) { e.scrollLeft = glideTo.current; glideRaf.current = 0; return }
      e.scrollLeft += diff * k
      glideRaf.current = requestAnimationFrame(step)
    }
    glideRaf.current = requestAnimationFrame(step)
  }
  useEffect(() => () => cancelAnimationFrame(glideRaf.current), [])

  // Wheel → horizontal, and keep the page's journey input from also reacting.
  useEffect(() => {
    const el = track.current
    if (!el || inFlight) return
    const wheel = (e: WheelEvent) => {
      e.stopPropagation()
      if (openId) return
      e.preventDefault()
      glide(Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY)
    }
    el.addEventListener('wheel', wheel, { passive: false })
    return () => el.removeEventListener('wheel', wheel)
  }, [openId, inFlight])

  // Flight mode: one listener on the whole overlay. Per-gesture axis lock: sideways browses, a fresh forward vertical gesture continues.
  // The detail sheet scrolls natively (its wheel never continues the film); inertial tails from before the hold never count.
  useEffect(() => {
    const el = root.current, tr = track.current
    if (!inFlight || !el || !tr) return
    const g = gesture.current // persists across detail open/close, so a detail-scroll tail can never read as a fresh gesture
    const wheel = (e: WheelEvent) => {
      e.stopPropagation()
      const now = performance.now()
      if (now - g.last > GAP_MS) Object.assign(g, { t0: now, x: 0, y: 0, axis: '', used: false })
      g.last = now
      if (openId) return // native detail scroll
      e.preventDefault()
      const k = e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 400 : 1
      const dx = e.deltaX * k, dy = e.deltaY * k
      g.x += dx; g.y += dy
      glide(Math.abs(dx) > Math.abs(dy) ? dx : dy) // owner 12/24: any wheel / pull browses sideways; only the Sydney button flies on
    }
    const tt = { x: 0, y: 0, t0: 0, used: false }
    const ts = (e: TouchEvent) => { const p = e.touches[0]; Object.assign(tt, { x: p.clientX, y: p.clientY, t0: performance.now(), used: false }) }
    const tm = (e: TouchEvent) => {
      if (openId || tt.used) return
      const p = e.touches[0], dx = p.clientX - tt.x, dy = p.clientY - tt.y
    }
    el.addEventListener('wheel', wheel, { passive: false })
    el.addEventListener('touchstart', ts, { passive: true })
    el.addEventListener('touchmove', tm, { passive: true })
    return () => { el.removeEventListener('wheel', wheel); el.removeEventListener('touchstart', ts); el.removeEventListener('touchmove', tm) }
  }, [openId, inFlight, onContinue])

  // Keyboard: arrows move one card, Esc leaves the detail view. Captured so the journey keys stay quiet.
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { if (openId) { e.stopPropagation(); setOpenId(null) } else if (onClose) { e.stopPropagation(); onClose() } return }
      if (!KEYS.has(e.key)) return
      e.stopPropagation()
      const el = track.current
      if (openId || !el) return
      if (e.key === 'Home') glide(0, true)
      else if (e.key === 'End') glide(el.scrollWidth, true)
      else {
        const step = (el.querySelector('.gg-card') as HTMLElement | null)?.offsetWidth ?? 320
        const dir = e.key === 'ArrowLeft' || e.key === 'ArrowDown' || e.key === 'PageUp' ? -1 : 1
        glide(dir * (step + 32))
        e.preventDefault()
      }
    }
    window.addEventListener('keydown', key, true)
    return () => window.removeEventListener('keydown', key, true)
  }, [openId, onClose, inFlight, onContinue])

  const onScroll = () => {
    const el = track.current
    if (!el) return
    const cards = el.querySelectorAll<HTMLElement>('.gg-card')
    const mid = el.scrollLeft + el.clientWidth / 2
    let best = 0, d = Infinity
    cards.forEach((c, i) => { const k = Math.abs(c.offsetLeft + c.offsetWidth / 2 - mid); if (k < d) { d = k; best = i } })
    setActive((a) => (a === best ? a : best))
  }

  // Left-button mouse drag. Touch uses native pan-x scrolling.
  const down = (e: RPointerEvent) => {
    if (e.pointerType !== 'mouse' || e.button !== 0 || !track.current) return
    cancelAnimationFrame(glideRaf.current); glideRaf.current = 0
    drag.current = { on: true, x: e.clientX, left: track.current.scrollLeft, moved: false, lx: e.clientX, lt: performance.now(), v: 0 }
  }
  const move = (e: RPointerEvent) => {
    const d = drag.current
    if (!d.on || !track.current) return
    const dx = e.clientX - d.x
    if (!d.moved && Math.abs(dx) > 5) { d.moved = true; track.current.setPointerCapture(e.pointerId); track.current.classList.add('is-drag') }
    if (d.moved) {
      track.current.scrollLeft = d.left - dx
      const n = performance.now(), dt = Math.max(1, n - d.lt)
      d.v = d.v * 0.7 + ((e.clientX - d.lx) / dt) * 0.3; d.lx = e.clientX; d.lt = n
    }
  }
  const up = () => {
    const d = drag.current
    if (d.moved && Math.abs(d.v) > 0.15 && performance.now() - d.lt < 90) glide(track.current!.scrollLeft - d.v * 340, true) // release keeps rolling
    d.on = false
    track.current?.classList.remove('is-drag')
    setTimeout(() => { drag.current.moved = false }, 0) // lets the click after a drag be ignored
  }
  const openCard = (id: string) => { if (!drag.current.moved) setOpenId(id) }

  return (
    <section ref={root} className={inFlight ? 'gg gg-flight' : 'gg'} aria-label={t('title')} lang={lang}>
      {inFlight && <div className="gg-clouds" aria-hidden><i /><i /><i /><i /><i /></div>}
      <div className="gg-sky" aria-hidden><i /><i /><i /></div>
      <header className="gg-head">
        <h2>{t('title')}</h2>
        <span className="gg-count" aria-live="polite">{String(Math.min(active + 1, list.length)).padStart(2, '0')} {t('of')} {String(list.length).padStart(2, '0')}</span>
        {onClose && <button className="ghost" autoFocus onClick={onClose} aria-label={t('close')}>✕ {t('close')}</button>}
      </header>

      <div ref={track} className="gg-track" tabIndex={-1} onScroll={onScroll}
        onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onDragStart={(e) => e.preventDefault()}>
        {list.map((p, i) => (
          <button key={p.id} className={`gg-card${i === active ? ' on' : ''}`} onClick={() => openCard(p.id)} aria-label={`${L(p).title} — ${t('open')}`}>
            <span className="gg-panel">
              <img className="gg-cover" src={asset(p.cover)} alt="" draggable={false} />
                            <span className="gg-meta">
                <span className="gg-eyebrow">{String(i + 1).padStart(2, '0')} · {p.category}</span>
                <strong>{L(p).title}</strong>
                <span className="gg-sum">{L(p).summary}</span>
                <span className="gg-tags">{p.tags.slice(0, 3).map((g) => <i key={g}>{g}</i>)}</span>
              </span>
            </span>
          </button>
        ))}
        <div className="gg-end">
          <button className="gg-cta" onClick={inFlight ? () => { onContinue!() } : onFinish}>{onClose ? t('close') : <>{t('sydney')} <span aria-hidden>→</span></>}</button>
        </div>
      </div>

      {inFlight
        ? <p className="gg-hint gg-hint-flight"><span>{t('flightHint')}</span><span className="gg-go"><i aria-hidden>↑</i>{t('flightGo')}</span></p>
        : <p className="gg-hint">{t('hint')}</p>}

      {project && (
        <div className="gg-detail" role="dialog" aria-modal="true" aria-label={L(project).title}>
          <div className="gg-sheet">
            <button className="gg-back" autoFocus onClick={() => setOpenId(null)}>← {t('back')}</button>
            <span className="gg-eyebrow">{project.category} · {project.tags.join(' · ')}</span>
            <h3>{L(project).title}</h3>
            <p className="gg-lead">{L(project).summary}</p>
            {project.video ? <video src={asset(project.video)} controls playsInline /> : <img className="gg-hero" src={asset(project.cover)} alt="" />}
            <p>{L(project).body}</p>
            <p className="gg-note">{t('previewNote')}</p>
            {project.gallery.length > 1 && (
              <div className="gg-gal" aria-label={t('gallery')}>{project.gallery.map((g) => <img key={g} src={asset(g)} alt="" />)}</div>
            )}
            <div className="gg-links">
              {Object.entries(project.links).map(([k, v]) => <a key={k} href={v} target="_blank" rel="noreferrer">{k} ↗</a>)}
            </div>
          </div>
        </div>
      )}
    </section>
  )
}
