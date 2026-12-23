import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useUi } from '../store/journey'

/** Before the ride: a "SCR(mouse)LL" cue that trails the mouse cursor once the visitor has clicked anywhere (touch devices keep the top cue instead). */
export default function ScrollCursor() {
  const { t } = useTranslation('ui')
  const scrolled = useUi((u) => u.scrolled)
  const menuOpen = useUi((u) => u.menuOpen)
  const el = useRef<HTMLDivElement>(null)
  const [armed, setArmed] = useState(false) // owner 12/24: nothing follows the cursor until the first click
  useEffect(() => { const on = () => setArmed(true); window.addEventListener('pointerdown', on, { once: true }); return () => window.removeEventListener('pointerdown', on) }, [])
  useEffect(() => {
    if (scrolled || !armed) return
    let x = innerWidth / 2, y = innerHeight * 0.72, cx = x, cy = y, raf = 0
    const move = (e: PointerEvent) => { if (e.pointerType === 'mouse') { x = e.clientX; y = e.clientY } }
    const loop = () => {
      cx += (x - cx) * 0.22; cy += (y - cy) * 0.22
      if (el.current) el.current.style.transform = `translate(${cx + 16}px, ${cy + 18}px)`
      raf = requestAnimationFrame(loop)
    }
    window.addEventListener('pointermove', move, { passive: true }); raf = requestAnimationFrame(loop)
    return () => { window.removeEventListener('pointermove', move); cancelAnimationFrame(raf) }
  }, [scrolled, armed])
  if (scrolled || menuOpen || !armed) return null
  const word = t('scrollCue'), m = /^(.*)o(.*)$/i.exec(word) // Latin: the O becomes the mouse; Hangul keeps the word and gets the mouse after it
  const mouse = <span className="sc-mouse" aria-hidden><i /></span>
  return <div ref={el} className="scroll-cursor" role="note">{m ? <>{m[1]}{mouse}{m[2]}</> : <>{word}{mouse}</>}</div>
}
