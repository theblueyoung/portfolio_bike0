/** Touch flick inertia (useInput.flickPx): pure checks. Wheel/keyboard paths are untouched (checked in the browser run). */
import { flickPx, FLICK, type TouchSample } from '../src/hooks/useInput.ts'

let fail = 0
const ok = (c: boolean, m: string) => { console.log((c ? 'PASS  ' : 'FAIL  ') + m); if (!c) fail++ }
// a straight swipe of `dy` px (up = positive) over `ms`, sampled every 16 ms, released `hold` ms after the last move
const swipe = (dy: number, ms: number, hold = 0) => {
  const s: TouchSample[] = []; const n = Math.max(2, Math.round(ms / 16))
  for (let i = 0; i <= n; i++) s.push({ t: 1000 + (ms * i) / n, y: 600 - (dy * i) / n })
  return { s, now: 1000 + ms + hold }
}
const fast = swipe(300, 150), slow = swipe(300, 900)
const f = flickPx(fast.s, fast.now, false), sl = flickPx(slow.s, slow.now, false)
ok(f > 0 && sl > 0, `forward swipes add forward impulse (fast ${f.toFixed(1)} px, slow ${sl.toFixed(1)} px)`)
ok(f > sl * 4, 'a quick throw adds much more than a slow drag of the same length')
const back = swipe(-300, 150); ok(flickPx(back.s, back.now, false) < 0, 'downward flick goes backwards (reverse supported)')
const huge = swipe(800, 60); ok(flickPx(huge.s, huge.now, false) === FLICK.capPx, `capped at ${FLICK.capPx} px`)
const held = swipe(300, 150, 120); ok(flickPx(held.s, held.now, false) === 0, 'finger rested > window before lifting: no throw')
ok(flickPx(fast.s, fast.now, true) === 0, 'Reduced Motion: off')
ok(flickPx([{ t: 0, y: 0 }], 10, false) === 0 && flickPx([], 0, false) === 0, 'tap / no movement: 0')
// only the last FLICK.window ms counts: a slow start then a fast finish should read the fast part
const mixed: TouchSample[] = [...swipe(100, 600).s, ...swipe(200, 80).s.map((p) => ({ t: p.t + 600, y: p.y - 100 }))]
ok(flickPx(mixed, 1000 + 680, false) > sl * 3, 'uses release velocity (last ~80 ms), not the average')
console.log(fail ? `\n${fail} failed` : '\nall checks passed'); if (fail) process.exit(1)
