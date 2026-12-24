import { useEffect, useMemo } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import gsap from 'gsap'
import { journey, LAT_MAX, steer, useUi } from '../store/journey'
import { chapterIndexAt, CHAPTERS } from '../data/chapters'
import { envAt, FOG_EXP2_K } from './env'
import { snapShadowCentre } from './shadowSnap'
import { inspection, rideInput } from '../hooks/useInput'
import { stepStance, restBlend } from './rider/motion'
import { speedMul, pointAt, tangentAt, rightOf, UP, SPEED_SCALE, T_END, tAtZ, zMap, RIVER, LENGTH, GATE_Z } from './path'
import { story, STORY, stepStory, camMode, walkElapsed, storyFree, WALK_LOCK_S, gateLight } from '../store/story'
import { film, sign, SIGN_LOCAL, SIGN_K, FILM_ORIGIN, filmCamera, filmVeil, heroAt, FILM_CUT, FILM_SEEK } from './RouteFilm'
import { skyUniforms } from './Sky'
import { pointer } from '../store/pointer'
import { facadeUniforms, groundMaterial, SUN_DIR } from './materials'
import { INTRO } from '../config/intro'

const about = { w: 0, t: 0, pos: new THREE.Vector3(), look: new THREE.Vector3(), c: new THREE.Vector3(), tg: new THREE.Vector3(), rt: new THREE.Vector3(), q: new THREE.Quaternion(), m: new THREE.Matrix4() }

/** Intro blend (1 = opening shot, 0 = ride camera), tweened by GSAP on Start. */
export const intro = { mix: 1 }
/** rear-follow camera pulled in so the rider reads ~20 % bigger (PM P1133) */
const RIDE_ZOOM = 1.2
/** Han River crane view (offsets before RIDE_ZOOM → 10 m back, 8 m up; stays under the cross-braces at ~10 m). Looks down at ~27°. */
const CRANE = { dist: 8.6, height: 5.6, ahead: 6.8, lookY: 0.2, ramp: 36 } // owner 12/24: the rider stays the same size on the river bridges (was 12 / 9.6 high crane)

const V_MAX = 0.05 * SPEED_SCALE // progress/s — constant world speed (~40 units/s) regardless of path length
const STOP_ZONE = 0.04 // progress distance before the final stop where the bike eases to a halt
const RIDE_BOOST = 1.2 // owner: ride 20% faster
const FRICTION = 2.4 // 1/s exponential decay of velocity when input stops
const REDUCED_EASE = 8 // 1/s: Reduced Motion eases to the input's distance and rests, no glide
const damp = (rate: number, dt: number) => 1 - Math.exp(-rate * dt)

/**
 * 1) Physics: wheel impulses → velocity → position (friction = natural deceleration, reverse supported).
 * 2) Rear-follow camera: rigidly attached to the bike (no translation lag/jitter);
 *    only heading, distance and height are smoothed, so turns and speed changes never snap or shake.
 */
const GN_LAT = 3.8 // m, sideways camera reach in Gangnam while stopped
const side_ = new THREE.Vector3()
/** Sydney Opera House (Landmarks: At z -1385, 46 m to the right of the road) — the Contact Me view aims here */
const _side = new THREE.Vector3()
const OPERA = (() => { const t = tAtZ(-1385); return pointAt(t).addScaledVector(rightOf(tangentAt(t)), 46).setY(6) })()
/** film environment: Seoul (gate) look dissolves into the harbour chapter above the clouds */
const HARBOR = (() => { const c = CHAPTERS.find((x) => x.id === 'beyond') ?? CHAPTERS[CHAPTERS.length - 1]; return { sky: new THREE.Color('#a6d0f2'), skyTop: new THREE.Color('#1f6fd0'), /* owner 12/18: a real Sydney blue (the chapter's pale teal read as water) */ ground: new THREE.Color(c.ground), fog: new THREE.Color(c.fog) } })()
const DUSK = { top: new THREE.Color('#4d5f9e'), hor: new THREE.Color('#ff9455') }
const FILM_FOG = { near: 90, far: 1100 }
const _snap = new THREE.Vector3()
/** first-person eye height above the road; the rider mesh is hidden only once the blended camera is this close to the eye (no head clipping, no early pop) */
const EYE = 1.55, FP_NEAR = 1.4
/** gate pass camera window (m along the path, relative to the gate centre): start before it, finish just past it */
const PASS_IN = 23, PASS_OUT = 2
/** first frame of the route film (pure function of time 0): the gate pass converges onto it, so the swap is position-, gaze- and speed-continuous */
const FILM0 = (() => { const pos = new THREE.Vector3(), look = new THREE.Vector3(); filmCamera(0, pos, look); return { pos, dir: look.sub(pos).normalize() } })()
const chIdx = (id: string) => Math.max(0, CHAPTERS.findIndex((c) => c.id === id))
/** ride physics / smoothing step cap; the route film advances by real time up to FILM_DT_MAX per frame so slow devices are not slowed down */
const DT_MAX = 0.05, FILM_DT_MAX = 0.25
/** set when the tab becomes visible again: the first delta after that spans the hidden time and is discarded */
let resumed = false
if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') resumed = true })

export default function Rig({ sun }: { sun: React.RefObject<THREE.DirectionalLight | null> }) {
  const { camera, scene, gl } = useThree()
  const s = useMemo(() => ({
    goal: -1, last: 0,
    p: new THREE.Vector3(), t: new THREE.Vector3(), st: new THREE.Vector3(0, 0, -1), up: new THREE.Vector3(),
    dir: new THREE.Vector3(), pos: new THREE.Vector3(), look: new THREE.Vector3(),
    ovPos: new THREE.Vector3(), ovLook: new THREE.Vector3(), ovGoal: new THREE.Vector3(), ovLook2: new THREE.Vector3(), walkPos: new THREE.Vector3(), walkLook: new THREE.Vector3(),
    ovRel: new THREE.Vector3(), ovOff: new THREE.Vector3(), tmp: new THREE.Vector3(), tmp2: new THREE.Vector3(),
    hadMode: false, focus: 0, river: 0, dist: 0, height: 0, fov: 52, speed: 0, ch: -1, init: false,
  }), [])
  const started = useUi((u) => u.started)

  useEffect(() => {
    if (!started) return
    const reduced = useUi.getState().reduced
    gsap.to(intro, { mix: 0, duration: reduced ? 0.01 : 0.6, ease: 'power2.inOut' })
  }, [started])

  useFrame((state, dtRaw) => {
    const raw = resumed || !(dtRaw > 0) ? 0 : dtRaw // tab resume / bad clock: no time jump
    resumed = false
    const dt = Math.min(raw, DT_MAX)
    const { reduced } = useUi.getState()
    const vmax = reduced ? V_MAX * 0.6 : V_MAX

    if (journey.fast || Math.abs(journey.impulse) > 1e-5) inspection.active = false
    // ---------- movement
    if (journey.fast) {
      // Skip Journey: ease toward target, ignore wheel physics
      const before = journey.current
      journey.current = reduced ? journey.target : journey.current + (journey.target - journey.current) * damp(2.2, dt)
      if (Math.abs(journey.target - journey.current) < 2e-4) { journey.current = journey.target; journey.fast = false }
      journey.velocity = journey.fast ? (journey.current - before) / Math.max(dt, 1e-4) : 0
      journey.impulse = 0; s.goal = -1
    } else {
      const end = story.phase === 'ride' ? STORY.tPass : T_END
      const floor = story.phase === 'done' && !story.room ? STORY.floor : 0
      if (s.goal >= 0 && (journey.current !== s.last || !rideInput.on)) s.goal = -1 // a story beat moved the bike, or an overlay paused the ride: start over from where it is
      if (reduced && (s.goal >= 0 || Math.abs(journey.impulse) > 1e-5)) {
        // Reduced Motion: no coasting. An input moves the distance a normal coast would (impulse / FRICTION), capped at one
        // full coast, clipped to the story stops, then eases to rest (~95 % in 0.37 s) never faster than the riding cap
        const before = journey.current
        if (s.goal < 0) s.goal = journey.current
        const cap = vmax / FRICTION
        s.goal = journey.current + Math.max(-cap, Math.min(cap, s.goal - journey.current + (journey.impulse / FRICTION) * speedMul(journey.current)))
        s.goal = Math.max(floor, Math.min(end, s.goal)); journey.impulse = 0
        const maxStep = vmax * speedMul(journey.current) * dt
        const step = Math.max(-maxStep, Math.min(maxStep, (s.goal - journey.current) * damp(REDUCED_EASE, dt)))
        journey.current = Math.abs(s.goal - journey.current) < 1e-6 ? s.goal : journey.current + step
        if (journey.current === s.goal) s.goal = -1
        journey.velocity = (journey.current - before) / Math.max(dt, 1e-4)
      } else {
      s.goal = -1
      const take = journey.impulse * damp(10, dt) // spread impulse over a few frames: no velocity steps
      journey.impulse -= take
      let v = journey.velocity + take
      v = Math.max(-vmax, Math.min(vmax, v))
      v *= Math.exp(-(FRICTION + (Math.abs(v) < 0.004 ? 5 : 0)) * dt) // stronger friction on the tail → clean stop
      if (Math.abs(v) < 1e-4 && Math.abs(journey.impulse) < 1e-5) v = 0
      // final stop: speed is capped proportionally to the remaining distance → smooth exponential halt at the portfolio plaza
      // (end: the gate is never a stop: the pass beat takes over at STORY.tApproach, well before this cap
      // (floor: legacy: past the transition window there is no rolling back
      const room = Math.max(0, end - journey.current)
      if (v > 0) v = Math.min(v, (room * vmax) / STOP_ZONE)
      let pos = journey.current + v * RIDE_BOOST * speedMul(journey.current) * dt // empty stretches are ridden faster (landmark zones stay at the base pace)
      if (pos <= floor) { pos = floor; if (v < 0) v = 0 } else if (pos >= end - 1e-5) { pos = end; if (v > 0) v = 0 }
      journey.current = pos; journey.velocity = v
      }
    }
    s.last = journey.current
    stepStory(film.active ? Math.min(raw, FILM_DT_MAX) : dt, reduced) // film: real time (≤ 0.25 s/frame); free ride: physics cap
    gl.toneMappingExposure = 1.15 + 0.55 * gateLight() // owner: the gate and cloud climb were too dark
    if (!journey.fast) journey.target = journey.current

    stepStance(dt, vmax, started && intro.mix < 0.02 && walkElapsed() >= WALK_LOCK_S, reduced) // no waiting stance while the character is still walking to the bike

    // ---------- route film: pure function of film.time (camera, veil, fog, sky, sun); the ride camera state is left untouched for the way back
    if (film.active) {
      const cam = filmCamera(film.time, s.pos, s.look)
      story.fp = cam.fp; story.camW = 0; s.hadMode = false
      story.wash = Math.max(story.wash, reduced ? 0 : filmVeil(film.time))
      inspection.ready = inspection.active = false; s.focus = 0
      camera.position.copy(s.pos)
      camera.lookAt(s.look)
      camera.updateMatrixWorld(); s.tmp.copy(SIGN_LOCAL).add(FILM_ORIGIN) // project the bridge sign (world anchored: it grows as the bridge comes closer)
      sign.d = camera.position.distanceTo(s.tmp); s.tmp.project(camera)
      sign.on = s.tmp.z < 1; sign.x = (s.tmp.x * 0.5 + 0.5) * innerWidth; sign.y = (-s.tmp.y * 0.5 + 0.5) * innerHeight; sign.s = SIGN_K / sign.d
      const pc = camera as THREE.PerspectiveCamera
      pc.fov = cam.fov; pc.updateProjectionMatrix()
      const k = THREE.MathUtils.smoothstep(film.time, FILM_CUT[0], FILM_CUT[1]) // Seoul → harbour, hidden above the clouds
      const env = envAt(STORY.tPass)
      gl.toneMappingExposure = 1.15
      const fog = scene.fog as THREE.FogExp2
      fog.color.copy(env.fog).lerp(HARBOR.fog, k)
      const fogFar = THREE.MathUtils.lerp(env.fogFar / env.fogK, FILM_FOG.far, k); fog.density = FOG_EXP2_K / fogFar
      skyUniforms.uTop.value.copy(env.skyTop).lerp(HARBOR.skyTop, 1); skyUniforms.uHorizon.value.copy(env.sky).lerp(HARBOR.sky, 1); skyUniforms.uPuff.value = 1 // owner 12/24: from the gate on, only a cloud sky (no sunset band that reads as ground)
      facadeUniforms.uSky.value.copy(skyUniforms.uHorizon.value); facadeUniforms.uNight.value = 0.28 + 0.25 * THREE.MathUtils.smoothstep(fogFar, 300, 600)
      groundMaterial.color.copy(env.ground).lerp(HARBOR.ground, k)
      heroAt(film.time, s.p)
      if (sun.current) { // shadow frustum follows the hero
        const sc = sun.current.shadow.camera, c = snapShadowCentre(s.p, SUN_DIR, (sc.right - sc.left) / sun.current.shadow.mapSize.x, _snap)
        sun.current.position.copy(c).addScaledVector(SUN_DIR, 90)
        sun.current.target.position.copy(c); sun.current.target.updateMatrixWorld()
      }
      if (import.meta.env.DEV || location.search.includes('debug')) Object.assign(window as unknown as object, { __sign: sign, __story: story, __cam: camera, __scene: scene, __gl: gl, __tAtZ: tAtZ, __journey: journey, __film: film })
      const ci = film.time >= FILM_SEEK.mywork ? chIdx('mywork') : film.time >= FILM_SEEK.beyond ? chIdx('beyond') : chapterIndexAt(STORY.tPass)
      if (ci !== s.ch) { s.ch = ci; useUi.getState().setChapter(ci) }
      return
    }

    // ---------- camera
    const tt = journey.current
    if (true as boolean) steer.target = 0 // owner 12/18: straight ahead only, no sideways steering
    else if (!storyFree()) steer.target = 0 // scripted beats and the intro walk happen on the centre line
    else steer.target = Math.max(-LAT_MAX, Math.min(LAT_MAX, steer.target + steer.key * (reduced ? 2 : 3.2) * dt))
    steer.lat += (steer.target - steer.lat) * damp(reduced ? 8 : 3.5, dt)
    pointAt(tt, s.p); tangentAt(tt, s.t)
    s.p.addScaledVector(rightOf(s.t, _side), steer.lat * 0.5) // camera keeps half the offset: the bike visibly moves, the road stays framed
    const env = envAt(tt)
    if (!s.init) { s.st.copy(s.t); s.dist = INTRO.dist; s.height = INTRO.height; s.fov = INTRO.fov; s.init = true }

    s.st.lerp(s.t, damp(reduced ? 8 : 3.2, dt)).normalize() // smoothed heading: gentle turns
    const speedN = Math.min(Math.abs(journey.velocity) / V_MAX, 1)
    s.speed += (speedN - s.speed) * damp(2, dt)
    const m = intro.mix // 1 = front-45° face shot, 0 = rear-follow
    const aspect = state.size.width / state.size.height
    const portrait = aspect < 1
    const introDist = INTRO.dist * (portrait ? INTRO.portraitDistScale : 1)
    const lerp = (a: number, b: number) => a + (b - a) * m
    const dist = lerp(env.dist + 0.9 + (reduced ? 0 : s.speed * 0.9), introDist)
    const height = lerp(env.height, INTRO.height)
    // Reduced Motion: distance / height / fov follow their (already position-blended) targets directly, no drift
    s.dist = reduced ? dist : s.dist + (dist - s.dist) * damp(m > 0.001 ? 8 : 3, dt)
    s.height = reduced ? height : s.height + (height - s.height) * damp(m > 0.001 ? 8 : 3, dt)

    // river crane: a pure function of position, so reverse / stop / jumps need no extra state
    const onRiver = THREE.MathUtils.smoothstep(s.p.z, RIVER.zNorth - CRANE.ramp, RIVER.zNorth) * (1 - THREE.MathUtils.smoothstep(s.p.z, RIVER.zSouth, RIVER.zSouth + CRANE.ramp))
    s.river += (onRiver * (reduced ? 0.7 : 1) - s.river) * damp(3, dt) // reduced motion: smaller rise
    const crane = s.river * (1 - m)
    const camDist = THREE.MathUtils.lerp(s.dist, CRANE.dist, crane), camHeight = THREE.MathUtils.lerp(s.height, CRANE.height, crane)
    const ahead = THREE.MathUtils.lerp(6.5, CRANE.ahead, crane)

    // orbit around the bike: angle 0 = directly behind, (180° - frontAngle) = front-45°
    const orbit = INTRO.side * (Math.PI - (INTRO.frontAngleDeg * Math.PI) / 180) * m
    const idle = !started && !reduced ? Math.sin(performance.now() / 2600) * INTRO.drift : 0 // slow sway on the intro screen
    s.pos.copy(s.st).multiplyScalar(-camDist).applyAxisAngle(UP, orbit + idle).add(s.p).addScaledVector(UP, camHeight)
    s.pos.sub(s.p).multiplyScalar(1 / (1 + (RIDE_ZOOM - 1) * (1 - m))).add(s.p) // rear-follow: rider ~20 % larger on screen (blends out for the intro face shot)
    s.look.copy(s.p).addScaledVector(s.st, lerp(ahead, INTRO.lookAhead)).addScaledVector(UP, lerp(THREE.MathUtils.lerp(env.look, CRANE.lookY, crane), INTRO.lookY)) // ride: bike sits below centre
    // Han River: raised, pitched-down view over the water
    // intro: shift the subject toward the right third so the title copy on the left never covers the face (wide screens only)
    if (m > 0 && portrait) s.look.y -= 2 * s.dist * Math.tan((s.fov * Math.PI) / 360) * INTRO.portraitLift * m // phones: lift subject above the bottom copy
    if (m > 0 && aspect > 1.2) {
      const visW = 2 * s.dist * Math.tan((s.fov * Math.PI) / 360) * aspect
      s.dir.subVectors(s.look, s.pos).normalize(); s.dir.cross(UP).normalize()
      s.look.addScaledVector(s.dir, -visW * INTRO.shiftX * m)
    }
    // ---------- story cameras (walk-to-bike, first-person gate pass / contact, cloud flight), blended over the ride camera
    const walkEl = walkElapsed()
    const walkW = walkEl < 0 ? 1 : reduced ? 0 : 1 - THREE.MathUtils.smoothstep(walkEl, 0.7, WALK_LOCK_S) // title screen too: the road ahead, no front face shot (owner 12/18) // opening: in the rider's eyes, then back and up behind them
    const mode = camMode()
    if (mode && story.auto) story.camW += (1 - story.camW) * (reduced ? 1 : damp(1.4, dt)) // owner 12/24: slow, smooth change into the rider's eyes
    else if (mode && story.phase === 'pass' && !reduced) {
      // gate pass: position-driven, not time-driven — the move into the eyes starts PASS_IN m before the gate centre and lands PASS_OUT m past it,
      // so the long rolling approach stays on the ride camera and the crossing itself is never interrupted (ow eases both ends)
      const c = (STORY.tPass + STORY.tStop) / 2
      story.camW = THREE.MathUtils.clamp((tt - (c - PASS_IN / LENGTH)) / ((PASS_IN + PASS_OUT) / LENGTH), 0, 1)
    } else story.camW += ((mode ? 1 : 0) - story.camW) * (reduced ? 1 : damp(mode === 'fp' || (!mode && story.fp) ? 3.5 : 2.5, dt))
    if (story.camW < 0.002) story.camW = 0
    const fpWanted = mode === 'fp' || (!mode && story.fp)
    let ovFov = s.fov
    if (mode) { // first person: gate pass (looks through the gate, ends 10 m past it = film origin) / legacy contact
      const goalPos = s.ovGoal, goalLook = s.ovLook2
      goalPos.copy(s.p).addScaledVector(UP, EYE)
      if (story.phase === 'contact') goalLook.copy(OPERA) // opera house across the harbour
      else goalLook.copy(s.p).addScaledVector(s.st, 14).addScaledVector(UP, 2.6) // through the gate
      ovFov = 62
      if (story.phase === 'contact' && aspect > 1.2) { // contact panel sits on the left: shift the gaze left so the Opera House lands in the empty area to its right
        const visW = 2 * goalPos.distanceTo(goalLook) * Math.tan((ovFov * Math.PI) / 360) * aspect
        s.dir.subVectors(goalLook, goalPos).normalize().cross(UP).normalize()
        goalLook.addScaledVector(s.dir, -visW * 0.2)
      }
      if (story.phase === 'pass') {
        // second half of the crossing: eye and gaze converge onto the film's first frame (eye 1.6 m, climbing gaze into the sky),
        // so the world swap under the veil is continuous in position, direction and speed — no cut to hide
        const hw = THREE.MathUtils.smoothstep(story.pt / (story.dur || STORY.pass), 0.45, 1)
        s.tmp2.subVectors(goalLook, goalPos).normalize().lerp(FILM0.dir, hw).normalize() // gaze
        // where the bike eye will be when the pass ends (same lateral offset as now) → offset to the film eye, faded in
        tangentAt(STORY.tPass, s.tmp); rightOf(s.tmp, s.dir)
        pointAt(STORY.tPass, s.tmp).addScaledVector(s.dir, steer.lat * 0.5).addScaledVector(UP, EYE)
        goalPos.addScaledVector(s.tmp.subVectors(FILM0.pos, s.tmp), hw)
        goalLook.copy(goalPos).addScaledVector(s.tmp2, 14)
      }
      // smoothed relative to the bike, not in world space: the eye rides rigidly with the bike (no 1 m+ lag at speed, no forward jump at the film swap)
      s.tmp.subVectors(goalPos, s.p); s.tmp2.subVectors(goalLook, goalPos)
      if (!s.hadMode) { s.ovRel.copy(s.tmp); s.ovOff.copy(s.tmp2) } // first frame of a beat: start from the target, the weight does the blend
      else { const k = reduced ? 1 : damp(6, dt); s.ovRel.lerp(s.tmp, k); s.ovOff.lerp(s.tmp2, k) }
    }
    s.hadMode = mode !== null
    s.ovPos.copy(s.p).add(s.ovRel); s.ovLook.copy(s.ovPos).add(s.ovOff) // also while blending out: the eye stays on the bike
    // eased weight (camW is an exponential approach: full speed at the first frame) → the move into the eyes starts and lands softly
    const cw = story.camW, ow = reduced ? cw : cw * cw * (3 - 2 * cw)
    if (cw > 0) {
      s.pos.lerp(s.ovPos, ow); s.look.lerp(s.ovLook, ow)
      if (!reduced) s.pos.addScaledVector(UP, Math.sin(Math.PI * ow) * 0.45) // arc over the rider's head instead of a straight line through it
    }
    // hide the rider only once the lens is near the eye: before that it frames over the shoulder, after that it can never cut through the head
    story.fp = cw > 0 && fpWanted && s.pos.distanceTo(s.ovPos) < FP_NEAR
    if (walkW > 0) {
      s.walkPos.copy(s.p).addScaledVector(UP, EYE); s.walkLook.copy(s.walkPos).addScaledVector(s.st, 14).addScaledVector(UP, -0.6)
      s.pos.lerp(s.walkPos, walkW); s.look.lerp(s.walkLook, walkW); s.pos.addScaledVector(UP, Math.sin(Math.PI * walkW) * 0.5)
      if (s.pos.distanceTo(s.walkPos) < FP_NEAR) story.fp = true // rider hidden until the lens has cleared the head, then rises into frame from below
    }
    inspection.ready = started && m < 0.001 && !journey.fast && storyFree() && restBlend() > 0.01 && Math.abs(journey.velocity) < vmax * 0.03
    if (!inspection.ready) inspection.active = false
    const ease = reduced ? 1 : damp(7, dt)
    s.focus += ((inspection.active ? 1 : 0) - s.focus) * ease
    if (!inspection.active) {
      inspection.yaw *= 1 - ease
      inspection.pitch *= 1 - ease
    }
    if (s.focus > 0.0001) {
      // Orbit at a fixed radius around a point one metre above the road.
      // Starts from the current pose (no jump) and settles to the normal low orbit, which clears the bridge trusses.
      const radius = THREE.MathUtils.lerp(camDist, s.dist, s.focus) / RIDE_ZOOM
      const height = THREE.MathUtils.lerp(camHeight, s.height, s.focus) / RIDE_ZOOM - 1
      const angle = Math.atan2(height, radius) + inspection.pitch
      // Keep the lens inside the centre arch even at vertical or broadside angles.
      // Forward and backward drags have full range along the open tunnel.
      const side = Math.sin(inspection.yaw) * Math.cos(angle)
      const archLimit = 1 / Math.max(0.001, Math.hypot(side / 2.64, Math.sin(angle) / 4.8))
      const clearance = THREE.MathUtils.smoothstep(Math.abs(s.p.z - zMap(-1190)), 14, 19)
      const fullLength = Math.hypot(height, radius)
      const length = THREE.MathUtils.lerp(Math.min(fullLength, archLimit), fullLength, clearance)
      s.pos.copy(s.st).multiplyScalar(-length * Math.cos(angle)).applyAxisAngle(UP, inspection.yaw)
        .add(s.p).addScaledVector(UP, 1 + length * Math.sin(angle))
      // Gangnam: the pavement trees, signs and furniture start ~5 m off the centre line, so a broadside orbit is eased in to stay over the road.
      const gn = (1 - THREE.MathUtils.smoothstep(s.p.z, zMap(-140), zMap(-110))) * THREE.MathUtils.smoothstep(s.p.z, zMap(-345), zMap(-325))
      if (gn > 0) {
        side_.crossVectors(s.st, UP)
        const lat = s.pos.clone().sub(s.p).dot(side_), a = Math.abs(lat), from = GN_LAT * 0.7
        if (a > from) s.pos.addScaledVector(side_, Math.sign(lat) * (from + (GN_LAT - from) * Math.tanh((a - from) / (GN_LAT - from)) - a) * gn)
      }
      const aimY = s.pos.y + (s.look.y - s.pos.y) * radius / (radius + ahead)
      s.look.copy(s.p).addScaledVector(UP, aimY + (1 - aimY) * s.focus)
    }
    camera.position.copy(s.pos)
    camera.lookAt(s.look)
    sign.on = false
    if (import.meta.env.DEV || location.search.includes('debug')) Object.assign(window as unknown as object, { __cam: camera, __scene: scene, __gl: gl, __tAtZ: tAtZ, __journey: journey, __steer: steer })

    const pc = camera as THREE.PerspectiveCamera
    const fovGoal = lerp(env.fov + (reduced ? 0 : s.speed * 4), INTRO.fov)
    s.fov = reduced ? fovGoal : s.fov + (fovGoal - s.fov) * damp(4, dt)
    pc.fov = s.fov + (ovFov - s.fov) * ow
    pc.fov += (62 - pc.fov) * walkW
    pc.fov += (36 - pc.fov) * story.about // owner 12/24: a tighter lens in the About shot keeps the side towers out of frame
    pc.updateProjectionMatrix()

    // ---------- environment
    gl.toneMappingExposure = 1.15 + 0.25 * Math.max(0, m) // intro face shot: a touch brighter so face/glasses/bag read
    const fog = scene.fog as THREE.FogExp2
    fog.color.copy(env.fog); fog.density = (FOG_EXP2_K * env.fogK) / env.fogFar
    const cloudOnly = story.phase === 'pass' && camera.position.z < GATE_Z - 2
    if (cloudOnly) { skyUniforms.uTop.value.copy(HARBOR.skyTop); skyUniforms.uHorizon.value.copy(HARBOR.sky); skyUniforms.uPuff.value = 1 }
    else { skyUniforms.uTop.value.copy(env.skyTop).lerp(DUSK.top, 0.65); skyUniforms.uHorizon.value.copy(env.sky).lerp(DUSK.hor, 0.7); skyUniforms.uPuff.value = 0 } // owner 12/24: Seoul sky = sunset
    facadeUniforms.uSky.value.copy(env.sky); facadeUniforms.uNight.value = 0.28 + 0.25 * THREE.MathUtils.smoothstep(env.fogFar, 300, 600)
    groundMaterial.color.copy(env.ground)
    if (sun.current) { // one sun for the whole journey; the shadow frustum follows the bike
      const sc = sun.current.shadow.camera, c = snapShadowCentre(s.p, SUN_DIR, (sc.right - sc.left) / sun.current.shadow.mapSize.x, _snap) // texel-snapped: no shadow shimmer
      sun.current.position.copy(c).addScaledVector(SUN_DIR, 90)
      sun.current.target.position.copy(c); sun.current.target.updateMatrixWorld()
    }
    // owner: About is a scene of its own - round to the rider's front quarter, following the mouse a little
    {
      about.w += ((location.hash === '#about' && !film.active ? 1 : 0) - about.w) * (reduced ? 1 : damp(location.hash === '#about' ? 5 : 1.8, dt))
      story.about = THREE.MathUtils.smoothstep(about.w, 0, 1)
      about.t = location.hash === '#about' && !film.active ? about.t + dt : 0
      if (about.w > 1e-3) {
        const t = journey.current, tg = tangentAt(t, about.tg), rt = rightOf(tg, about.rt), c = pointAt(t, about.c).addScaledVector(rt, steer.lat)
        const narrow = innerWidth < innerHeight
        // owner 12/24: front view: the rider stands at the start line facing the lens (and Gangnam); the Imae apartments stand behind them
        about.pos.copy(c).addScaledVector(tg, narrow ? 12.5 : 10.5).addScaledVector(rt, 2.2 + pointer.x * 0.35); about.pos.y += 2.1 + pointer.y * 0.2
        about.look.copy(c).addScaledVector(rt, narrow ? 0 : 1.6); about.look.y += narrow ? 0.5 : 1.0
        about.m.lookAt(about.pos, about.look, UP); about.q.setFromRotationMatrix(about.m)
        const w = THREE.MathUtils.smoothstep(about.w, 0, 1)
        camera.position.lerp(about.pos, w); camera.quaternion.slerp(about.q, w)
      }
    }
    // debug-only free camera for art-direction screenshots: window.__shot = { pos, look, fov }
    const shot = (window as unknown as { __shot?: { pos: number[]; look: number[]; fov?: number } }).__shot
    if (shot && location.search.includes('debug')) { camera.position.set(shot.pos[0], shot.pos[1], shot.pos[2]); camera.lookAt(shot.look[0], shot.look[1], shot.look[2]); if (shot.fov) { pc.fov = shot.fov; pc.updateProjectionMatrix() } }
    const ci = chapterIndexAt(tt + 0.012)
    if (ci !== s.ch) { s.ch = ci; useUi.getState().setChapter(ci) }
  }, -1)
  return null
}
