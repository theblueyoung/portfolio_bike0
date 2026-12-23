import { useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { useHash, clearHash, go } from '../hooks/useHash'
import { useDialogFocus } from '../hooks/useDialogFocus'
import AboutScene from './AboutScene'

export const SECTION_IDS = ['about', 'philosophy', 'skills', 'contact'] as const
type Id = (typeof SECTION_IDS)[number]
export const isOverlayHash = (h: string) => h.startsWith('#works') || SECTION_IDS.some((s) => h === '#' + s)

interface Pt { t: string; d: string }
interface Group { name: string; items: string[] }
interface Link { label: string; url: string }

/** About / Philosophy / Skills / Contact. Content lives in src/locales/{en,ko}/content.json (placeholder). */
export default function Sections() {
  const hash = useHash()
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
      <article className="detail">
        {id === 'philosophy' && <>
          <p className="lead">{t('content:philosophy.lead')}</p>
          <div className="points">{arr<Pt>('points').map((p, i) => <div key={p.t}><span className="eyebrow">0{i + 1}</span><strong>{p.t}</strong><p>{p.d}</p></div>)}</div>
        </>}
        {id === 'skills' && <div className="points">{arr<Group>('groups').map((g) => <div key={g.name}><strong>{g.name}</strong><ul>{g.items.map((it) => <li key={it}>{it}</li>)}</ul></div>)}</div>}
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
