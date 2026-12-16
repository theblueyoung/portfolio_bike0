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
/** pure: feed time after a frame of `dtMs` — at most 50 ms per frame, so a background tab / bfcache pause in the middle
 *  of a flick continues the feed instead of dumping the rest at once (where the speed cap would throw it away) */
export const feedElapsed = (elapsed: number, dtMs: number) => elapsed + Math.min(Math.max(dtMs, 0), 50)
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

/** A trackpad keeps sending "momentum" wheel events for a second or two after the fingers lift. Events closer together
 *  than this belong to one stream; after an overlay closes, the rest of a stream that was scrolling it is dropped. */
export const WHEEL_STREAM_GAP = 250 // ms
/** pure: is a wheel event at `t` still part of the stream whose previous event was at `prev`? */
export const continuesStream = (t: number, prev: number, gap = WHEEL_STREAM_GAP) => t - prev < gap
// wheel timing is tracked even while the hook is disabled (overlay open), so the hand-over can be detected
let lastWheelAt = -1e9, prevWheelAt = -1e9
if (typeof window !== 'undefined') window.addEventListener('wheel', (e) => { prevWheelAt = lastWheelAt; lastWheelAt = e.timeStamp }, { passive: true, capture: true })

export function useInput(enabled: boolean) {
  useEffect(() => {
    if (!enabled) return
    // Leftovers from the overlay that just closed must not drive the ride:
    let wheelLatch = continuesStream(performance.now(), lastWheelAt) // a momentum stream still running from the overlay
    let staleRepeat = true // auto-repeat of a key that was already held when the overlay closed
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
    const wheel = (e: WheelEvent) => {
      if (isOverlayTarget(e.target)) return
      if (wheelLatch) { if (continuesStream(e.timeStamp, prevWheelAt)) { e.preventDefault(); return } wheelLatch = false }
      e.preventDefault(); const dy = e.deltaMode === 1 ? e.deltaY * 33 : e.deltaMode === 2 ? e.deltaY * 400 : e.deltaY; push(Math.max(-400, Math.min(400, dy)) * WHEEL_K)
    }
    let ty = 0
    let active = false // a ride gesture began with a touchstart this hook saw (not a finger that was down before it enabled)
    let samples: TouchSample[] = []
    let skip = false // current gesture is not the ride's: started on an overlay, or became a pinch-zoom (two fingers)
    let raf = 0
    const stopFeed = () => { if (raf) cancelAnimationFrame(raf); raf = 0 }
    const feed = (total: number) => {
      stopFeed()
      let done = 0, elapsed = 0, last = performance.now()
      const step = (now: number) => {
        if (journey.fast) { raf = 0; return } // a Skip / chapter jump took over
        elapsed = feedElapsed(elapsed, now - last); last = now
        const k = Math.min(1, elapsed / FLICK.feedMs), want = total * k
        journey.impulse += want - done; done = want
        raf = k < 1 ? requestAnimationFrame(step) : 0
      }
      raf = requestAnimationFrame(step)
    }
    const ts = (e: TouchEvent) => {
      if (e.touches.length > 1) { skip = true; samples = []; return } // second finger down: let the browser zoom
      skip = isOverlayTarget(e.target); active = !skip; if (skip) return
      stopFeed(); ty = e.touches[0].clientY; samples = [{ t: e.timeStamp, y: ty }]
    }
    const tm = (e: TouchEvent) => {
      if (skip || e.touches.length > 1) { skip = true; return } // no preventDefault: native scroll / pinch-zoom
      if (!active) return // finger already down when the overlay closed: its stale start point would make a jump
      e.preventDefault(); const y = e.touches[0].clientY; push((ty - y) * TOUCH_K); ty = y
      samples.push({ t: e.timeStamp, y }); if (samples.length > 24) samples.shift()
    }
    const te = (e: TouchEvent) => {
      if (e.touches.length) return
      const was = active; active = false
      if (skip || !was) { skip = false; samples = []; return }
      const px = flickPx(samples, e.timeStamp, useUi.getState().reduced); samples = []
      if (px && useUi.getState().started && !journey.fast) feed(px * TOUCH_K) // only once riding; never fights a Skip/jump
    }
    const key = (e: KeyboardEvent) => {
      if (isOverlayTarget(e.target)) return // arrows / space scroll the focused overlay
      if (e.repeat && staleRepeat) { if (['ArrowDown', 'PageDown', ' ', 'ArrowUp', 'PageUp'].includes(e.key)) e.preventDefault(); return }
      if (!e.repeat) staleRepeat = false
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
      // disabled = an overlay / the menu opened: the ride pauses, so nothing coasts on behind it or after it closes
      // (deliberate Skip / chapter jumps — journey.fast — keep going)
      if (!journey.fast) { journey.impulse = 0; journey.velocity = 0 }
    }
  }, [enabled])
}
