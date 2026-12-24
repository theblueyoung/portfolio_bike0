import { useEffect } from 'react'
import { journey, LAT_MAX, steer, useUi } from '../store/journey'
import { SPEED_SCALE } from '../scene/path'
import { isOverlayTarget } from '../ui/a11y'
import { go } from './useHash'
import { skipWalk, inputLocked, story, flight, flightAwaiting, releaseFlight } from '../store/story'

/** PM-FLIGHT: thresholds for the post-bridge left gesture (and its forward alternative). Only gestures begun after the hold count (no inertial tails). */
const GESTURE_GAP_MS = 260 // a wheel quiet gap this long starts a new gesture
const LEFT_WHEEL_PX = 36, FWD_WHEEL_PX = 48, LEFT_DRAG_PX = 60, FWD_SWIPE_PX = 56
const leftHeld = () => flightAwaiting('left')
const freshSince = (t0: number) => t0 > flight.heldAt

/** Input adds velocity impulses (progress/s). Rig integrates them with friction → speed follows scroll speed, coasts to a stop. */
const WHEEL_K = 0.00015 * SPEED_SCALE // per px of wheel delta (scaled so world speed is path-length independent)
const TOUCH_K = 0.0004 * SPEED_SCALE // per px of touch drag
const KEY_DV = 0.02 * SPEED_SCALE
/** Touch flick: a quick throw coasts further than a slow drag of the same length. Fed in over feedMs so the speed cap does not clip it. */
export const FLICK = { window: 80, k: 0.07, capPx: 260, feedMs: 300 }
export interface TouchSample { t: number; y: number; x: number }
/** pure: extra drag-equivalent px for a release at `now` (positive = forward / swipe up); 0 for sideways (steering) throws. */
export function flickPx(samples: TouchSample[], now: number) {
  const recent = samples.filter((s) => now - s.t <= FLICK.window)
  if (recent.length < 2) return 0 // finger rested before lifting: no throw
  const a = recent[0], b = recent[recent.length - 1], dt = (b.t - a.t) / 1000
  if (dt <= 0 || Math.abs(b.x - a.x) > Math.abs(b.y - a.y)) return 0
  return Math.max(-FLICK.capPx, Math.min(FLICK.capPx, ((a.y - b.y) / dt) * FLICK.k))
}

/** Shared with Rig. Angular offsets persist on release until the next ride or jump. */
export const inspection = { ready: false, active: false, yaw: 0, pitch: 0 }

function bindInspection() {
  let owner: HTMLCanvasElement | null = null
  let id = -1, x = 0, y = 0
  const allowed = () => inspection.ready && !inputLocked() &&!journey.fast && Math.abs(journey.impulse) < 1e-5
  const end = () => {
    if (owner?.hasPointerCapture(id)) owner.releasePointerCapture(id)
    owner = null
    id = -1
  }
  const down = (e: PointerEvent) => {
    if (true as boolean) return // owner 12/18: right-button look-around is off for now
    if (e.pointerType !== 'mouse' || e.button !== 2 || !(e.target instanceof HTMLCanvasElement) || !allowed()) return
    e.preventDefault()
    owner = e.target
    id = e.pointerId
    owner.setPointerCapture(id)
    x = e.clientX
    y = e.clientY
    inspection.active = true
  }
  const move = (e: PointerEvent) => {
    if (!owner || e.pointerId !== id) return
    if (!(e.buttons & 2) || !allowed() || !inspection.active) return end()
    const yaw = inspection.yaw - (e.clientX - x) * 0.009
    inspection.yaw = Math.atan2(Math.sin(yaw), Math.cos(yaw))
    inspection.pitch = Math.max(-0.12, Math.min(0.88, inspection.pitch + (e.clientY - y) * 0.006))
    x = e.clientX
    y = e.clientY
  }
  const release = (e: PointerEvent) => { if (e.pointerId === id) end() }
  const context = (e: MouseEvent) => {
    if (owner || (e.target instanceof HTMLCanvasElement && allowed())) e.preventDefault()
  }
  const select = (e: Event) => { if (owner) e.preventDefault() }
  const controller = new AbortController()
  const opts = { signal: controller.signal }
  window.addEventListener('pointerdown', down, opts)
  window.addEventListener('pointermove', move, opts)
  window.addEventListener('pointerup', release, opts)
  window.addEventListener('pointercancel', release, opts)
  window.addEventListener('lostpointercapture', release, opts)
  window.addEventListener('blur', end, opts)
  window.addEventListener('contextmenu', context, opts)
  document.addEventListener('selectstart', select, opts)
  return () => { controller.abort(); end() }
}

/** A trackpad keeps sending momentum wheel events after the fingers lift. Events closer than this are one stream; after an
 *  overlay closes, the rest of a stream that was scrolling it is dropped (PM-KEY-I). */
export const WHEEL_STREAM_GAP = 250 // ms
export const continuesStream = (t: number, prev: number, gap = WHEEL_STREAM_GAP) => t - prev < gap
// tracked even while the hook is disabled (overlay open), so the hand-over can be detected
let lastWheelAt = -1e9, prevWheelAt = -1e9
if (typeof window !== 'undefined') window.addEventListener('wheel', (e) => { prevWheelAt = lastWheelAt; lastWheelAt = e.timeStamp }, { passive: true, capture: true })
/** read by Rig: while ride input is off (an overlay / the menu is open) a pending Reduced-Motion goal is dropped */
export const rideInput = { on: false }

export function useInput(enabled: boolean) {
  useEffect(() => {
    if (!enabled) return
    rideInput.on = true
    const unbind = bindInspection()
    // leftovers from the overlay that just closed must not drive the ride
    let wheelLatch = continuesStream(performance.now(), lastWheelAt) // a momentum stream still running from the overlay
    let staleRepeat = true // auto-repeat of a key that was already held when the overlay closed
    let skip = false, active = false // gesture not the ride's (started on an overlay / became a pinch); finger down since our start
    let samples: TouchSample[] = [], raf = 0
    const stopFeed = () => { if (raf) cancelAnimationFrame(raf); raf = 0 }
    const feed = (total: number) => {
      stopFeed()
      let done = 0; const t0 = performance.now()
      const step = (now: number) => {
        if (journey.fast || inputLocked()) { raf = 0; return } // a Skip / jump / scripted beat took over
        const k = Math.min(1, (now - t0) / FLICK.feedMs), want = total * k
        journey.impulse += want - done; done = want
        raf = k < 1 ? requestAnimationFrame(step) : 0
      }
      raf = requestAnimationFrame(step)
    }
    const push = (dv: number) => {
      stopFeed() // any new input takes over from a running flick
      const ui = useUi.getState()
      if (!ui.started) { if (dv <= 0) return; ui.setStarted(true); skipWalk(); go('#about'); return } // intro (first person, nobody in view): the first forward input brings in the bike + the About card; scrolling on from there starts the ride
      if (!useUi.getState().scrolled) useUi.getState().setScrolled()
      if (inputLocked()) return // intro walk (8 s) and scripted beats: no riding
      if (journey.fast) { journey.fast = false; journey.velocity = 0 } // user input cancels Skip
      journey.impulse += dv
    }
    // steering: while the wheel is in use (and ~1.2 s after), the bike follows the pointer across the road; ←/→ steer too
    let lastWheel = -1e9, px = innerWidth / 2
    // PM-FLIGHT left hold: wheel gesture (start time + accumulated deltas), touch and left-button pointer gesture origins
    const g = { t0: 0, x: 0, y: 0, used: false }
    const tg = { t0: 0, x: 0, y: 0 }, pg = { t0: 0, x: 0, y: 0, id: -1 }
    const steerAt = (x: number) => { if (useUi.getState().started && !inputLocked()) steer.target = Math.max(-LAT_MAX, Math.min(LAT_MAX, (x / innerWidth * 2 - 1) * LAT_MAX * 1.25)) }
    const pdown = (e: PointerEvent) => { if (e.button === 0 && e.pointerType === 'mouse' && e.target instanceof HTMLCanvasElement) { pg.t0 = performance.now(); pg.x = e.clientX; pg.y = e.clientY; pg.id = e.pointerId } }
    const pup = (e: PointerEvent) => { if (e.pointerId === pg.id) pg.id = -1 }
    const mouse = (e: PointerEvent) => {
      px = e.clientX
      if (pg.id === e.pointerId && (e.buttons & 1) && leftHeld() && freshSince(pg.t0)) { // pointer drag to the left
        const dx = e.clientX - pg.x, dy = e.clientY - pg.y
        if (dx < -LEFT_DRAG_PX && Math.abs(dx) > Math.abs(dy) * 1.2 && releaseFlight('left')) pg.id = -1
        return
      }
      if (e.pointerType === 'mouse' && !(e.buttons & 2) && performance.now() - lastWheel < 1200) steerAt(px)
    }
    const wheel = (e: WheelEvent) => {
      if (isOverlayTarget(e.target)) return
      if (wheelLatch) { if (continuesStream(e.timeStamp, prevWheelAt)) { e.preventDefault(); return } wheelLatch = false }
      const now = performance.now()
      if (now - lastWheel > GESTURE_GAP_MS) { g.t0 = now; g.x = 0; g.y = 0; g.used = false }
      lastWheel = now
      if (leftHeld()) { // after the bridge: a fresh sideways trackpad / tilt-wheel gesture turns left; a fresh forward scroll also continues
        e.preventDefault()
        const k = e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 400 : 1
        g.x += e.deltaX * k; g.y += e.deltaY * k
        if (!g.used && freshSince(g.t0)) {
          const side = Math.abs(g.x) > Math.abs(g.y) && Math.abs(g.x) > LEFT_WHEEL_PX
          if ((side || g.y > FWD_WHEEL_PX) && releaseFlight('left')) g.used = true
        }
        return
      }
      steerAt(px)
      if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) { e.preventDefault(); if (!inputLocked()) steer.target = Math.max(-LAT_MAX, Math.min(LAT_MAX, steer.target + e.deltaX * 0.01)); return } // sideways trackpad / tilt wheel
      e.preventDefault(); const dy = e.deltaMode === 1 ? e.deltaY * 33 : e.deltaMode === 2 ? e.deltaY * 400 : e.deltaY; push(Math.max(-400, Math.min(400, dy)) * WHEEL_K) }
    let ty = 0, tx = 0
    const ts = (e: TouchEvent) => {
      if (e.touches.length > 1) { skip = true; samples = []; return } // second finger down: let the browser pinch-zoom
      skip = isOverlayTarget(e.target); active = !skip; if (skip) return
      ty = e.touches[0].clientY; tx = e.touches[0].clientX; tg.t0 = performance.now(); tg.x = tx; tg.y = ty; stopFeed(); samples = [{ t: e.timeStamp, y: ty, x: tx }] }
    const tm = (e: TouchEvent) => {
      if (skip || e.touches.length > 1) { skip = true; return } // no preventDefault: native scroll / pinch-zoom
      if (!active) return // a finger already down before the ride input came back: no jump from its old start
      if (story.phase === 'gallery') return; e.preventDefault(); // gallery pans natively
      const y = e.touches[0].clientY, x = e.touches[0].clientX
      if (leftHeld()) { // after the bridge: swipe left turns into the left path; swipe up (forward) also continues
        const dx = x - tg.x, dy = y - tg.y
        if (freshSince(tg.t0) && ((dx < -LEFT_DRAG_PX && Math.abs(dx) > Math.abs(dy)) || (-dy > FWD_SWIPE_PX && Math.abs(dy) > Math.abs(dx)))) { releaseFlight('left'); tg.t0 = 0 }
        ty = y; tx = x; return
      }
      push((ty - y) * TOUCH_K); ty = y
      samples.push({ t: e.timeStamp, y, x }); if (samples.length > 24) samples.shift()
      if (!inputLocked()) steer.target = Math.max(-LAT_MAX, Math.min(LAT_MAX, steer.target + (x - tx) * 6 * LAT_MAX / innerWidth)); tx = x } // sideways drag steers (a third of the screen width crosses the road)
    const FWD = ['ArrowUp', 'PageDown', ' '], BACK = ['ArrowDown', 'PageUp']
    let drive: { key: string; dv: number } | null = null, driveId: number | undefined
    const key = (e: KeyboardEvent) => {
      if (isOverlayTarget(e.target)) return // arrows / space scroll the focused overlay
      if (e.repeat && staleRepeat) { if (['ArrowDown', 'PageDown', ' ', 'ArrowUp', 'PageUp'].includes(e.key)) e.preventDefault(); return }
      if (!e.repeat) staleRepeat = false
      if (leftHeld() && (e.key === 'ArrowLeft' || FWD.includes(e.key))) { e.preventDefault(); if (!e.repeat) releaseFlight('left'); return }
      // HELD-DRIVE: Up = forward. The OS only auto-repeats the last key pressed, so adding Left / Right used to cut the forward repeats and
      // stop the bike; a held drive key now feeds itself on a timer until it is released, whatever else is pressed.
      const dv = FWD.includes(e.key) ? KEY_DV : BACK.includes(e.key) ? -KEY_DV : 0
      if (dv) { e.preventDefault(); if (!e.repeat) { push(dv); drive = { key: e.key, dv }; driveId ??= window.setInterval(() => { if (drive) push(drive.dv) }, 33) } }
      else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); steer.key = e.key === 'ArrowLeft' ? -1 : 1 }
    }
    const stopDrive = () => { drive = null; if (driveId !== undefined) { clearInterval(driveId); driveId = undefined } }
    const keyUp = (e: KeyboardEvent) => { if (drive?.key === e.key) stopDrive(); if ((e.key === 'ArrowLeft' && steer.key < 0) || (e.key === 'ArrowRight' && steer.key > 0)) steer.key = 0 }
    const blur = () => { steer.key = 0; stopDrive() }
    window.addEventListener('wheel', wheel, { passive: false })
    window.addEventListener('touchstart', ts, { passive: true })
    window.addEventListener('touchmove', tm, { passive: false })
    const te = (e: TouchEvent) => {
      if (e.touches.length) return
      const was = active; active = false
      if (skip || !was) { skip = false; samples = []; return }
      const ui = useUi.getState(), px = flickPx(samples, e.timeStamp); samples = []
      if (px && ui.started && !ui.reduced && !journey.fast && !inputLocked() && !leftHeld() && story.phase !== 'gallery') feed(px * TOUCH_K)
    }
    window.addEventListener('touchend', te, { passive: true })
    window.addEventListener('keydown', key)
    window.addEventListener('keyup', keyUp); window.addEventListener('blur', blur); window.addEventListener('pointermove', mouse)
    window.addEventListener('pointerdown', pdown); window.addEventListener('pointerup', pup); window.addEventListener('pointercancel', pup)
    return () => {
      unbind()
      window.removeEventListener('wheel', wheel); window.removeEventListener('touchstart', ts)
      window.removeEventListener('touchmove', tm); window.removeEventListener('touchend', te); stopFeed(); window.removeEventListener('keydown', key)
      window.removeEventListener('keyup', keyUp); window.removeEventListener('blur', blur); window.removeEventListener('pointermove', mouse); steer.key = 0; stopDrive()
      window.removeEventListener('pointerdown', pdown); window.removeEventListener('pointerup', pup); window.removeEventListener('pointercancel', pup)
      // disabled = an overlay / the menu opened: the ride pauses, nothing coasts behind it or after it closes (Skip /
      // chapter jumps — journey.fast — keep going). The flight's left-turn wait (leftHeld) is story state and stays.
      rideInput.on = false
      if (!journey.fast) { journey.impulse = 0; journey.velocity = 0 }
    }
  }, [enabled])
}
