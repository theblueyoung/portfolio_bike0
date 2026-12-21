import { Suspense, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { journey, steer } from '../../store/journey'
import { story } from '../../store/story'
import Flight from '../Flight'
import { film, heroAt } from '../RouteFilm'
import { MODELS } from '../../config/models'
import { pointAt, rightOf, tangentAt, yawOf } from '../path'

const _side = new THREE.Vector3()
import PlaceholderBike from './PlaceholderBike'
import PlaceholderCharacter from './PlaceholderCharacter'
import { lean } from './motion'
import { GlbBike, GlbCharacter, Safe, preloadModels, heroDir, HERO_HIDE_AT, type HeroSeg } from './Glb'

preloadModels() // start fetching configured GLBs immediately (no-op while MODELS are null)

const FILM_HERO = 47 // seconds of RouteFilm that belong to the hero (third person to Glebe)
const H = 1 / 30 // finite-difference step for the flight attitude
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _v = new THREE.Vector3()
const yawAt = (t: number) => {
  heroAt(Math.max(0, t - H), _a); heroAt(t + H, _b); _v.subVectors(_b, _a)
  return Math.atan2(-_v.x, -_v.z)
}
const wrapPi = (a: number) => a - Math.PI * 2 * Math.round(a / (Math.PI * 2))

/**
 * Rider root: only places the group on the path. Models are children and swappable:
 * set paths in src/config/models.ts. Forward = -Z, origin = ground contact under the bike centre.
 * RouteFilm: while film.active the root follows heroAt (origin = body centre, attitude from the derivative), the bike is hidden
 * and only the character flies, for the first HERO_HIDE_AT seconds. Flight (the cloud deck) is a sibling in world space.
 */
export default function Rider() {
  const root = useRef<THREE.Group>(null!)
  const bike = useRef<THREE.Group>(null!)
  const char = useRef<THREE.Group>(null!)
  const v = useRef({ p: new THREE.Vector3(), t: new THREE.Vector3() })
  useFrame(() => {
    const r = root.current
    r.rotation.order = 'YXZ'
    if (film.active) {
      const t = THREE.MathUtils.clamp(film.time, 0, FILM_HERO)
      heroAt(t, r.position)
      heroAt(Math.max(0, t - H), _a); heroAt(t + H, _b); _v.subVectors(_b, _a)
      const yaw = Math.atan2(-_v.x, -_v.z)
      const pitch = Math.atan2(_v.y, Math.hypot(_v.x, _v.z)) // body along the velocity: steep on the climb, nose-down on the glide
      const turn = wrapPi(yawAt(t + 0.2) - yawAt(Math.max(0, t - 0.2))) / 0.4 // rad/s
      const bank = THREE.MathUtils.clamp(turn * 1.5, -0.45, 0.45) /* owner 12/18: a visible lean into the left turn (was 0.45: ~5 degrees, unreadable) */ + 0.05 * Math.sin(t * 1.9) + 0.025 * Math.sin(t * 5.3 + 1)
      r.rotation.set(pitch, yaw, bank)
      r.visible = true // story.fp is irrelevant here; the film camera decides
      bike.current.visible = false
      char.current.visible = film.time >= 0 && film.time < HERO_HIDE_AT
      return
    }
    pointAt(journey.current, v.current.p); tangentAt(journey.current, v.current.t)
    rightOf(v.current.t, _side)
    r.position.copy(v.current.p).addScaledVector(_side, steer.lat)
    r.position.y += story.lift
    r.rotation.y = yawOf(v.current.t.addScaledVector(_side, Math.max(-0.35, Math.min(0.35, (steer.target - steer.lat) * 0.25)) * Math.sign(journey.velocity || 1)).normalize()) // nose toward where it is steering
    r.rotation.x = story.pitch
    r.rotation.z = lean() // stopped stance: lean about the ground contact (0 while riding / on the intro shot)
    r.visible = !story.fp // first-person beats: the camera sits at the rider's eyes
    bike.current.visible = char.current.visible = true
  })
  const charFallback = <PlaceholderSwap />
  return (
    <>
      <group ref={root}>
        <group ref={bike}>
          {MODELS.bike
            ? <Safe fallback={<PlaceholderBike />}><Suspense fallback={<PlaceholderBike />}><GlbBike path={MODELS.bike} /></Suspense></Safe>
            : <PlaceholderBike />}
        </group>
        <group ref={char}>
          {MODELS.character
            ? <Safe fallback={charFallback}><Suspense fallback={charFallback}><GlbCharacter path={MODELS.character} /></Suspense></Safe>
            : charFallback}
        </group>
      </group>
      <Flight /> {/* world space: independent of the rider's rotation / visibility */}
    </>
  )
}

/** Placeholder character: pedalling block-out normally, prone hero block-out during the film. */
function PlaceholderSwap() {
  const ride = useRef<THREE.Group>(null!), hero = useRef<THREE.Group>(null!)
  useFrame(() => { ride.current.visible = !film.active; hero.current.visible = film.active })
  return (
    <>
      <group ref={ride}><PlaceholderCharacter /></group>
      <group ref={hero} visible={false}><PlaceholderHero /></group>
    </>
  )
}

// ---------------------------------------------------------------- placeholder hero (same V1 palette, same pose as the GLB rig)
const C = { sweater: '#4b4e56', inner: '#f4f1ea', skin: '#e9cbb0', hair: '#6a4a36', denim: '#a9c2dc', sock: '#f08fb0', shoe: '#d9c4a2', bag: '#17181b', frame: '#2b2b2b' }
const M = ({ c }: { c: string }) => <meshStandardMaterial color={c} flatShading />
const Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1)
const LEN = { upper: 0.29, fore: 0.27, thigh: 0.44, calf: 0.42, foot: 0.2 }
const _d = new THREE.Vector3(), _r = new THREE.Vector3(), _x = new THREE.Vector3(), _m = new THREE.Matrix4(), NECK = new THREE.Vector3()
const P = { pelvis: new THREE.Vector3(), chest: new THREE.Vector3(), j0: new THREE.Vector3(), j1: new THREE.Vector3(), j2: new THREE.Vector3(), j3: new THREE.Vector3() }

function seg(o: THREE.Object3D, a: THREE.Vector3, b: THREE.Vector3, f0 = 0, f1 = 1) {
  _d.subVectors(b, a)
  o.position.copy(a).addScaledVector(_d, (f0 + f1) / 2)
  const len = _d.length() * (f1 - f0)
  o.quaternion.setFromUnitVectors(Y, _d.normalize())
  o.scale.set(1, Math.max(len, 1e-3), 1)
}
/** orient o so local +Y = d and local -Z = r (front) */
function frame(o: THREE.Object3D, d: THREE.Vector3, r: THREE.Vector3) {
  const y = d.clone().normalize(), z = r.clone().addScaledVector(y, -r.dot(y)).normalize().negate()
  _x.crossVectors(y, z)
  o.quaternion.setFromRotationMatrix(_m.makeBasis(_x, y, z))
}

function PlaceholderHero() {
  const torso = useRef<THREE.Group>(null!), head = useRef<THREE.Group>(null!)
  const parts = useRef<Record<string, THREE.Object3D>>({})
  const reg = (k: string) => (o: THREE.Object3D | null) => { if (o) parts.current[k] = o }
  const dir = (s: HeroSeg, side: number, t: number, out: THREE.Vector3) => { heroDir(s, side, t, out, _r); return out }
  useFrame(() => {
    const t = Math.max(0, film.time), p = parts.current
    // spine: pelvis behind the origin, chest ahead of it (origin = body centre = heroAt)
    heroDir('spine_02', 0, t, _d, _r)
    P.pelvis.copy(_d).multiplyScalar(-0.24); P.chest.copy(_d).multiplyScalar(0.24)
    torso.current.position.set(0, 0, 0); frame(torso.current, _d, _r)
    const neck = dir('neck', 0, t, NECK)
    heroDir('head', 0, t, _d, _r)
    head.current.position.copy(P.chest).addScaledVector(neck, 0.2).addScaledVector(_d, 0.1); frame(head.current, _d, _r)
    for (const side of [-1, 1]) {
      const k = side > 0 ? 'r' : 'l'
      // arm: shoulder → elbow → wrist
      P.j0.copy(P.chest).addScaledVector(dir('clavicle', side, t, _x), 0.17)
      P.j1.copy(P.j0).addScaledVector(dir('upperarm', side, t, _x), LEN.upper)
      P.j2.copy(P.j1).addScaledVector(dir('lowerarm', side, t, _x), LEN.fore)
      seg(p[`sleeve${k}`], P.j0, P.j1, -0.08, 1.04); seg(p[`fore${k}`], P.j1, P.j2)
      p[`hand${k}`].position.copy(P.j2).addScaledVector(dir('hand', side, t, _x), 0.06)
      // leg: hip → knee → ankle → toes
      P.j0.set(0.1 * side, -0.03, 0).add(P.pelvis)
      P.j1.copy(P.j0).addScaledVector(dir('thigh', side, t, _x), LEN.thigh)
      P.j2.copy(P.j1).addScaledVector(dir('calf', side, t, _x), LEN.calf)
      seg(p[`shorts${k}`], P.j0, P.j1, -0.1, 0.45); seg(p[`thigh${k}`], P.j0, P.j1); seg(p[`calf${k}`], P.j1, P.j2)
      P.j3.copy(P.j2).addScaledVector(dir('calf', side, t, _x), -0.08)
      seg(p[`sock${k}`], P.j3, P.j2, 0, 1.15)
      dir('foot', side, t, _x)
      p[`shoe${k}`].position.copy(P.j2).addScaledVector(_x, LEN.foot * 0.45)
      p[`shoe${k}`].quaternion.setFromUnitVectors(Z, _x)
    }
  })
  return (
    <group>
      <group ref={torso}>
        {/* local +Y = spine (toward the head), local -Z = belly */}
        <mesh castShadow><capsuleGeometry args={[0.16, 0.34, 4, 8]} /><M c={C.sweater} /></mesh>
        <mesh position={[0, 0.3, -0.02]}><cylinderGeometry args={[0.1, 0.1, 0.06, 10]} /><M c={C.inner} /></mesh>
        <mesh position={[0.17, -0.18, 0.06]} castShadow><boxGeometry args={[0.1, 0.22, 0.18]} /><M c={C.bag} /></mesh>
        <mesh position={[0, 0.02, 0.0]} rotation={[0, 0, -0.55]}><boxGeometry args={[0.34, 0.025, 0.36]} /><M c={C.bag} /></mesh>
      </group>
      <group ref={head}>
        {/* local +Y = crown, local -Z = face */}
        <mesh castShadow><sphereGeometry args={[0.14, 12, 10]} /><M c={C.skin} /></mesh>
        <mesh position={[0, 0.04, 0.03]} castShadow><sphereGeometry args={[0.152, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.62]} /><M c={C.hair} /></mesh>
        {[-0.055, 0.055].map((x) => <mesh key={x} position={[x, 0.01, -0.135]}><torusGeometry args={[0.04, 0.006, 6, 14]} /><M c={C.frame} /></mesh>)}
      </group>
      {(['l', 'r'] as const).map((k) => (
        <group key={k}>
          <mesh ref={reg(`sleeve${k}`)} castShadow><cylinderGeometry args={[0.062, 0.055, 1, 8]} /><M c={C.sweater} /></mesh>
          <mesh ref={reg(`fore${k}`)} castShadow><cylinderGeometry args={[0.045, 0.04, 1, 8]} /><M c={C.skin} /></mesh>
          <mesh ref={reg(`hand${k}`)} castShadow><sphereGeometry args={[0.055, 8, 6]} /><M c={C.skin} /></mesh>
          <mesh ref={reg(`shorts${k}`)} castShadow><cylinderGeometry args={[0.1, 0.095, 1, 8]} /><M c={C.denim} /></mesh>
          <mesh ref={reg(`thigh${k}`)} castShadow><cylinderGeometry args={[0.072, 0.062, 1, 8]} /><M c={C.skin} /></mesh>
          <mesh ref={reg(`calf${k}`)} castShadow><cylinderGeometry args={[0.062, 0.05, 1, 8]} /><M c={C.skin} /></mesh>
          <mesh ref={reg(`sock${k}`)} castShadow><cylinderGeometry args={[0.064, 0.064, 1, 8]} /><M c={C.sock} /></mesh>
          <mesh ref={reg(`shoe${k}`)} castShadow><boxGeometry args={[0.11, 0.07, 0.26]} /><M c={C.shoe} /></mesh>
        </group>
      ))}
    </group>
  )
}
