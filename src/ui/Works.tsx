import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { publishedProjects, type Localized } from '../data/projects'
import { useHash, go, clearHash, replace, back } from '../hooks/useHash'
import { useDialogFocus } from '../hooks/useDialogFocus'
import { useScrollAnchor } from '../hooks/useScrollAnchor'
import { stepIndex, ownsArrows } from './a11y'
import type { Lang } from '../i18n'

const asset = (p: string) => import.meta.env.BASE_URL + p

/** Selected Works: data-driven list + independent detail route (#/works/<id>). */
export default function Works() {
  const hash = useHash()
  const { t, i18n } = useTranslation('ui')
  const lang = (i18n.resolvedLanguage ?? 'en') as Lang
  const [cat, setCat] = useState('all')
  const list = useMemo(publishedProjects, [])
  const cats = useMemo(() => [...new Set(list.map((p) => p.category))], [list])
  const open = hash.startsWith('#works')
  const dlg = useDialogFocus<HTMLDivElement>(open, hash)
  useScrollAnchor(dlg, open, hash) // rotation keeps the reader's place
  const id = open ? hash.slice('#works-'.length) : ''
  const project = list.find((p) => p.id === id)
  // Each view keeps its own scroll: the list returns to where you left it (Back / "All works"), a detail always starts
  // at its top (also on Forward). Runs before paint and before the focus effects below.
  const listTop = useRef(0)
  const inList = useRef(true)
  useLayoutEffect(() => {
    const el = dlg.current
    inList.current = open && !project
    if (!el) return
    el.scrollTop = project ? 0 : listTop.current
    const save = () => { if (inList.current) listTop.current = el.scrollTop } // scroll events from the view swap are ignored
    el.addEventListener('scroll', save, { passive: true })
    return () => el.removeEventListener('scroll', save)
  }, [open, project, dlg])
  // closing forgets everything: the next open starts fresh (All filter, top of the list)
  useEffect(() => { if (!open) { setCat('all'); listTop.current = 0 } }, [open])

  // detail → list (Back button or browser back): focus the card that opened the detail, not the top of the dialog.
  // Declared after useDialogFocus, so it runs after the hook's "focus the dialog on view change".
  const lastCard = useRef<string | null>(null)
  useEffect(() => {
    if (!open) { lastCard.current = null; return }
    if (project) { lastCard.current = project.id; return }
    const card = lastCard.current ? dlg.current?.querySelector<HTMLElement>(`[data-id="${lastCard.current}"]`) : null
    if (card && dlg.current) {
      // keep the restored list position; scroll only if the card is entirely off screen (after ← / → in the detail)
      card.focus({ preventScroll: true })
      const r = card.getBoundingClientRect(), v = dlg.current.getBoundingClientRect()
      if (r.bottom <= v.top || r.top >= v.bottom) card.scrollIntoView({ block: 'nearest' })
    }
    lastCard.current = null
  }, [open, project, dlg])

  // keyboard: Esc closes; ← / → step through the works shown (list: move focus card to card; detail: previous / next
  // project in place, no history entry). Bounded at the first / last item. Key repeat is ignored for Esc so a held key
  // can't close and then act on the page behind.
  const shown = useMemo(() => list.filter((p) => cat === 'all' || p.category === cat), [list, cat])
  useEffect(() => {
    if (!open) return
    const k = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { if (!e.repeat) clearHash(); return }
      if ((e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') || e.altKey || e.ctrlKey || e.metaKey || ownsArrows(e.target)) return
      const dir = e.key === 'ArrowRight' ? 1 : -1
      if (project) {
        const i = shown.findIndex((p) => p.id === project.id), j = stepIndex(i, dir, shown.length)
        e.preventDefault()
        if (j >= 0 && j !== i) replace(`#works-${shown[j].id}`)
        return
      }
      const cards = [...(dlg.current?.querySelectorAll<HTMLElement>('.card') ?? [])]
      const i = cards.indexOf(document.activeElement as HTMLElement)
      if (i < 0 && document.activeElement !== dlg.current) return // e.g. on a filter chip: leave the arrows alone
      const j = stepIndex(i, dir, cards.length)
      e.preventDefault()
      if (j >= 0) cards[j].focus()
    }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [open, project, shown, dlg])
  if (!open) return null
  const L = (p: typeof list[number]): Localized => p.content[lang] ?? p.content.en

  return (
    <div ref={dlg} className="works" role="dialog" aria-modal="true" aria-label={project ? L(project).title : t('works')} aria-keyshortcuts="ArrowLeft ArrowRight Escape" tabIndex={-1}>
      <div className="works-top">
        {project ? <button className="ghost" onClick={() => back('#works')}><span aria-hidden>←</span> {t('back')}</button> : <h2>{t('works')}</h2>}
        <button className="ghost" onClick={clearHash}>{t('close')} <span aria-hidden>✕</span></button>
      </div>
      {!project ? (
        <>
          <div className="chips">
            {['all', ...cats].map((c) => <button key={c} className={cat === c ? 'chip on' : 'chip'} onClick={() => setCat(c)}>{c === 'all' ? t('all') : c}</button>)}
          </div>
          <div className="grid">
            {shown.map((p) => (
              <button key={p.id} data-id={p.id} className="card" onClick={() => go(`#works-${p.id}`)}>
                <img src={asset(p.cover)} alt="" />
                <span className="eyebrow">{p.category}</span>
                <strong>{L(p).title}</strong>
                <span>{L(p).summary}</span>
              </button>
            ))}
          </div>
          <p className="note">{t('placeholderNote')}</p>
        </>
      ) : (
        <article className="detail">
          <span className="eyebrow">{project.category} · {project.tags.join(' · ')}</span>
          <h1>{L(project).title}</h1>
          <p className="lead">{L(project).summary}</p>
          {project.video ? <video src={asset(project.video)} controls playsInline /> : <img className="hero" src={asset(project.cover)} alt={t('coverAlt', { title: L(project).title })} />}
          <p>{L(project).body}</p>
          <div className="gallery">{project.gallery.map((g, i, all) => <img key={g} src={asset(g)} alt={t('galleryAlt', { title: L(project).title, n: i + 1, total: all.length })} />)}</div>
          <div className="links">
            {Object.entries(project.links).map(([k, v]) => <a key={k} className="ghost" href={v} target="_blank" rel="noreferrer">{k} <span aria-hidden>↗</span><span className="sr">{t('newTab')}</span></a>)}
          </div>
        </article>
      )}
    </div>
  )
}
