import { useEffect } from 'react'
import { isOverlayTarget } from '../ui/a11y'
import { journey, useUi } from '../store/journey'
import { SPEED_SCALE } from '../scene/path'

/** Input adds velocity impulses (progress/s). Rig integrates them with friction → speed follows scroll speed, coasts to a stop. */
const WHEEL_K = 0.00015 * SPEED_SCALE // per px of wheel delta (scaled so world speed is path-length independent)
const TOUCH_K = 0.0004 * SPEED_SCALE // per px of touch drag
const KEY_DV = 0.02 * SPEED_SCALE

/** Touch flick: on release, the finger's speed over the last FLICK_WINDOW ms adds a bounded extra impulse, so a quick
 *  throw coasts further than a slow drag of the same length (native-scroll feel). Distance-based impulse is unchanged. */
export const FLICK = { window: 80, k: 0.07, capPx: 260, feedMs: 300 } // k: s (px/s → px), cap in px of drag-equivalent
// feedMs: the boost is fed in over this time instead of at once. A fast swipe already has the bike at V_MAX (Rig clamps
// velocity and drops excess impulse), so a one-shot boost would be clipped away; feeding it keeps top speed for longer.
export interface TouchSample { t: number; y: number }
/** pure: extra drag-equivalent px for a release at `now` (positive = forward / swipe up). 0 under Reduced Motion. */
export function flickPx(samples: TouchSample[], now: number, reduced: boolean) {
  if (reduced || samples.length < 2) return 0
  const recent = samples.filter((s) => now - s.t <= FLICK.window)
  if (recent.length < 2) return 0 // finger rested before lifting: no throw
  const a = recent[0], b = recent[recent.length - 1]
  const dt = (b.t - a.t) / 1000
  if (dt <= 0) return 0
  const v = (a.y - b.y) / dt // px/s, up = forward
  return Math.max(-FLICK.capPx, Math.min(FLICK.capPx, v * FLICK.k))
}

export function useInput(enabled: boolean) {
  useEffect(() => {
    if (!enabled) return
    const push = (dv: number) => {
      stopFeed() // any new wheel / key / touch input takes over from a running flick
      const ui = useUi.getState()
      if (!ui.started) { if (dv <= 0) return; ui.setStarted(true) } // intro: only a forward (down / swipe up / ↓) input starts the ride
      if (journey.fast) { journey.fast = false; journey.velocity = 0 } // user input cancels Skip
      journey.impulse += dv
      if (!useUi.getState().scrolled) useUi.getState().setScrolled()
    }
    // input that starts on an overlay (works / sections / menu) is theirs: native scrolling, no ride. App also disables
    // this hook while an overlay is open; the guard keeps that true for any overlay added later.
    const wheel = (e: WheelEvent) => { if (isOverlayTarget(e.target)) return; e.preventDefault(); const dy = e.deltaMode === 1 ? e.deltaY * 33 : e.deltaMode === 2 ? e.deltaY * 400 : e.deltaY; push(Math.max(-400, Math.min(400, dy)) * WHEEL_K) }
    let ty = 0
    let samples: TouchSample[] = []
    let skip = false // current gesture is not the ride's: started on an overlay, or became a pinch-zoom (two fingers)
    let raf = 0
    const stopFeed = () => { if (raf) cancelAnimationFrame(raf); raf = 0 }
    const feed = (total: number) => {
      stopFeed()
      let done = 0, last = performance.now(); const t0 = last
      const step = (now: number) => {
        if (journey.fast) { raf = 0; return } // a Skip / chapter jump took over
        const k = Math.min(1, (now - t0) / FLICK.feedMs), want = total * k
        if (now > last) { journey.impulse += want - done; done = want; last = now }
        raf = k < 1 ? requestAnimationFrame(step) : 0
      }
      raf = requestAnimationFrame(step)
    }
    const ts = (e: TouchEvent) => {
      if (e.touches.length > 1) { skip = true; samples = []; return } // second finger down: let the browser zoom
      skip = isOverlayTarget(e.target); if (skip) return
      stopFeed(); ty = e.touches[0].clientY; samples = [{ t: e.timeStamp, y: ty }]
    }
    const tm = (e: TouchEvent) => {
      if (skip || e.touches.length > 1) { skip = true; return } // no preventDefault: native scroll / pinch-zoom
      e.preventDefault(); const y = e.touches[0].clientY; push((ty - y) * TOUCH_K); ty = y
      samples.push({ t: e.timeStamp, y }); if (samples.length > 24) samples.shift()
    }
    const te = (e: TouchEvent) => {
      if (e.touches.length) return
      if (skip) { skip = false; samples = []; return }
      const px = flickPx(samples, e.timeStamp, useUi.getState().reduced); samples = []
      if (px && useUi.getState().started && !journey.fast) feed(px * TOUCH_K) // only once riding; never fights a Skip/jump
    }
    const key = (e: KeyboardEvent) => {
      if (isOverlayTarget(e.target)) return // arrows / space scroll the focused overlay
      if (['ArrowDown', 'PageDown', ' '].includes(e.key)) { e.preventDefault(); push(KEY_DV) }
      else if (['ArrowUp', 'PageUp'].includes(e.key)) { e.preventDefault(); push(-KEY_DV) }
    }
    window.addEventListener('wheel', wheel, { passive: false })
    window.addEventListener('touchstart', ts, { passive: true })
    window.addEventListener('touchmove', tm, { passive: false })
    window.addEventListener('touchend', te, { passive: true })
    window.addEventListener('keydown', key)
    return () => {
      window.removeEventListener('wheel', wheel); window.removeEventListener('touchstart', ts)
      window.removeEventListener('touchmove', tm); window.removeEventListener('touchend', te); window.removeEventListener('keydown', key); stopFeed()
    }
  }, [enabled])
}
