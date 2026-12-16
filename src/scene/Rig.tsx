import { useEffect, useMemo } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import gsap from 'gsap'
import { journey, useUi } from '../store/journey'
import { chapterIndexAt } from '../data/chapters'
import { envAt, FOG_EXP2_K } from './env'
import { stepStance } from './rider/motion'
import { speedMul, pointAt, tangentAt, UP, SPEED_SCALE, T_END, tAtZ } from './path'
import { skyUniforms } from './Sky'
import { facadeUniforms, groundMaterial, SUN_DIR } from './materials'
import { snapShadowCentre } from './shadowSnap'
const _snap = new THREE.Vector3()
import { INTRO } from '../config/intro'
import { animClock, stepClock } from './animClock'

/** Intro blend (1 = opening shot, 0 = ride camera), tweened by GSAP on Start. */
export const intro = { mix: 1 }
/** rear-follow camera pulled in so the rider reads ~20 % bigger (PM P1133) */
const RIDE_ZOOM = 1.2

const V_MAX = 0.05 * SPEED_SCALE // progress/s — constant world speed (~40 units/s) regardless of path length
const STOP_ZONE = 0.04 // progress distance before the final stop where the bike eases to a halt
const FRICTION = 2.4 // 1/s exponential decay of velocity when input stops
export const REDUCED_EASE = 8 // 1/s: Reduced Motion eases to the input's distance and rests (~95 % in 0.37 s), no glide
const damp = (rate: number, dt: number) => 1 - Math.exp(-rate * dt)

/**
 * 1) Physics: wheel impulses → velocity → position (friction = natural deceleration, reverse supported).
 * 2) Rear-follow camera: rigidly attached to the bike (no translation lag/jitter);
 *    only heading, distance and height are smoothed, so turns and speed changes never snap or shake.
 */
export default function Rig({ sun }: { sun: React.RefObject<THREE.DirectionalLight | null> }) {
  const { camera, scene, gl } = useThree()
  const s = useMemo(() => ({
    p: new THREE.Vector3(), t: new THREE.Vector3(), st: new THREE.Vector3(0, 0, -1), up: new THREE.Vector3(),
    dir: new THREE.Vector3(), pos: new THREE.Vector3(), look: new THREE.Vector3(),
    dist: 0, height: 0, fov: 52, speed: 0, ch: -1, init: false, goal: -1,
  }), [])
  const started = useUi((u) => u.started)

  useEffect(() => {
    if (!started) return
    const reduced = useUi.getState().reduced
    gsap.to(intro, { mix: 0, duration: reduced ? 0.01 : INTRO.duration, ease: 'power2.inOut' })
  }, [started])

  useFrame((state, dtRaw) => {
    const dt = Math.min(dtRaw, 0.05)
    animClock.t = stepClock(animClock.t, dtRaw) // first useFrame (priority -1): the shared animation time for this frame
    const { reduced } = useUi.getState()
    const vmax = reduced ? V_MAX * 0.6 : V_MAX

    // ---------- movement
    if (journey.fast) {
      // Skip Journey: ease toward target, ignore wheel physics
      const before = journey.current
      journey.current = reduced ? journey.target : journey.current + (journey.target - journey.current) * damp(2.2, dt)
      if (Math.abs(journey.target - journey.current) < 2e-4) { journey.current = journey.target; journey.fast = false }
      journey.velocity = (journey.current - before) / Math.max(dt, 1e-4)
      journey.impulse = 0; s.goal = -1
    } else if (reduced) {
      // Reduced Motion: no coasting. Each input moves the distance a normal coast would cover (impulse / FRICTION, so the
      // same scroll gets you as far), eased to rest quickly at a capped speed. Pending distance is capped at one full coast.
      const before = journey.current
      if (s.goal < 0) s.goal = journey.current
      const cap = V_MAX / FRICTION
      s.goal = journey.current + Math.max(-cap, Math.min(cap, s.goal - journey.current + (journey.impulse / FRICTION) * speedMul(journey.current)))
      s.goal = Math.max(0, Math.min(T_END, s.goal)); journey.impulse = 0
      const maxStep = V_MAX * speedMul(journey.current) * dt // never faster than normal riding; short instead of slow-and-long
      const step = Math.max(-maxStep, Math.min(maxStep, (s.goal - journey.current) * damp(REDUCED_EASE, dt)))
      journey.current = Math.abs(s.goal - journey.current) < 1e-6 ? s.goal : journey.current + step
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
      const room = Math.max(0, T_END - journey.current)
      if (v > 0) v = Math.min(v, (room * vmax) / STOP_ZONE)
      let pos = journey.current + v * speedMul(journey.current) * dt // empty stretches are ridden faster (landmark zones stay at the base pace)
      if (pos <= 0) { pos = 0; if (v < 0) v = 0 } else if (pos >= T_END - 1e-5) { pos = T_END; if (v > 0) v = 0 }
      journey.current = pos; journey.velocity = v
    }
    if (!journey.fast) journey.target = journey.current

    stepStance(dt, vmax, started && intro.mix < 0.02, reduced)

    // ---------- camera
    const tt = journey.current
    pointAt(tt, s.p); tangentAt(tt, s.t)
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
    // Reduced Motion: camera distance / height / fov follow their targets directly (no drift after the instant intro cut);
    // those targets already blend continuously with position between chapters, so nothing jumps while riding
    s.dist = reduced ? dist : s.dist + (dist - s.dist) * damp(m > 0.001 ? 8 : 3, dt)
    s.height = reduced ? height : s.height + (height - s.height) * damp(m > 0.001 ? 8 : 3, dt)

    // orbit around the bike: angle 0 = directly behind, (180° - frontAngle) = front-45°
    const orbit = INTRO.side * (Math.PI - (INTRO.frontAngleDeg * Math.PI) / 180) * m
    const idle = !started && !reduced ? Math.sin(animClock.t / 2.6) * INTRO.drift : 0 // slow sway on the intro screen (no jump after a background tab)
    s.pos.copy(s.st).multiplyScalar(-s.dist).applyAxisAngle(UP, orbit + idle).add(s.p).addScaledVector(UP, s.height)
    s.pos.sub(s.p).multiplyScalar(1 / (1 + (RIDE_ZOOM - 1) * (1 - m))).add(s.p) // rear-follow: rider ~20 % larger on screen (blends out for the intro face shot)
    s.look.copy(s.p).addScaledVector(s.st, lerp(6.5, INTRO.lookAhead)).addScaledVector(UP, lerp(env.look, INTRO.lookY)) // ride: bike sits below centre
    // intro: shift the subject toward the right third so the title copy on the left never covers the face (wide screens only)
    if (m > 0 && portrait) s.look.y -= 2 * s.dist * Math.tan((s.fov * Math.PI) / 360) * INTRO.portraitLift * m // phones: lift subject above the bottom copy
    if (m > 0 && aspect > 1.2) {
      const visW = 2 * s.dist * Math.tan((s.fov * Math.PI) / 360) * aspect
      s.dir.subVectors(s.look, s.pos).normalize(); s.dir.cross(UP).normalize()
      s.look.addScaledVector(s.dir, -visW * INTRO.shiftX * m)
    }
    camera.position.copy(s.pos)
    camera.lookAt(s.look)
    if (import.meta.env.DEV || location.search.includes('debug')) Object.assign(window as unknown as object, { __cam: camera, __scene: scene, __gl: gl, __tAtZ: tAtZ, __journey: journey })

    const pc = camera as THREE.PerspectiveCamera
    const fovGoal = lerp(env.fov + (reduced ? 0 : s.speed * 4), INTRO.fov)
    s.fov = reduced ? fovGoal : s.fov + (fovGoal - s.fov) * damp(4, dt)
    pc.fov = s.fov; pc.updateProjectionMatrix()

    // ---------- environment
    gl.toneMappingExposure = 1.15 + 0.25 * Math.max(0, m) // intro face shot: a touch brighter so face/glasses/bag read
    const fog = scene.fog as THREE.FogExp2
    fog.color.copy(env.fog); fog.density = (FOG_EXP2_K * env.fogK) / env.fogFar
    skyUniforms.uTop.value.copy(env.skyTop); skyUniforms.uHorizon.value.copy(env.sky)
    facadeUniforms.uSky.value.copy(env.sky); facadeUniforms.uNight.value = 0.28 + 0.25 * THREE.MathUtils.smoothstep(env.fogFar, 300, 600)
    groundMaterial.color.copy(env.ground)
    if (sun.current) { // one sun for the whole journey; the shadow frustum follows the bike
      const sc = sun.current.shadow.camera, c = snapShadowCentre(s.p, SUN_DIR, (sc.right - sc.left) / sun.current.shadow.mapSize.x, _snap) // texel-snapped: no shadow shimmer while riding
      sun.current.position.copy(c).addScaledVector(SUN_DIR, 90)
      sun.current.target.position.copy(c); sun.current.target.updateMatrixWorld()
    }
    // debug-only free camera for art-direction screenshots: window.__shot = { pos, look, fov }
    const shot = (window as unknown as { __shot?: { pos: number[]; look: number[]; fov?: number } }).__shot
    if (shot && location.search.includes('debug')) { camera.position.set(shot.pos[0], shot.pos[1], shot.pos[2]); camera.lookAt(shot.look[0], shot.look[1], shot.look[2]); if (shot.fov) { pc.fov = shot.fov; pc.updateProjectionMatrix() } }
    const ci = chapterIndexAt(tt + 0.012)
    if (ci !== s.ch) { s.ch = ci; useUi.getState().setChapter(ci) }
  }, -1)
  return null
}
