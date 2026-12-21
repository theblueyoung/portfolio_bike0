import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { CHAPTERS } from '../data/chapters'
import i18n from 'i18next'
import { journey, useUi } from '../store/journey'
import { story, useStory, closeContact, skipToEnd } from '../store/story'
import { go } from '../hooks/useHash'
import { T_END } from '../scene/path'
import { SECTION_IDS } from './Sections'
import { jumpTo } from './nav'

// Own namespace (locale files are out of scope for this pass).
i18n.addResourceBundle('en', 'story', { contactMe: 'Contact Me', keepRiding: 'Keep riding', thanks: 'Thank you' }, true, true)
i18n.addResourceBundle('ko', 'story', { contactMe: '연락하기', keepRiding: '계속 달리기', thanks: 'Thank you' }, true, true)

const THANKS_CSS = `
.film-thanks{position:fixed;inset:0;z-index:6;display:grid;place-items:center;pointer-events:none;margin:0;
 font-size:clamp(34px,7vw,88px);font-weight:700;letter-spacing:.02em;color:#2b2723;text-shadow:0 1px 18px rgba(255,255,255,.7);
 animation:film-thanks-in 2.4s ease-out .4s both}
@keyframes film-thanks-in{from{opacity:0}to{opacity:1}}
@media (prefers-reduced-motion:reduce){.film-thanks{animation-duration:.8s;animation-delay:0s}}`

const N = CHAPTERS.length
const pad = (i: number) => String(i + 1).padStart(2, '0')
const HIDDEN_TITLE = 'mywork' // the old "My Work" end card is gone: Contact Me closes the story

i18n.addResourceBundle('en', 'story', { soon: 'Coming soon', emailSoon: 'Email: coming soon', linksSoon: 'Social links: coming soon' }, true, true)
i18n.addResourceBundle('ko', 'story', { soon: '준비 중', emailSoon: '이메일: 준비 중', linksSoon: '소셜 링크: 준비 중' }, true, true)

// Placeholder data = not shown as live. Real values (valid email, link with a path) show automatically.
const isRealEmail = (e: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) && !/example\.|^your-|^name@/i.test(e)
const isRealLink = (u: string) => { try { const x = new URL(u); return x.pathname.replace(/\/$/, '').length > 1 && !/example\./.test(x.hostname) } catch { return false } }

const CONTACT_CSS = `
.contact-panel{position:fixed;left:clamp(16px,5vw,64px);bottom:clamp(16px,8vh,72px);z-index:20;width:min(420px,calc(100vw - 32px));max-height:calc(100vh - 32px);padding:24px 28px;border-radius:16px;background:rgba(255,252,246,.9);color:#2a2622;backdrop-filter:blur(10px);word-break:keep-all;display:flex;flex-direction:column;gap:10px}
.contact-panel .cp-body{overflow-y:auto;min-height:0;display:grid;gap:10px;overscroll-behavior:contain}
.contact-panel .cp-soon{opacity:.6}
@media (max-height:480px){
 .contact-panel{left:12px;bottom:12px;width:min(40vw,300px);max-height:calc(100vh - 24px);padding:12px 14px;gap:6px;font-size:12px;line-height:1.4}
 .contact-panel .eyebrow,.contact-panel .cp-desc{display:none}
 .contact-panel h2{font-size:16px;margin:0}
 .contact-panel .cp-body{gap:6px}
}
@media (max-width:600px) and (orientation:portrait){
 .contact-panel{left:0;right:0;bottom:0;width:auto;max-height:55vh;border-radius:16px 16px 0 0;padding:18px 20px calc(18px + env(safe-area-inset-bottom))}
}`

function ContactMe() {
  const { t } = useTranslation(['story', 'content', 'ui'])
  const email = t('content:contact.email')
  const raw = t('content:contact.links', { returnObjects: true })
  const links = (Array.isArray(raw) ? raw as { label: string; url: string }[] : []).filter((l) => isRealLink(l.url))
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') closeContact() }
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k)
  }, [])
  return (
    <section className="contact-panel" role="dialog" aria-label={t('story:contactMe')}>
      <style>{CONTACT_CSS}</style>
      <span className="eyebrow">{t('content:contact.title')}</span>
      <h2>{t('story:contactMe')}</h2>
      <div className="cp-body">
        <p className="cp-desc">{t('content:contact.body')}</p>
        {isRealEmail(email) ? <p><a href={`mailto:${email}`}><strong>{email}</strong></a></p> : <p className="cp-soon">{t('story:emailSoon')}</p>}
        {links.length ? <p style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>{links.map((l) => <a key={l.label} href={l.url} target="_blank" rel="noreferrer">{l.label} ↗</a>)}</p> : <p className="cp-soon">{t('story:linksSoon')}</p>}
      </div>
      <button className="ghost on" autoFocus onClick={closeContact}>{t('story:keepRiding')}</button>
    </section>
  )
}

export default function Hud() {
  const { t } = useTranslation(['ui', 'chapters', 'content'])
  const chapter = useUi((u) => u.chapter)
  const phase = useStory((s) => s.phase)
  const walking = useStory((s) => s.walk)
  const room = useStory((s) => s.room) // film ended in the room: only the Thank you stays (menu restarts)
  const filmOn = phase === 'flight' || room
  const bar = useRef<HTMLDivElement>(null)
  const wash = useRef<HTMLDivElement>(null)
  const [compact, setCompact] = useState(false)
  const [atEnd, setAtEnd] = useState(false) // true only at the real end of the road; reversing clears it

  useEffect(() => {
    let raf = 0
    const loop = () => {
      setAtEnd(journey.current >= T_END - 0.002) // no-op re-render when unchanged
      if (bar.current) bar.current.style.transform = `scaleX(${Math.min(1, journey.current / T_END)})`
      if (wash.current) wash.current.style.opacity = story.wash.toFixed(3)
      raf = requestAnimationFrame(loop)
    }
    raf = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(raf)
  }, [])
  // the big chapter card shows for a few seconds on arrival, then shrinks to a small label so the road stays clear
  useEffect(() => { setCompact(false); const id = setTimeout(() => setCompact(true), 4500); return () => clearTimeout(id) }, [chapter])
  const c = CHAPTERS[chapter]
  const last = chapter === N - 1
  const busy = walking || room || (phase !== 'ride' && phase !== 'done') // intro walk / scripted beats / film / ending keep the frame clear
  return (
    <>
      {false && room && <h1 className="film-thanks" role="status"><style>{THANKS_CSS}</style>{t('story:thanks')}</h1>}
      {false && !busy && c.id !== HIDDEN_TITLE && ( // chapter caption removed (owner 12/18)
        <div className={'hud-chapter' + (compact ? ' compact' : '')} key={c.id} data-chapter={c.id}>
          <span className="eyebrow">{pad(chapter)} / {pad(N - 1)}{compact ? ' · ' + t(`chapters:${c.id}.title`) : ' · ' + t('ui:chapter')}</span>
          <h2>{t(`chapters:${c.id}.title`)}</h2>
          <p>{t(`chapters:${c.id}.line`)}</p>
        </div>
      )}
      <div ref={wash} aria-hidden style={{ position: 'fixed', inset: 0, pointerEvents: 'none', opacity: 0, zIndex: 5, background: 'radial-gradient(ellipse at 50% 60%, #fff 25%, rgba(255,255,255,.88) 100%)' }} />
      {phase === 'contact' && <ContactMe />}
      {last && atEnd && !busy && !filmOn && (
        <p role="status" style={{ position: 'fixed', left: '50%', top: 'clamp(76px, 14vh, 108px)', transform: 'translateX(-50%)', zIndex: 12, margin: 0, width: 'max-content', maxWidth: 'calc(100vw - 32px)', textAlign: 'center', fontSize: 'clamp(16px, 2.4vw, 22px)', fontWeight: 700, wordBreak: 'keep-all', textShadow: '0 1px 12px rgba(255,255,255,.85), 0 0 2px rgba(255,255,255,.7)', pointerEvents: 'none', animation: 'rise .7s backwards' }}>
          {t('chapters:mywork.line')}
        </p>
      )}
      {!room && (phase === 'flight' || !last) && phase !== 'gallery' && phase !== 'contact' && (
        <div className="hud-actions">
          <button className="ghost" onClick={skipToEnd}>{t('ui:skip')}</button>
        </div>
      )}
      {last && !filmOn && (
        <nav className="portfolio-nav" aria-label={t('ui:sections')}>
          {SECTION_IDS.slice(0, 2).map((id) => <button key={id} className="ghost" onClick={() => go('#' + id)}>{t(`content:${id}.title`)}</button>)}
          <button className="ghost on" onClick={() => go('#works')}>{t('ui:works')}</button>
          {SECTION_IDS.slice(2).map((id) => <button key={id} className="ghost" onClick={() => go('#' + id)}>{t(`content:${id}.title`)}</button>)}
        </nav>
      )}
      {!walking && !filmOn && phase !== 'gallery' && phase !== 'land' && phase !== 'contact' && (
        <div className="progress">
          <div className="bar" ref={bar} />
          {CHAPTERS.map((ch, i) => (
            <button key={ch.id} className={'dot' + (i <= chapter ? ' on' : '') + (i === chapter ? ' cur' : '')} style={{ left: `${Math.min(1, ch.start / T_END) * 100}%` }}
              aria-label={`${pad(i)} ${t(`chapters:${ch.id}.title`)}`} onClick={() => jumpTo(ch.start + 0.004)}><span>{ch.id === HIDDEN_TITLE ? '' : t(`chapters:${ch.id}.title`)}</span></button>
          ))}
        </div>
      )}
    </>
  )
}
