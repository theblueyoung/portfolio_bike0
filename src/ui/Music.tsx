import { useEffect, useRef, useState } from 'react'

/** Background music (Pixabay, free licence): starts on the first user gesture (browsers block autoplay), loops, mute button bottom-left. */
export default function Music() {
  const a = useRef<HTMLAudioElement>(null)
  const [on, setOn] = useState(localStorage.getItem('music') !== 'off')
  const go = useRef(false)
  useEffect(() => {
    const el = a.current!; el.volume = 0.3
    const start = () => { if (go.current) return; go.current = true; if (on) el.play().catch(() => { go.current = false }) }
    const ev = ['pointerdown', 'keydown', 'wheel', 'touchstart'] as const
    ev.forEach((e) => window.addEventListener(e, start, { passive: true }))
    return () => ev.forEach((e) => window.removeEventListener(e, start))
  }, [on])
  const toggle = () => {
    const el = a.current!; const next = !on; setOn(next); localStorage.setItem('music', next ? 'on' : 'off')
    if (next) el.play().catch(() => {}); else el.pause()
  }
  return (
    <>
      <audio ref={a} src="/audio/bgm.mp3" loop preload="none" />
      <button className="music-btn" onClick={toggle} aria-pressed={on} aria-label={on ? 'Mute music' : 'Play music'}>{on ? 'Sound on' : 'Sound off'}</button>
    </>
  )
}
