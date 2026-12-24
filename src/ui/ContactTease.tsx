import { useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { film, sign } from '../scene/RouteFilm'
import { FLIGHT, useStory } from '../store/story'

const FROM = 12 // film time of the Bondi touch-down: from here the sign hangs far away under the bridge
const back = (x: number) => { const t = Math.min(1, Math.max(0, x)) - 1; return 1 + 2.7 * t * t * t + 1.7 * t * t } // easeOutBack: pops in with a small overshoot
const sm = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t) }

/** "Get in touch", jacaranda purple, anchored in the world under the Harbour Bridge: pops up in mid-air at the landing and grows as the bridge nears. */
export default function ContactTease() {
  const { t } = useTranslation('ui')
  const el = useRef<HTMLDivElement>(null)
  useEffect(() => {
    let raf = 0
    const loop = () => {
      const s = useStory.getState()
      const on = film.active && sign.on && film.time >= FROM && film.time < FLIGHT.contact + 6 && !s.works && !s.gallery
      if (el.current) {
        const pop = back((film.time - FROM) / 0.7), near = sm(2, 5, sign.d) // fades out as the rider passes under it
        el.current.style.opacity = on ? String(Math.min(1, pop * 2) * near) : '0'
        el.current.style.transform = `translate(${sign.x}px, ${sign.y}px) translate(-50%, -50%) scale(${sign.s * pop})`
      }
      raf = requestAnimationFrame(loop)
    }
    raf = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(raf)
  }, [])
  return <div ref={el} className="ct-tease" aria-hidden>{t('contactView.title')}</div>
}
