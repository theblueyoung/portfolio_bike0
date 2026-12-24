import { create } from 'zustand'
import { journey, useUi } from './journey'
import { tAtZ, tAtWorldZ, RIVER, SYD_T, T_STOP, T_PASS, T_END, LENGTH, speedMul } from '../scene/path'
import { film, FILM_END, FILM_SEEK, FILM_START_SPEED } from '../scene/RouteFilm'
import { CHAPTERS } from '../data/chapters'

/**
 * Story beats on top of the free ride (all driven from Rig's frame loop, so they stay in step with journey.current):
 * intro walk lock (8 s) → ride → rolling first-person approach (no stop: eases from the rider's speed down to FILM_START_SPEED) through the gate →
 * automatic route film (phase 'flight', film.active) → stop in the room → 'done' + story.room (input locked, Thank you; the menu restarts).
 * The gallery is no longer a stop on the way: it opens from the menu (useStory.gallery).
 * `story` is hot per-frame state (plain object); `useStory` only carries what React needs.
 */
export type Phase = 'ride' | 'stop' | 'pass' | 'gallery' | 'flight' | 'land' | 'contact' | 'done'

export const WALK_LOCK_S = 3.4 // owner 12/18: no walk; the opening is a first-person view that pulls back behind the rider (was 8 // 2 s welcome + 6 s WalkMount (Glb.tsx WALK_AT / WALK_LEN)
export const STORY = {
  tStop: T_STOP, tPass: T_PASS, tLand: tAtZ(-1345), // legacy stop 10 m before the gate centre; the pass ends 10 m past it (= film origin)
  tAuto: Math.max(tAtWorldZ(RIVER.zSouth), tAtWorldZ(RIVER.zNorth)), // owner 12/24: from the end of the Han bridge the rider rides by itself (first person) up to the gate
  tApproach: T_STOP - 70 / LENGTH, // the rolling first-person approach starts ~120 m before the gate (≈5 s of easing from full speed)
  floor: SYD_T[1], // legacy: after the old flight the bike could not roll back into the transition window
  stopHold: 0.9, pass: 4.2, swapVeil: 0.45, gather: 2.4, fly: 8.5, land: 1.8, hover: 1.2, height: 26,
}

/** seek: pending film time for a jump (-1 = derive from the jump target); kick: decaying white veil that masks world ↔ film swaps */
export const story = { phase: 'ride' as Phase, pt: 0, from: 0, v0: 0, dur: 0, u: 0, lift: 0, pitch: 0, cloud: 0, wash: 0, camW: 0, fp: false, auto: false, about: 0, room: false, seek: -1, kick: 0 }
/**
 * works: in-flight works carousel (film held at FLIGHT.works, first person, before the cloud whiteout) — separate from the menu `gallery`.
 * cue: legacy field, always null — the left turn after the bridge is automatic (no hold, no gesture cue).
 */
export const useStory = create<{ phase: Phase; walk: boolean; room: boolean; gallery: boolean; works: boolean; contact: boolean; cue: 'left' | null }>(() => ({
  phase: 'ride', walk: false, room: false, gallery: false, works: false, contact: false, cue: null,
}))

/**
 * PM-FLIGHT film pacing (film seconds). Camera / geometry of the left path belong to RouteFilm (path worker); this only drives film.time.
 *  works: hold for the works carousel, before the cloud whiteout at FILM_CUT[0]
 *  fast: smooth 1.26× cruise between t3 and t37 (Seoul climb / clouds unchanged)
 *  sydney: [in0, in1, out0, out1] — the cruise rises 1.26× → sydneyRate (3.78×, triple) over in0–in1 (arriving over Bondi), holds it
 *          along the straight through the bridge (z=-447 at t≈31.9), then tapers smoothly over out0–out1 for the automatic quarter
 *          turn (t36–40); with the `fast` taper the rate is back to exactly 1× at t37 → original home timing
 *  left: legacy (-1 = no hold): the manual left hold is gone, the turn is part of the route
 */
export const FLIGHT = { works: 0.6, /* owner 12/24: the works appear straight after the gate, over plain cloud */ contact: 31.2, /* owner: Contact Me under the Harbour Bridge */ left: -1, fast: [3, 37] as const, rate: 1.51, sydney: [5, 7.5, 32, 36] as const, sydneyRate: 2.4, /* owner 12/18: slower over Sydney (was 3.78) */ approach: 1.6, accel: 1.4, armMs: 650 }
/** hot film pacing state: rate = current film speed multiplier; hold = film time being waited at (-1 none); done flags = holds already passed
 *  (leftDone is legacy and always true) */
export const flight = { ramp: 1, rate: 1, hold: -1, worksDone: false, creep: 0, contactDone: false, leftDone: true, heldAt: 0 }

/** the cue is always null now; a stale value from an older build / hot reload is cleared */
const setUi = (works: boolean, contact = false) => {
  const s = useStory.getState()
  if (s.works !== works || s.contact !== contact || s.cue !== null) useStory.setState({ works, contact, cue: null })
}
/** true while the works hold waits for the user (and the arm delay since it began has elapsed: avoids inertial wheel tails skipping it).
 *  'left' is kept for callers' compatibility and is never awaited. */
export const flightAwaiting = (kind: 'works' | 'left' | 'contact') => {
  if (kind === 'left' || story.phase !== 'flight' || !film.active) return false
  const at = FLIGHT[kind]
  return flight.hold === at && film.time >= at - 1e-3 && performance.now() - flight.heldAt > FLIGHT.armMs
}
/** user released the works hold (fresh forward input in the carousel): the film continues from the same time. 'left' is a no-op (false). */
export function releaseFlight(kind: 'works' | 'left' | 'contact') {
  if (!flightAwaiting(kind)) return false
  if (kind === 'contact') flight.contactDone = true; else flight.worksDone = true
  flight.hold = -1; flight.ramp = 0 // accelerates smoothly from rest
  setUi(false)
  return true
}
function resetFlight(time: number) {
  flight.ramp = 1; flight.rate = 1; flight.hold = -1; flight.heldAt = 0; flight.creep = 0
  flight.worksDone = time > FLIGHT.works + 1e-3
  flight.contactDone = time > FLIGHT.contact + 1e-3
  flight.leftDone = true
  setUi(false)
}

export function setPhase(p: Phase) {
  story.phase = p; story.pt = 0
  journey.impulse = 0; journey.velocity = 0
  if (p !== 'flight') { flight.hold = -1; setUi(false) }
  useStory.setState({ phase: p })
}
const setRoom = (v: boolean) => { story.room = v; if (useStory.getState().room !== v) useStory.setState({ room: v }) }
export const storyFree = () => !useStory.getState().walk && (story.phase === 'ride' || (story.phase === 'done' && !story.room))
/** input is ignored during the intro walk, every scripted beat, the film and the final room */
/** owner 12/24: the route runs by itself up to the end of the left curve; from there on the visitor scrolls the street (film time follows the wheel) */
export const MANUAL_T = 1e9 // owner 12/24: after Get in touch the whole film flies on by itself (manual ride removed)
export const manualFilm = () => film.active && story.phase === 'flight' && film.time >= MANUAL_T - 1e-3
export const inputLocked = () => !storyFree() && !manualFilm()

// ---------- gallery (menu)
export const openGallery = () => useStory.setState({ gallery: true })
export const closeGallery = () => useStory.setState({ gallery: false })

// ---------- intro walk lock
let walkT0 = -1, walkTimer = 0
const endWalk = () => { clearTimeout(walkTimer); useStory.setState({ walk: false }) }
/** seconds since the ride started (-1 before; 99 with reduced motion = no walk) */
export const walkElapsed = () => (walkT0 < 0 ? -1 : useUi.getState().reduced ? 99 : (performance.now() - walkT0) / 1000)
/** About → scroll on: the lens drops back into the rider's eyes and pulls out behind them again (first person → third person) */
export const replayWalk = () => {
  if (useUi.getState().reduced || walkT0 < 0) return
  clearTimeout(walkTimer); walkT0 = performance.now()
  useStory.setState({ walk: true }); walkTimer = window.setTimeout(endWalk, WALK_LOCK_S * 1000)
}
export const skipWalk = () => { if (useStory.getState().walk) { walkT0 = performance.now() - WALK_LOCK_S * 1000; endWalk() } } // menu jump / Skip: camera still eases out
useUi.subscribe((s) => {
  if (s.started && walkT0 < 0) {
    walkT0 = performance.now()
    if (!s.reduced) { useStory.setState({ walk: true }); walkTimer = window.setTimeout(endWalk, WALK_LOCK_S * 1000) }
  } else if (!s.started && walkT0 >= 0) { walkT0 = -1; endWalk() }
})

// ---------- scripted beats
const sm = (x: number) => { const c = Math.min(1, Math.max(0, x)); return c * c * (3 - 2 * c) }

/** 0..1: how much to brighten the exposure, from the run into the gate until the clouds have passed */
export const gateLight = () => story.phase === 'pass' ? sm(story.pt / 1.5) : film.active ? 1 - sm((film.time - 7.4) / 3) : 0

export const camMode = (): 'fp' | null =>
  (story.auto && journey.current >= (STORY.tAuto + STORY.tStop) / 2) /* owner 12/24: first person from midway between the bridge end and the gate */ || story.phase === 'pass' || story.phase === 'gallery' || story.phase === 'contact' ? 'fp' : null

const chStart = (id: string) => CHAPTERS.find((c) => c.id === id)?.start ?? 2
/** film time for a jump target past the gate (menu chapters keep their place in the story) */
const filmTimeFor = (target: number) =>
  story.seek >= 0 ? story.seek : target >= chStart('mywork') ? FILM_SEEK.mywork : target >= chStart('beyond') ? FILM_SEEK.beyond : 0
const wantsFilm = () => story.seek >= 0 || journey.target > STORY.tStop + 0.002

function holdAtPass() { journey.current = journey.target = STORY.tPass; journey.velocity = 0; journey.impulse = 0; journey.fast = false }
function finishFilm() { film.time = FILM_END; setRoom(true); setPhase('done'); holdAtPass() }
/** start (or seek) the film. `veil` masks a jump cut; the natural pass → film hand-over brings its own veil. */
function enterFilm(time: number, veil = true) {
  story.lift = story.cloud = story.pitch = story.u = 0
  story.seek = -1; story.auto = false
  if (veil) story.kick = 1
  film.active = true; film.time = useUi.getState().reduced ? FILM_END : Math.min(FILM_END, Math.max(0, time)) // reduced motion: straight to the room
  resetFlight(film.time) // a seek past a hold skips it; landing before it re-arms it
  setRoom(false)
  if (film.time >= FILM_END) finishFilm()
  else { setPhase('flight'); holdAtPass() }
}
function exitFilm() {
  film.active = false; film.time = 0; story.kick = 1; story.camW = 0; story.fp = false; story.auto = false
  resetFlight(0)
  setRoom(false)
}

/** Skip: straight to the ending (the room + Thank you). From Seoul the bike first speeds to the gate. */
export function skipToEnd() {
  const ui = useUi.getState()
  if (!ui.started) ui.setStarted(true)
  if (!ui.scrolled) ui.setScrolled() // same as nav.jumpTo: the scroll hint must not ride along through the flight
  story.seek = FILM_END
  journey.impulse = 0; journey.velocity = 0; journey.fast = true; journey.target = T_END
}

/** menu → Contact: cut (under the veil) to just before the bridge stop */
export function goContact() {
  const ui = useUi.getState()
  if (!ui.started) ui.setStarted(true)
  if (!ui.scrolled) ui.setScrolled()
  skipWalk()
  journey.fast = false; journey.target = STORY.tPass
  enterFilm(FLIGHT.contact - 0.6)
}
/** menu → About: the scene needs the rider, so a running film is left for the start of the road */
export function leaveFilm() {
  if (!film.active) return
  exitFilm(); setPhase('ride')
  journey.fast = false; journey.current = journey.target = 0.004
}

/** legacy GateGallery hand-over (the gallery is no longer a scripted stop) */
export function startFlight() { if (story.phase === 'gallery') enterFilm(0) }
export function closeContact() { if (story.phase === 'contact') setPhase('done') }

/**
 * Film clock with PM-FLIGHT pacing: smooth 1.26× cruise (t3–37) rising to 3.78× over Sydney (Bondi → through the bridge) and tapering
 * for the automatic turn, constant-deceleration arrival at the works hold (rate ∝ √distance → stops exactly on the hold time, no
 * overshoot), and a smoothstep ramp back up after its release. No other hold: the film runs unattended from the carousel to the room.
 */
const manual = { v: 0, on: false }
const R_HOME = 0.75
let autoV = 0
const AUTO_V = 24 / LENGTH // ~16 m/s (owner 12/24: the ride after the bridge was too fast)
function advanceFilm(dt: number, imp = 0) {
  const t = film.time
  if (t < MANUAL_T - 1) manual.on = false
  if (t >= MANUAL_T - 1e-3 && flight.hold < 0) { // scroll-driven
    if (!manual.on) { manual.on = true; manual.v = Math.min(1.2, flight.rate) } // carries the automatic speed in, then glides to a stop: wheel / swipe impulse -> speed, with a soft glide when the hand stops
    manual.v = Math.min(3, manual.v + Math.max(0, imp) * 90); manual.v *= Math.exp(-2.2 * dt)
    flight.rate = manual.v; film.time = Math.min(FILM_END, Math.max(MANUAL_T, t + manual.v * dt)); return
  }
  const next = !flight.worksDone && t <= FLIGHT.works + 1e-3 ? FLIGHT.works : !flight.contactDone && t <= FLIGHT.contact + 1e-3 ? FLIGHT.contact : -1
  if (flight.hold >= 0) { // owner 12/24: the clouds never stop - while the works wait the camera keeps creeping (slower and slower, never past the cut at 2.7)
    flight.creep += (1.9 - flight.creep) * Math.min(1, dt * 0.08); flight.rate = 0.08
    film.time = flight.hold + (flight.hold === FLIGHT.works ? flight.creep : 0); return
  } // waiting for the user
  const [a, b] = FLIGHT.fast
  const [s0, s1, e0, e1] = FLIGHT.sydney
  const cruise = 1 + (FLIGHT.rate - 1) * sm((t - a) / 1.8) * (1 - sm((t - (b - 1.8)) / 1.8))
    + (FLIGHT.sydneyRate - FLIGHT.rate) * sm((t - s0) / (s1 - s0)) * (1 - sm((t - e0) / (e1 - e0)))
  const sea = 1.2 * sm((t - 3.5) / 2) * (1 - sm((t - 12) / 3)) // the open-sea approach is kept short
  const glebe = 0.5 * sm((t - 41) / 2) * (1 - sm((t - 47) / 2)) // owner 12/18: the street after the left turn comes up sooner
  flight.ramp = Math.min(1, flight.ramp + dt / FLIGHT.accel)
  const settle = 1 + sm((t - 33.5) / 1) * (1 - sm((t - 41.5) / 1.5)) // owner 12/18 (later): the left turn into Glebe runs twice as fast // owner 12/18: the hero eases almost to a stop while the camera travels over them into first person
  const land = 1 + 2.2 * sm((t - 5) / 2) * (1 - sm((t - 15.5) / 1.5)) // owner 12/24: gentler descent (was 1 + …, a plunge) // owner 12/18: the descent onto Bondi takes half as long
  const takeoff = 0.5 + 0.5 * sm((t - 7.4) / 2.5) // owner: the rise from the gate into the clouds runs at half speed
  const after = 1 - 0.45 * sm((t - 31.2) / 1.2) * (1 - sm((t - 45) / 3)) // owner 12/24: after Get in Touch the ride is much slower
  let r = (cruise + glebe + sea) * takeoff * settle * land * after * Math.max(0.04, sm(flight.ramp))
  if (next >= 0) {
    const left = next - t
    if (left <= 1e-3) {
      film.time = next; flight.hold = next; flight.heldAt = performance.now(); flight.rate = 0
      setUi(next === FLIGHT.works, next === FLIGHT.contact)
      return
    }
    r = Math.min(r, cruise * Math.max(0.05, Math.min(1, Math.sqrt(left / (next === FLIGHT.contact ? 22 : FLIGHT.approach))))) // the bridge stop starts earlier: a long, soft slow-down
  }
  r = r + (R_HOME * Math.max(0.04, sm(flight.ramp)) - r) * sm((t - 32.5) / 1.5) // owner 12/24: the street, the yard and the window are crossed at one even speed
  flight.rate = r
  film.time = Math.min(next >= 0 ? next : FILM_END, t + dt * r)
}

/** Call once per frame after the free-ride integration and before the camera. */
export function stepStory(dt: number, reduced: boolean) {
  if (journey.fast) skipWalk()
  story.kick = Math.max(0, story.kick - dt / 0.7)
  if (journey.target !== T_END) story.seek = -1 // Skip replaced by a menu jump
  // ---------- menu jump / Skip (reduced motion lands the jump in Rig in one frame and clears `fast`: inside the film any move off the pass point is a jump)
  const filmJump = film.active && !manualFilm() && (journey.fast || journey.current !== STORY.tPass)
  if (journey.fast || filmJump) {
    if (film.active) { // inside the film: seek, or leave it for Seoul (the bike eases back from the gate)
      if (wantsFilm()) enterFilm(filmTimeFor(journey.target))
      else { exitFilm(); setPhase('ride'); journey.fast = true }
    } else if (story.phase !== 'ride' && story.phase !== 'done') { // aborts the stop / pass beats
      story.lift = story.cloud = story.pitch = story.u = 0
      if (wantsFilm()) enterFilm(filmTimeFor(journey.target))
      else { setPhase('ride'); journey.fast = true }
    } else if (wantsFilm() && journey.current >= STORY.tStop - 0.003) enterFilm(filmTimeFor(journey.target)) // sped to the gate: cut into the film
  }
  story.pt += dt
  const prev = journey.current
  const hold = (t = journey.current) => { journey.current = t; journey.velocity = 0; journey.impulse = 0 }
  const drive = (t: number) => { journey.current = t; journey.velocity = (t - prev) / Math.max(dt, 1e-4); journey.impulse = 0 }
  let wash = 0
  switch (story.phase) {
    case 'ride':
      if (!journey.fast && !reduced && journey.current >= STORY.tAuto) { // automatic ride, eased up from the current speed
        if (!story.auto) { story.auto = true; autoV = Math.max(0, journey.velocity * speedMul(journey.current)) } // starts at the speed it is already travelling: no sudden slow-down
        autoV += (AUTO_V * (1 - 0.5 * sm((journey.current - (STORY.tApproach - 40 / LENGTH)) / (40 / LENGTH))) - autoV) * (1 - Math.exp(-3 * dt)) // owner 12/24: eases to half speed before the gate
        drive(journey.current + autoV * dt)
      } else if (story.auto && journey.current < STORY.tAuto - 0.002) story.auto = false
      if (!journey.fast && journey.current >= STORY.tApproach && journey.velocity > 0) {
        if (reduced) { enterFilm(FILM_END); break } // reduced motion: no pass / flight, the veil fades straight into the room
        const v0 = story.auto ? Math.max(journey.velocity, 12 / LENGTH) : Math.max(journey.velocity * speedMul(journey.current), 12 / LENGTH), v1 = 0.5 * FILM_START_SPEED / LENGTH, d = STORY.tPass - journey.current
        story.from = journey.current; story.v0 = v0
        story.dur = Math.min(60, Math.max(3, (2 * d) / (v0 + v1))) // constant-deceleration time, kept between 3 and 7 s
        setPhase('pass')
      }
      break
    case 'done':
      if (story.room) hold(STORY.tPass) // final room: locked until the menu restarts
      else if (journey.current < STORY.tStop - 0.004) setPhase('ride') // jumped / rode back to Seoul: the beats re-arm
      break
    case 'stop':
      hold()
      if (story.pt >= (reduced ? 0 : STORY.stopHold)) {
        if (reduced) enterFilm(FILM_END) // reduced motion: no pass / flight, the veil fades straight into the room
        else { story.from = journey.current; setPhase('pass') }
      }
      break
    case 'pass': { // cubic Hermite: starts at the rider's speed, ends rolling at FILM_START_SPEED (the film continues from it)
      const D = story.dur || STORY.pass, u = Math.min(1, story.pt / D), u2 = u * u, u3 = u2 * u
      drive((2 * u3 - 3 * u2 + 1) * story.from + (u3 - 2 * u2 + u) * D * story.v0 + (-2 * u3 + 3 * u2) * STORY.tPass + (u3 - u2) * D * (0.5 * FILM_START_SPEED / LENGTH))
      const mid = (STORY.tStop + STORY.tPass) / 2, dm = Math.abs(journey.current - mid) * LENGTH // metres from the gate centre
      wash = 0.4 * sm((story.pt - (D - 1.6)) / 1.2) // owner 12/24: only a soft mist (not white) while the street hands over to cloud sky // soft cloud-white as the street is swapped out (no pop) // white just as the world swaps for the film
      if (u >= 1) { hold(STORY.tPass); enterFilm(0, false) }
      break
    }
    case 'gallery': hold(STORY.tPass); break
    case 'flight': {
      if (!film.active) { setPhase('ride'); break }
      const imp = journey.impulse // read before hold() clears it: scroll after the curve drives the film
      hold(STORY.tPass)
      const paused = useStory.getState().gallery || useUi.getState().menuOpen // menu / gallery open: the film waits
      if (!paused) advanceFilm(dt, imp)
      if (film.time >= FILM_END) finishFilm()
      break
    }
    case 'land': case 'contact': hold(STORY.tLand); break
  }
  story.wash = Math.max(wash, story.kick) // film veil is added by Rig (it owns the film camera)
}

if (typeof window !== 'undefined' && location.search.includes('debug')) Object.assign(window, { __story: story, __STORY: STORY })
