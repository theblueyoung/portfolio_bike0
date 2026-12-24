import { useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { useHash, clearHash, go } from '../hooks/useHash'
import { useDialogFocus } from '../hooks/useDialogFocus'
import { useState } from 'react'
import AboutScene from './AboutScene'
import CursorFlakes from './CursorFlakes'

export const SECTION_IDS = ['about', 'philosophy', 'skills', 'playground', 'contact'] as const
type Id = (typeof SECTION_IDS)[number]
export const isOverlayHash = (h: string) => h.startsWith('#works') || SECTION_IDS.some((s) => h === '#' + s)

interface Pt { t: string; d: string }
interface Svc { n: string; img: string }
interface Play { t: string; img: string; url: string }
interface Link { label: string; url: string }

/** About / Philosophy / Skills / Contact. Content lives in src/locales/{en,ko}/content.json (placeholder). */
export default function Sections() {
  const hash = useHash()
  const [hov, setHov] = useState<string | null>(null)
  const { t } = useTranslation(['content', 'ui'])
  const id = hash.slice(1) as Id
  const open = SECTION_IDS.includes(id) && id !== 'about'
  const dlg = useDialogFocus<HTMLDivElement>(open, hash)
  useEffect(() => { if (!open) return; const k = (e: KeyboardEvent) => { if (e.key === 'Escape' && !e.repeat) clearHash() }; window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k) }, [open])
  if (id === 'about') return <AboutScene />
  if (!open) return null
  const arr = <T,>(k: string) => (t(`content:${id}.${k}`, { returnObjects: true }) as unknown as T[]) ?? []
  return (
    <div className="works section" role="dialog" aria-modal="true" aria-label={t(`content:${id}.title`)} ref={dlg} tabIndex={-1}>
      <div className="works-top">
        <h2>{t(`content:${id}.title`)}</h2>
        <button className="ghost" onClick={clearHash}>{t('ui:close')} <span aria-hidden>✕</span></button>
      </div>
      <CursorFlakes />
      <article className="detail">
        {id === 'philosophy' && <>
          <p className="lead">{t('content:philosophy.lead')}</p>
          <div className="points">{arr<Pt>('points').map((p, i) => <div key={p.t}><span className="eyebrow">0{i + 1}</span><strong>{p.t}</strong><p>{p.d}</p></div>)}</div>
        </>}
        {id === 'skills' && <>
          <div className="sk-pills">{arr<string>('pills').map((p) => <span key={p} className="sk-pill">{p}</span>)}</div>
          <div className="sv"><span className="eyebrow">{t('content:skills.servicesTitle')}</span><p className="sv-note">{t('content:skills.servicesNote')}</p>
            <ul className="sv-list">{arr<Svc>('services').map((v) => <li key={v.n} onPointerEnter={() => setHov(v.img)} onPointerLeave={() => setHov(null)} onFocus={() => setHov(v.img)} onBlur={() => setHov(null)} tabIndex={0}>{v.n}</li>)}</ul>
            <div className={'sv-pop' + (hov ? ' on' : '')} aria-hidden>{hov && <img src={hov} alt="" />}</div></div>
        </>}
        {id === 'playground' && <>
          <p className="lead">{t('content:playground.sub')}</p>
          <div className="pg-grid">{arr<Play>('items').map((p) => <figure key={p.t} className="pg-card"><img src={p.img} alt="" loading="lazy" /><figcaption><strong>{p.t}</strong>{p.url ? <a className="ghost" href={p.url} target="_blank" rel="noreferrer">{t('content:playground.visit')} ↗</a> : null}</figcaption></figure>)}</div>
        </>}
        {id === 'contact' && <>
          <p className="lead">{t('content:contact.body')}</p>
          <p><span className="eyebrow">{t('ui:email')}</span><br /><strong>{t('content:contact.email')}</strong></p>
          <div className="links">{arr<Link>('links').map((l) => <a key={l.label} className="ghost" href={l.url} target="_blank" rel="noreferrer">{l.label} <span aria-hidden>↗</span><span className="sr">{t('ui:newTab')}</span></a>)}</div>
        </>}
        <p className="note">{t('ui:placeholderNote')}</p>
        <div className="links"><button className="ghost" onClick={() => go('#works')}>{t('ui:works')} →</button></div>
      </article>
    </div>
  )
}
