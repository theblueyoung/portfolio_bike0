import * as THREE from 'three'
import { pointAt, T_PASS } from './path'

/**
 * Seoul → Sydney route film (automatic, no input).
 * Contract:
 *  - film.active: true from the end of the Gwanghwamun first-person pass until the final stop in the room
 *    (it stays true while resting in the room; a menu jump / restart clears it).
 *  - film.time: seconds since the pass ended, 0 … FILM_END.
 *  - heroAt(time, out): hero position in WORLD coordinates.
 * Cinema-local coordinates: origin = world point of T_PASS (FILM_ORIGIN, ground level), axes = world axes (the road is straight along -Z there).
 * Route: straight on x=0 along -Z from Bondi (t16) under the bridge (z=-447) to z=-500 (t36), an automatic quarter turn left onto -X
 * (t40 at (-50,7,-550)), then along z=-550 down the Glebe street into the room. No manual hold anywhere on the route.
 * The SydneyFilm group is translated to FILM_ORIGIN in Scene.
 */
export const film = { active: false, time: 0 }
/** "Get in touch" sign hung under the Harbour Bridge (cinema-local); Rig projects it every frame, ui/ContactTease draws it. s = screen scale (1 at the bridge hold) */
export const SIGN_LOCAL = new THREE.Vector3(0, 11.2, -447)
export const SIGN_K = 10.5
export const sign = { on: false, x: 0, y: 0, s: 1, d: 99 }
export const FILM_END = 49.1
/** [0] hard cut first-person → third-person under the white cloud veil (climbing through); [1] end of the Seoul → harbour sky/fog blend */
export const FILM_CUT = [2.7, 7.4] as const
/** third person over Sydney until Glebe, then a smooth (no veil) move back into the eyes for the street and the house */
export const FILM_FP_BACK = [36, 40] as const // owner 12/18: into the eyes during the left turn after the bridge
/** m/s along -Z when the gate pass hands over: the film lifts off from the bike's rolling speed instead of from rest */
export const FILM_START_SPEED = 4
/** film time where menu chapters land: 'beyond' → Bondi, 'mywork' → entering Glebe */
export const FILM_SEEK = { beyond: 9, mywork: 44 }
export const FILM_ORIGIN = pointAt(T_PASS, new THREE.Vector3()).setY(0)

/**
 * SMOOTH-TURN: the quarter turn left after the bridge, t TURN[0] .. TURN[1], from (0, -474.2) heading -Z to (-80, -550) heading -X.
 * Heading eases with a smoothstep of the travelled fraction (curvature starts and ends at 0: no snap into or out of the turn) and the
 * speed rises and falls on a sin² bump from the straight's 12.9 m/s to the street's 14.5 m/s, so nothing changes abruptly.
 * Returned as dense keys (every 0.25 s) for the monotone Hermite below.
 */
const TURN = [34, 44] as const // owner 12/24: a longer, slower turn so the street run is one steady 8 m/s (no braking before the house)
function turnKeys(): [number, number, number, number][] {
  const z0 = -474.2, SX = 80, SZ = 550 + z0, n = 400, xs = [0], zs = [0], ls = [0]
  for (let i = 1; i <= n; i++) { const q = (i - 0.5) / n, th = (Math.PI / 2) * q * q * (3 - 2 * q); xs.push(xs[i - 1] + Math.sin(th) / n); zs.push(zs[i - 1] + Math.cos(th) / n) }
  for (let i = 0; i <= n; i++) { xs[i] *= SX / xs[n]; zs[i] *= -SZ / Math.abs(zs[n]); if (i) ls.push(ls[i - 1] + Math.hypot(xs[i] - xs[i - 1], zs[i] - zs[i - 1])) }
  const L = ls[n], dT = TURN[1] - TURN[0], v0 = 12.9, v1 = 12.9, A = 2 * (L / dT - (v0 + v1) / 2), out: [number, number, number, number][] = []
  for (let t = TURN[0]; t <= TURN[1] + 1e-9; t += 0.25) {
    const u = (t - TURN[0]) / dT, d = dT * (v0 * u + ((v1 - v0) * u * u) / 2 + A * (u / 2 - Math.sin(2 * Math.PI * u) / (4 * Math.PI)))
    let i = 1
    while (i < n && ls[i] < d) i++
    const f = Math.min(1, Math.max(0, (d - ls[i - 1]) / (ls[i] - ls[i - 1])))
    out.push([t, -(xs[i - 1] + (xs[i] - xs[i - 1]) * f), 8 - 2 * u * u * (3 - 2 * u), z0 + zs[i - 1] + (zs[i] - zs[i - 1]) * f])
  }
  return out
}
/** [s, x, y, z] in cinema-local metres (hero position; the camera follows in third person, then sits at the hero's eyes from Glebe on). */
const KEYS: [number, number, number, number][] = [
  // owner 12/18: the run-in to Bondi is half as long (242 m -> 121 m). The film starts 121 m further in; Seoul is swapped out at t0, so the offset is never seen.
  [0, 0, 1.6, -121], [2.7, 0, 34, -163.5], // owner: one continuous glide from the top down to Bondi (no middle key)
  [16, 0, 8, -252], // owner 12/24: a shallower glide into Bondi (peak 34 m, touch-down 10 m further): the dive was ~26° // Bondi beach — from here dead straight on x=0 heading -Z at a constant 12.9 m per film second
  [21, 0, 8, -306.5], // (+ operaLift: elevated photo reveal, Opera House at x=-40 z=-393 ahead-left, the arch centred behind)
  [26, 0, 8, -371], // start of the descent; the sails pass 40 m off the line at t≈27.7
  [30.5, 0, 8, -429.05], // level at y 8 (deck clearance) 18 m before the bridge line
  [33, 0, 8, -461.3], // bridge z=-447 passed at t≈31.9, still level
  ...turnKeys(), // t34 .. t42: wide eased left turn onto the Glebe street (see turnKeys)
  [47.8, -129, 5.6, -550], // owner 12/24: 12.9 m/s from the bridge on - bridge, turn, street and window are one even speed
  [48.7, -140.2, 5.6, -550],
  [49.1, -140.2, 5.6, -550],
]
const N = KEYS.length
const T = KEYS.map((k) => k[0])
const P = [1, 2, 3].map((a) => KEYS.map((k) => k[a]))
/** monotone cubic Hermite tangents (no overshoot: peaks stay at their keys, the window pass stays level); zero at both ends = lift-off from rest, settle in the room */
const M = P.map((p) => {
  const m = new Array<number>(N).fill(0)
  for (let i = 1; i < N - 1; i++) {
    const h0 = T[i] - T[i - 1], h1 = T[i + 1] - T[i]
    const d0 = (p[i] - p[i - 1]) / h0, d1 = (p[i + 1] - p[i]) / h1
    if (d0 * d1 <= 0) continue
    const v = (d0 * h1 + d1 * h0) / (h0 + h1)
    m[i] = Math.sign(v) * Math.min(Math.abs(v), 3 * Math.min(Math.abs(d0), Math.abs(d1)))
  }
  return m
})
for (let i = T.indexOf(TURN[1]); i < N; i++) { M[0][i] = -12.9; M[1][i] = 0; M[2][i] = 0 }
M[0][N - 2] = -9; M[0][N - 1] = 0 // settles only in the last half second, inside the room // owner 12/24: from the street on, one dead-even speed, no dip before the window (the limiter used to stall the eye to 1 m/s)
M[2][0] = -FILM_START_SPEED // continuous with the end of the gate pass
const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x))
function axis(a: number, time: number) {
  const c = clamp(time, 0, FILM_END)
  let i = 0
  while (i < N - 2 && c > T[i + 1]) i++
  const h = T[i + 1] - T[i], s = (c - T[i]) / h, s2 = s * s, s3 = s2 * s
  return (2 * s3 - 3 * s2 + 1) * P[a][i] + (s3 - 2 * s2 + s) * h * M[a][i] + (-2 * s3 + 3 * s2) * P[a][i + 1] + (s3 - s2) * h * M[a][i + 1]
}

/** Opera photo reveal (≈21–26 s): +8 m so the shot looks down on the Opera House (left foreground) with the arch centred behind;
 *  0 outside 17–30.5 s → the hero is level at y 8 from 18 m before the bridge line (the trailing camera reaches the deck after that). */
const operaLift = (time: number) => 0 * /* owner 12/18: level flight, no rise for the Opera reveal */ 8 * THREE.MathUtils.smoothstep(time, 17, 21.5) * (1 - THREE.MathUtils.smoothstep(time, 25.5, 30.5))
/** hero position in cinema-local coordinates */
export function filmLocal(time: number, out: THREE.Vector3) { return out.set(axis(0, time), axis(1, time) + operaLift(time), axis(2, time)) }
/** hero position in world coordinates */
export function heroAt(time: number, out: THREE.Vector3): THREE.Vector3 { return filmLocal(time, out).add(FILM_ORIGIN) }

/** third-person weight: hard 0 → 1 at the cloud cut, eases back to 0 (first person) entering Glebe */
export const filmThirdW = (_time: number) => 0 // owner: first person all the way - no rider after the clouds (was third person between FILM_CUT[0] and FILM_FP_BACK)

const sm = THREE.MathUtils.smoothstep
/** white cloud veil 0..1 (Hud overlay): world→film swap at 0 s, and both camera cuts inside the cloud layer */
export function filmVeil(time: number) {
  const bump = (c: number) => 1 - sm(Math.abs(time - c), 0.08, 0.6)
  return Math.max(0.4 * (1 - sm(time, 0, 1.4)), bump(FILM_CUT[0])) // soft mist that carries the pass hand-over, then clears
}

const FWD = new THREE.Vector3(0, 0, -1)
const TP = { back: 8.5, right: 0.6, up: 2.4 } // third person: behind, slightly right of and above the hero, along its heading
const a_ = new THREE.Vector3(), b_ = new THREE.Vector3(), d_ = new THREE.Vector3(), f_ = new THREE.Vector3(), g_ = new THREE.Vector3(), tp_ = new THREE.Vector3(), tl_ = new THREE.Vector3()
/** STRAIGHT-GAZE: up to TURN_T the route is exactly x=0 heading -Z, so the third-person heading is FWD itself (no lookahead sample can
 *  reach into the turn → no premature yaw). After TURN_T the heading lead grows from ~0 back to the full lead over 1 s: the heading
 *  starts on the -Z tangent (x tangent is 0 at the key) and swings left continuously. Never 0 → the sampled heading never degenerates. */
const TURN_T = TURN[0]
const gazeLead = (t: number, lead: number) => lead * Math.max(0.004, sm(t, TURN_T, TURN_T + 1))
const cam = { fov: 62, fp: true }
/** GLEBE-FRAME: GlebeHome is rotated +90° about Y (x = 430 + oldZ, z = -550 - oldX), so the street / room run along -X. All home
 *  points below are the former ones through that same map; yaws stay measured from the route heading → identical framing. */
const HOME_FWD = new THREE.Vector3(-1, 0, 0)
/** yaw from the home heading: 0 = -X, positive = turning left (toward +Z) */
const homeYaw = (from: THREE.Vector3, to: THREE.Vector3) => Math.atan2(to.z - from.z, -(to.x - from.x))
/** HOME-TURN: final framing in the room (balcony windows screen left, fireplace right), reached at HOME_T1 and held to FILM_END */
const HOME_T0 = 47.4, HOME_T1 = 49.0
/** TURN-TIMING: yaw eases on its own, longer window — starts once the eye has cleared the balcony entrance (x=-130 at t=51), before the
 *  translation, so t52 already shows the turn under way; same end (HOME_T1) → identical t54 framing, lower peak angular speed */
const HOME_YAW_T0 = 46.4
const HOME_POS = new THREE.Vector3(-130.75, 4.62, -549.75) // just inside the doors, left of centre: looks down the room at the picture window
/** END-COMPOSITION: look y only sets HOME_PITCH (yaw uses x/z) — slightly raised so the white mantel top drops below the centered "Thank you",
 *  leaving calm blank wall behind the title while the full hearth stays in frame */
const HOME_LOOK = new THREE.Vector3(-135.5, 4.55, -550.2) // back wall, a little right of the window centre so the hearth (right wall) is in frame
/** HEARTH-FRAME: desktop eases 62° → 43° with wHome (windows + fireplace compressed behind "Thank you"); narrow mobile keeps 62° */
const HOME_FOV = 30 // owner 12/24: closer final framing
const HOME_YAW = homeYaw(HOME_POS, HOME_LOOK)
const HOME_PITCH = Math.atan2(HOME_LOOK.y - HOME_POS.y, Math.hypot(HOME_LOOK.x - HOME_POS.x, HOME_LOOK.z - HOME_POS.z))
/** PORTRAIT-WINDOW: on portrait screens the final eye backs off so the window (screen left) and the fireplace both fit the narrow frame */
const PORTRAIT_POS = new THREE.Vector3(-130.9, 4.6, -549.8)
const PORTRAIT_WINDOW = new THREE.Vector3(-135.5, 4.7, -550.1)
const PORTRAIT_FIRE = new THREE.Vector3(-135.5, 4.4, -550.3)
/** PHONE-TITLE: look y only sets PORTRAIT_PITCH (yaw uses x/z) — raised 0.58 m (~+3.3° at ~9.9 m) so on a 340×610 phone at 62° the mantel
 *  top drops from ~51% (touching the centered title baseline) to ~56% height, under the title; window and full hearth stay in frame */
const PORTRAIT_TITLE_LIFT = 0
const PORTRAIT_LOOK = new THREE.Vector3().addVectors(PORTRAIT_WINDOW, PORTRAIT_FIRE).multiplyScalar(0.5).setY((PORTRAIT_WINDOW.y + PORTRAIT_FIRE.y) * 0.5 + PORTRAIT_TITLE_LIFT)
const PORTRAIT_YAW = homeYaw(PORTRAIT_POS, PORTRAIT_LOOK) // same branch as HOME_YAW (both ~2.2–2.5 rad) → no wrap
const PORTRAIT_PITCH = Math.atan2(PORTRAIT_LOOK.y - PORTRAIT_POS.y, Math.hypot(PORTRAIT_LOOK.x - PORTRAIT_POS.x, PORTRAIT_LOOK.z - PORTRAIT_POS.z))
/** 0 = landscape/desktop (unchanged), 1 = phone portrait; continuous in the aspect ratio (no pixel-width breakpoint)
 *  SQUARE-FRAME: the blend reaches up to 1.3 so near-square screens take part of the portrait eye/fov — 430×460 (0.935) → pw≈0.53:
 *  window ~12° left / hearth ~6° right of centre inside a ~±25° half-width (was pw=0: window at ~19° in ±20°, left sash cut).
 *  340×610 (0.557 < 0.6) stays pw=1 and 640×360 / 4:3 and wider (≥ 1.3) stay pw=0 → those poses and all timing unchanged */
const PORTRAIT_AR0 = 0.6, PORTRAIT_AR1 = 1.3
const portraitW = () => {
  if (typeof window === 'undefined' || !window.innerHeight) return 0
  return 1 - sm(window.innerWidth / window.innerHeight, PORTRAIT_AR0, PORTRAIT_AR1)
}
const homePos_ = new THREE.Vector3()
/** DOOR-TURN: portrait yaw weight as a monotone piecewise-cubic Hermite (Fritsch–Carlson-limited knot slope → no overshoot, C1) through
 *  (0,0) · (u(52.8), W1) · (1,1) with zero end slopes. W1 is the value the former warp sm(u + 1.5·u(1-u)²) had at t52.8, so the fireplace
 *  entry is identical. Audit at pw=1 (yaw ≈139°, 2.9 s): the warp peaked at dW/du ≈2.20 (≈105°/s at t≈51.45) with onset acceleration
 *  6·2.5² = 37.5 (≈6× desktop); this curve peaks at ≈1.83 (≈88°/s), onset ≈9.4, deceleration ≤ ≈6.3 and a zero-acceleration landing.
 *  It stays at or below the old yaw everywhere before t52.8 (never turns earlier near the balcony aperture) and reaches 1 at HOME_T1. */
const YAW_U1 = (48.4 - HOME_YAW_T0) / (HOME_T1 - HOME_YAW_T0)
const YAW_W1 = sm(YAW_U1 + 1.5 * YAW_U1 * (1 - YAW_U1) * (1 - YAW_U1), 0, 1)
const YAW_M1 = (3 * (1 - YAW_W1)) / (1 - YAW_U1) // monotonicity limit for the closing segment: velocity decays as (1-s)² to rest
const YAW_A = 6 * YAW_W1 - 2 * YAW_M1 * YAW_U1, YAW_B = 3 * YAW_M1 * YAW_U1 - 6 * YAW_W1
const portraitYawW = (u: number) => {
  if (u <= 0) return 0
  if (u >= 1) return 1
  if (u < YAW_U1) { const s = u / YAW_U1; return s * s * (YAW_A / 2 + (YAW_B * s) / 3) }
  const r = (1 - u) / (1 - YAW_U1)
  return 1 - (1 - YAW_W1) * r * r * r
}

/**
 * Film camera as a pure function of time (no smoothing state → it can never hang or lag behind a seek).
 * Writes world-space position / look target; returns fov and whether it is first person.
 */
export function filmCamera(time: number, pos: THREE.Vector3, look: THREE.Vector3) {
  const t = clamp(time, 0, FILM_END)
  const w = filmThirdW(t)
  filmLocal(t, a_)
  if (w > 0) { // third person along the hero's heading (dead straight to TURN_T, then follows the automatic quarter turn left)
    filmLocal(Math.min(FILM_END, t + 0.5), b_) // full 0.5 s lead kept for the vertical look term
    if (t <= TURN_T) f_.copy(FWD) // the straight: exact -Z, never samples into the turn
    else {
      filmLocal(Math.min(FILM_END, t + gazeLead(t, 0.5)), g_) // heading lead: tangent at the turn entry, full lead 1 s later
      f_.set(g_.x - a_.x, 0, g_.z - a_.z); if (f_.lengthSq() < 1e-8) f_.copy(t < 38 ? FWD : HOME_FWD); f_.normalize()
    }
    tp_.copy(a_).addScaledVector(f_, -TP.back).add(d_.set(-f_.z, 0, f_.x).multiplyScalar(TP.right)); tp_.y += TP.up
    // down onto Bondi, eased to a shallower look for the Opera / arch photo, level by the sails, then up at the bridge so it fills the frame
    const down = 1.1 * sm(t, 4.5, 16) // owner 12/18: one steady gaze from Bondi on (the old down / level / up-at-the-bridge sequence made viewers dizzy)
    tl_.copy(a_).addScaledVector(f_, 6); tl_.y = a_.y + 0.9 + clamp((b_.y - a_.y) * 0.55, -1.4, 1.4) - down // owner 12/24: the dive into Bondi is one smooth descent (the old 1.2 / ±3 term saturated, then snapped back up)
  }
  if (w < 1) { // first person: take-off before the cloud cut, then Glebe → the room
    const fwd = t < 38 ? FWD : HOME_FWD // take-off runs along -Z, the Glebe street along -X
    pos.copy(a_)
    filmLocal(Math.min(FILM_END, t + 0.8), b_)
    d_.subVectors(b_, a_)
    const h = Math.hypot(d_.x, d_.z)
    if (h < 0.05) d_.copy(fwd)
    else {
      const raw = Math.atan2(d_.y, h)
      const pitch = t < 22 ? (raw < 0 ? -0.32 * Math.tanh(-raw / 0.32) : 0) : clamp(raw, -0.45, 0.35) // owner 12/24: no upward gaze in the clouds; one smooth dive, then level riding
      d_.set((d_.x / h) * Math.cos(pitch), Math.sin(pitch), (d_.z / h) * Math.cos(pitch))
    }
    d_.lerp(HOME_FWD, sm(t, 42.2, 45.2)).normalize() // last stretch: level gaze straight down -X through the window
    const wHome = sm(t, HOME_T0, HOME_T1) // after the balcony (x=-130): ease inside and turn left to the final framing
    const pw = portraitW()
    /** PHONE-TURN: portrait-only yaw advance so the fireplace is in frame by ~52.8 — blends the desktop smoothstep toward portraitYawW
     *  (DOOR-TURN: same t52.8 value as the former u + 1.5·u(1-u)² warp, lower peak angular speed / acceleration). Both curves are monotone
     *  0 → 1 over the same window, so the blend is too; t51/t53.9 and the translation are unchanged, desktop pw=0 is the plain smoothstep */
    const uYaw = clamp((t - HOME_YAW_T0) / (HOME_T1 - HOME_YAW_T0), 0, 1)
    const wYaw = THREE.MathUtils.lerp(sm(uYaw, 0, 1), portraitYawW(uYaw), pw) // yaw weight: earlier, gentler start than wHome; d_ is pure HOME_FWD here (yaw 0) → continuous
    if (wYaw > 0) {
      homePos_.lerpVectors(HOME_POS, PORTRAIT_POS, pw) // portrait: a more distant final eye, reached on the same eased wHome (no jerk)
      pos.lerp(homePos_, wHome); pos.x = Math.max(pos.x, homePos_.x) /* never past the final eye and back: one forward move, then still */; a_.copy(pos)
      const yaw = THREE.MathUtils.lerp(HOME_YAW, PORTRAIT_YAW, pw) * wYaw, pitch = THREE.MathUtils.lerp(HOME_PITCH, PORTRAIT_PITCH, pw) * wHome // monotone yaw from -X (0) to the left, never through a flip
      d_.set(-Math.cos(yaw) * Math.cos(pitch), Math.sin(pitch), Math.sin(yaw) * Math.cos(pitch))
    }
    look.copy(a_).addScaledVector(d_, 20)
    cam.fov = THREE.MathUtils.lerp(THREE.MathUtils.lerp(62, HOME_FOV, sm(t, 45.2, 49.1)), 62, pw) // portrait keeps 62° so both window and fireplace fit the narrow width
  }
  if (w >= 1) { pos.copy(tp_); look.copy(tl_); cam.fov = 56 }
  else if (w > 0) { pos.lerp(tp_, w); look.lerp(tl_, w); pos.y += Math.sin(Math.PI * Math.sqrt(w)) * 1.5; /* stays high until it is past the head: the lens travels over the hero, who leaves through the bottom of the frame */ /* rises well clear of the prone hero, who drops out of the bottom of the frame before being hidden */ cam.fov = THREE.MathUtils.lerp(cam.fov, 56, w) } // glide from behind over the head into the eyes
  cam.fp = w < 0.05 // the hero is hidden only once the lens is at the head (was 0.5: it vanished 4 m ahead of the camera = a visible pop)
  pos.add(FILM_ORIGIN); look.add(FILM_ORIGIN)
  return cam
}
