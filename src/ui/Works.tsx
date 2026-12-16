import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { publishedProjects, type Localized } from '../data/projects'
import { useHash, go, clearHash } from '../hooks/useHash'
import { useDialogFocus } from '../hooks/useDialogFocus'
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
  useEffect(() => { if (!open) return; const k = (e: KeyboardEvent) => e.key === 'Escape' && clearHash(); window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k) }, [open])
  const dlg = useDialogFocus<HTMLDivElement>(open, hash)
  if (!open) return null
  const id = hash.slice('#works-'.length)
  const project = list.find((p) => p.id === id)
  const L = (p: typeof list[number]): Localized => p.content[lang] ?? p.content.en

  return (
    <div ref={dlg} className="works" role="dialog" aria-modal="true" aria-label={project ? L(project).title : t('works')} tabIndex={-1}>
      <div className="works-top">
        {project ? <button className="ghost" onClick={() => go('#works')}>← {t('back')}</button> : <h2>{t('works')}</h2>}
        <button className="ghost" onClick={clearHash}>{t('close')} ✕</button>
      </div>
      {!project ? (
        <>
          <div className="chips">
            {['all', ...cats].map((c) => <button key={c} className={cat === c ? 'chip on' : 'chip'} onClick={() => setCat(c)}>{c === 'all' ? t('all') : c}</button>)}
          </div>
          <div className="grid">
            {list.filter((p) => cat === 'all' || p.category === cat).map((p) => (
              <button key={p.id} className="card" onClick={() => go(`#works-${p.id}`)}>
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
          {project.video ? <video src={asset(project.video)} controls playsInline /> : <img className="hero" src={asset(project.cover)} alt="" />}
          <p>{L(project).body}</p>
          <div className="gallery">{project.gallery.map((g) => <img key={g} src={asset(g)} alt="" />)}</div>
          <div className="links">
            {Object.entries(project.links).map(([k, v]) => <a key={k} className="ghost" href={v} target="_blank" rel="noreferrer">{k} ↗</a>)}
          </div>
        </article>
      )}
    </div>
  )
}
