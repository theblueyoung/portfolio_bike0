import { useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { film } from '../scene/RouteFilm'
import { FLIGHT, useStory } from '../store/story'

const FROM = 16 // film time of the Bondi landing: the title shows up small on the horizon and grows as the bridge comes closer
const sm = (x: number) => { const t = Math.min(1, Math.max(0, x)); return t * t * (3 - 2 * t) }

/** "Get in touch" seen from far away, jacaranda purple. It grows to the size of the Contact title (ContactView) as the ride nears the bridge. */
export default function ContactTease() {
  const { t } = useTranslation('ui')
  const el = useRef<HTMLDivElement>(null)
  useEffect(() => {
    let raf = 0
    const loop = () => {
      const s = useStory.getState(), k = sm((film.time - FROM) / (FLIGHT.contact - FROM))
      const on = film.active && film.time >= FROM && film.time < FLIGHT.contact + 0.05 && !s.works && !s.gallery
      if (el.current) {
        el.current.style.opacity = on ? String(sm((film.time - FROM) / 2.5)) : '0'
        el.current.style.transform = `translate(-50%, -50%) scale(${0.12 + 0.88 * k})`
        el.current.style.filter = `blur(${(1 - k) * 2.5}px)`
      }
      raf = requestAnimationFrame(loop)
    }
    raf = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(raf)
  }, [])
  return <div ref={el} className="ct-tease" aria-hidden>{t('contactView.title')}</div>
}
