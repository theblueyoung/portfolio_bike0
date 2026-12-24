import { useEffect, useRef } from 'react'
import { useUi } from '../store/journey'

/** Soft snow-like flakes that spill from the cursor and drift down while the mouse moves (sections only; off under reduced motion). */
export default function CursorFlakes() {
  const cv = useRef<HTMLCanvasElement>(null)
  const reduced = useUi((s) => s.reduced)
  useEffect(() => {
    if (reduced) return
    const c = cv.current!, g = c.getContext('2d')!
    const fit = () => { c.width = innerWidth; c.height = innerHeight }
    fit(); addEventListener('resize', fit)
    const fl: { x: number; y: number; vx: number; vy: number; r: number; a: number }[] = []
    let lx = -1, ly = -1, raf = 0
    const move = (e: PointerEvent) => {
      if (lx >= 0 && Math.hypot(e.clientX - lx, e.clientY - ly) < 6) return
      lx = e.clientX; ly = e.clientY
      for (let i = 0; i < 2 && fl.length < 90; i++) fl.push({ x: lx + (Math.random() - .5) * 14, y: ly + (Math.random() - .5) * 14, vx: (Math.random() - .5) * 0.8, vy: 0.3 + Math.random() * 0.8, r: 1 + Math.random() * 2.2, a: 1 })
    }
    addEventListener('pointermove', move, { passive: true })
    const tick = () => {
      g.clearRect(0, 0, c.width, c.height)
      for (let i = fl.length - 1; i >= 0; i--) {
        const f = fl[i]; f.x += f.vx + Math.sin(f.y * .03) * .3; f.y += f.vy; f.a -= 0.008
        if (f.a <= 0) { fl.splice(i, 1); continue }
        g.beginPath(); g.fillStyle = `rgba(150,120,235,${f.a * .8})`; g.arc(f.x, f.y, f.r, 0, 6.283); g.fill()
      }
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => { cancelAnimationFrame(raf); removeEventListener('resize', fit); removeEventListener('pointermove', move) }
  }, [reduced])
  return <canvas ref={cv} className="flakes" aria-hidden />
}
