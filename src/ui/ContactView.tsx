import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { releaseFlight } from '../store/story'

// Placeholder data is never shown as live: a real address / a link with a path shows up by itself.
const isRealEmail = (e: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) && !/example\.|^your-|^name@/i.test(e)
const isRealLink = (u: string) => { try { const x = new URL(u); return x.pathname.replace(/\/$/, '').length > 1 && !/example\./.test(x.hostname) } catch { return false } }
const face = (i: number) => `${import.meta.env.BASE_URL}private-faces/f${i}.webp`
type Key = 'mail' | 'social' | 'credits'
const ITEMS: { key: Key; glyph: string; face: number }[] = [{ key: 'mail', glyph: '@', face: 0 }, { key: 'social', glyph: 'in', face: 2 }, { key: 'credits', glyph: '©', face: 4 }]

/** Contact Me, held under the Harbour Bridge. A forward scroll / swipe / ↓ rides on (first person) to Glebe. */
export default function ContactView() {
  const { t } = useTranslation(['ui', 'content'])
  const [hot, setHot] = useState<Key | null>(null)
  const [open, setOpen] = useState<Key | null>(null)
  const root = useRef<HTMLElement>(null)
  useEffect(() => {
    const opened = performance.now()
    let last = opened, t0 = 0, y = 0, done = false, ty = 0, tt = 0
    const next = () => { if (!done) done = releaseFlight('contact') }
    const wheel = (e: WheelEvent) => { // only a gesture begun here counts (no inertial tail from the flight)
      e.preventDefault(); e.stopPropagation()
      const now = performance.now()
      if (now - last > 260) { t0 = now; y = 0 }
      last = now
      y += e.deltaY * (e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 400 : 1)
      if (t0 > opened && y > 48) next()
    }
    const ts = (e: TouchEvent) => { ty = e.touches[0].clientY; tt = performance.now() }
    const tm = (e: TouchEvent) => { if (tt > opened && ty - e.touches[0].clientY > 56) next() }
    const key = (e: KeyboardEvent) => {
      if (e.repeat || !['ArrowDown', 'PageDown', ' '].includes(e.key)) return
      if (e.key === ' ' && (e.target as HTMLElement | null)?.closest?.('button, a')) return
      e.preventDefault(); next()
    }
    const el = root.current!
    el.addEventListener('wheel', wheel, { passive: false }); el.addEventListener('touchstart', ts, { passive: true }); el.addEventListener('touchmove', tm, { passive: true })
    window.addEventListener('keydown', key)
    return () => { el.removeEventListener('wheel', wheel); el.removeEventListener('touchstart', ts); el.removeEventListener('touchmove', tm); window.removeEventListener('keydown', key) }
  }, [])
  const email = t('content:contact.email')
  const raw = t('content:contact.links', { returnObjects: true })
  const links = (Array.isArray(raw) ? raw as { label: string; url: string }[] : []).filter((l) => isRealLink(l.url))
  return (
    <section ref={root} className="ct" aria-label={t('ui:contactView.title')}>
      <h2 className="ct-title">{t('ui:contactView.title')}</h2>
      <p className="ct-sub">{t('content:contact.body')}</p>
      <div className="ct-row">
        {ITEMS.map((it) => (
          <div key={it.key} className={'ct-item' + (hot === it.key || open === it.key ? ' on' : '')}>
            <span className="ct-pill" aria-hidden><img src={face(it.face)} alt="" onError={(e) => { e.currentTarget.style.display = 'none' }} />{t(`ui:contactView.${it.key}`)}</span>
            <button className="ct-glyph" aria-label={t(`ui:contactView.${it.key}`)} aria-expanded={open === it.key}
              onPointerEnter={() => setHot(it.key)} onPointerLeave={() => setHot(null)} onFocus={() => setHot(it.key)} onBlur={() => setHot(null)}
              onClick={() => setOpen(open === it.key ? null : it.key)}>{it.glyph}</button>
          </div>
        ))}
      </div>
      {open && (
        <div className="ct-card" role="status">
          {open === 'mail' && (isRealEmail(email) ? <a href={`mailto:${email}`}>{email}</a> : <span>{t('ui:contactView.mailSoon')}</span>)}
          {open === 'social' && (links.length ? links.map((l) => <a key={l.label} href={l.url} target="_blank" rel="noreferrer">{l.label} ↗</a>) : <span>{t('ui:contactView.socialSoon')}</span>)}
          {open === 'credits' && <span>{t('ui:contactView.creditsText')}</span>}
        </div>
      )}
      <button className="ct-go" onClick={() => releaseFlight('contact')}><i aria-hidden>↓</i>{t('ui:contactView.go')}</button>
    </section>
  )
}
