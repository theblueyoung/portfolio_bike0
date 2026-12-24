import { useEffect, useRef, useState } from 'react'

/** Background music (Pixabay, free licence): off by default; the button next to the menu turns it on / off (the choice is remembered). */
export default function Music() {
  const a = useRef<HTMLAudioElement>(null)
  const [on, setOn] = useState(localStorage.getItem('music') === 'on')
  useEffect(() => { a.current!.volume = 0.3 }, [])
  const toggle = () => {
    const el = a.current!, next = !on
    setOn(next); localStorage.setItem('music', next ? 'on' : 'off')
    if (next) el.play().catch(() => setOn(false)); else el.pause()
  }
  // a remembered "on" still needs one gesture before browsers allow sound: resume on the first one
  useEffect(() => {
    if (!on) return
    const el = a.current!, go = () => { el.play().catch(() => {}) }
    window.addEventListener('pointerdown', go, { once: true }); window.addEventListener('keydown', go, { once: true }); window.addEventListener('wheel', go, { once: true })
    return () => { window.removeEventListener('pointerdown', go); window.removeEventListener('keydown', go); window.removeEventListener('wheel', go) }
  }, [])
  return (
    <>
      <audio ref={a} src="/audio/bgm.mp3" loop preload="none" />
      <button className="music-btn" onClick={toggle} aria-pressed={on} aria-label={on ? 'Turn music off' : 'Turn music on'}>{on ? 'Sound on' : 'Sound off'}</button>
    </>
  )
}
