import { Component, useLayoutEffect, useMemo, useRef, type ReactNode } from 'react'
import { useUi, journey } from '../../store/journey'
import { useStory } from '../../store/story'
import { useFrame } from '@react-three/fiber'
import { useGLTF } from '@react-three/drei'
import * as THREE from 'three'
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js'
import { crankAngle, restBlend, wheelAngle } from './motion'

import { MODELS } from '../../config/models'
import { film } from '../RouteFilm'
import { pointer, lookActive } from '../../store/pointer'

// ======================================================================================================================
// Hero flight pose (RouteFilm). One original prone "flying hero" pose shared by the GLB rig and the placeholder:
// body flat along the flight line, right fist punched forward, left arm swept back with a relaxed elbow, legs trailing,
// left knee a little bent — slightly asymmetric, with wind flutter. Canonical frame: right = +X, up = +Y, head/travel = -Z.
// ======================================================================================================================
export const HERO_HIDE_AT = 46.5 // film seconds: the camera is back at the eyes entering Glebe (RouteFilm FILM_FP_BACK)
export const HERO_BLEND = 0.6 // seconds to blend out of the clip pose at the start of the film
export const HERO_REACH = 1 // +1 = the right arm punches forward
export type HeroSeg = 'pelvis' | 'spine_01' | 'spine_02' | 'spine_03' | 'neck' | 'head' | 'clavicle' | 'upperarm' | 'lowerarm' | 'hand' | 'thigh' | 'calf' | 'foot' | 'ball'

const DOWN = new THREE.Vector3(0, -1, 0)
const sm = THREE.MathUtils.smoothstep
/** (side, forward, up) → canonical vector */
const set = (o: THREE.Vector3, s: number, f: number, u: number) => o.set(s, u, -f).normalize()
/** wind: two detuned sines */
const wv = (t: number, f: number, p: number) => Math.sin(t * f + p) + 0.45 * Math.sin(t * f * 2.31 + p * 1.7)
/** buffeting is strongest while punching up through the cloud deck */
const gust = (t: number) => 1 + 0.6 * sm(t, 0.4, 1.4) * (1 - sm(t, 3.6, 5.2))
const CH = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()], _neg = new THREE.Vector3()

function armChain(reach: boolean, k: number, t: number) {
  const g = gust(t)
  if (reach) { // straight punch, a hair outboard of the head line
    set(CH[0], (0.1 + 0.025 * g * wv(t, 7.3, 0.4)) * k, 1, 0.07 + 0.03 * g * wv(t, 6.1, 1.3))
    set(CH[1], (0.03 + 0.02 * g * wv(t, 8.9, 2.0)) * k, 1, 0.04 + 0.025 * g * wv(t, 7.7, 0.3))
    set(CH[2], 0.02 * k, 1, 0.02 + 0.02 * g * wv(t, 9.4, 1.1))
  } else { // swept back: upper arm out/back/down, forearm back toward the hip, elbow ≈ 50°
    set(CH[0], (0.56 + 0.04 * g * wv(t, 5.3, 0.9)) * k, -0.5, -0.67 + 0.04 * g * wv(t, 4.7, 2.2))
    set(CH[1], (-0.16 + 0.05 * g * wv(t, 9.8, 0.2)) * k, -0.91, -0.38 + 0.06 * g * wv(t, 8.3, 1.6))
    set(CH[2], -0.1 * k, -0.95, -0.25 + 0.08 * g * wv(t, 11.2, 0.7))
  }
}
function legChain(bent: boolean, k: number, t: number) {
  const g = gust(t)
  if (bent) {
    set(CH[0], 0.13 * k, -1, -0.16 + 0.02 * g * wv(t, 4.1, 0.5))
    set(CH[1], 0.06 * k, -0.9, 0.4 + 0.07 * g * wv(t, 6.7, 1.9))
    set(CH[2], 0.03 * k, -1, 0.12 + 0.08 * g * wv(t, 9.1, 0.8))
  } else {
    set(CH[0], 0.08 * k, -1, -0.1 + 0.02 * g * wv(t, 4.6, 2.4))
    set(CH[1], 0.05 * k, -1, 0.03 + 0.05 * g * wv(t, 7.2, 0.1))
    set(CH[2], 0.02 * k, -1, -0.28 + 0.07 * g * wv(t, 10.3, 2.9))
  }
}
const perp = (out: THREE.Vector3, v: THREE.Vector3, axis: THREE.Vector3) => { out.copy(v).addScaledVector(axis, -v.dot(axis)); return out.lengthSq() < 1e-4 ? out.copy(DOWN) : out.normalize() }

/**
 * Hero pose for one segment. side: +1 right, -1 left. d = segment axis (toward the child joint / crown / toes),
 * r = its front reference (belly, elbow crease, kneecap, instep). Canonical frame (see above).
 */
export function heroDir(seg: HeroSeg, side: number, t: number, d: THREE.Vector3, r: THREE.Vector3) {
  const g = gust(t), k = side
  switch (seg) {
    case 'pelvis': set(d, 0, 1, 0.08); set(r, 0.05, 0.08, -1); break
    case 'spine_01': set(d, 0.012 * g * wv(t, 3.1, 0), 1, 0.14); set(r, 0.04, 0.14, -1); break
    case 'spine_02': set(d, 0.012 * g * wv(t, 3.4, 1), 1, 0.22); set(r, 0.03, 0.22, -1); break
    case 'spine_03': set(d, 0.015 * g * wv(t, 2.9, 2), 1, 0.3); set(r, 0.02, 0.3, -1); break
    case 'neck': set(d, 0.02, 1, 0.8 + 0.04 * g * wv(t, 2.3, 1)); set(r, 0, 0.8, -1); break
    case 'head': set(d, 0.04 * HERO_REACH + 0.03 * g * wv(t, 2.7, 0.5), 0.6, 1); set(r, 0.12 * HERO_REACH, 1, -0.6); break
    case 'clavicle':
      if (k === HERO_REACH) set(d, 0.85 * k, 0.45, 0.12); else set(d, 0.95 * k, -0.08, 0.1)
      r.copy(DOWN); break
    case 'upperarm': case 'lowerarm': case 'hand': {
      const reach = k === HERO_REACH, i = seg === 'upperarm' ? 0 : seg === 'lowerarm' ? 1 : 2
      armChain(reach, k, t); d.copy(CH[i])
      if (reach) r.copy(DOWN)
      else if (i === 0) perp(r, CH[1], CH[0]) // crease faces the forearm
      else { perp(r, _neg.copy(CH[0]).negate(), CH[1]) } // forearm/hand: crease faces the upper arm
      break
    }
    case 'thigh': case 'calf': case 'foot': case 'ball': {
      const i = seg === 'thigh' ? 0 : seg === 'calf' ? 1 : 2
      legChain(k !== HERO_REACH, k, t); d.copy(CH[i]); r.copy(DOWN) // kneecap and instep face the ground
      break
    }
  }
}

// ---- GLB skin rig: bind (rest) pose based, applied after the mixer, in world space through every parent (root/armature included)
const HERO_BONES: [string, HeroSeg, number][] = [
  ['pelvis', 'pelvis', 0], ['spine_01', 'spine_01', 0], ['spine_02', 'spine_02', 0], ['spine_03', 'spine_03', 0], ['neck_01', 'neck', 0], ['head', 'head', 0],
  ...(['l', 'r'] as const).flatMap((s) => {
    const k = s === 'r' ? 1 : -1
    return [[`clavicle_${s}`, 'clavicle', k], [`upperarm_${s}`, 'upperarm', k], [`lowerarm_${s}`, 'lowerarm', k], [`hand_${s}`, 'hand', k],
      [`thigh_${s}`, 'thigh', k], [`calf_${s}`, 'calf', k], [`foot_${s}`, 'foot', k], [`ball_${s}`, 'ball', k]] as [string, HeroSeg, number][]
  }),
]
/** rest-direction child of each bone (bone → child joint); absent = use the model up axis */
const CHILD: Record<string, string> = {
  spine_01: 'spine_02', spine_02: 'spine_03', spine_03: 'neck_01', neck_01: 'head',
  clavicle_l: 'upperarm_l', upperarm_l: 'lowerarm_l', lowerarm_l: 'hand_l', thigh_l: 'calf_l', calf_l: 'foot_l', foot_l: 'ball_l',
  clavicle_r: 'upperarm_r', upperarm_r: 'lowerarm_r', lowerarm_r: 'hand_r', thigh_r: 'calf_r', calf_r: 'foot_r', foot_r: 'ball_r',
}
/** bones without a useful child reuse their parent segment's direction */
const ALONG: Record<string, [string, string]> = { hand_l: ['lowerarm_l', 'hand_l'], hand_r: ['lowerarm_r', 'hand_r'], ball_l: ['foot_l', 'ball_l'], ball_r: ['foot_r', 'ball_r'] }

type HeroBone = { b: THREE.Object3D; seg: HeroSeg; side: number; restQ: THREE.Quaternion; restP: THREE.Vector3; qb: THREE.Quaternion; pelvis: boolean; rd: THREE.Vector3 }
type HeroRig = { bones: HeroBone[]; sr: number; center: number; posed: boolean }

const _m = new THREE.Matrix4(), _m2 = new THREE.Matrix4(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _q3 = new THREE.Quaternion(), _qt = new THREE.Quaternion()
const _p = new THREE.Vector3(), _p2 = new THREE.Vector3(), _s = new THREE.Vector3(), _d = new THREE.Vector3(), _r = new THREE.Vector3()
const _x = new THREE.Vector3(), _y = new THREE.Vector3(), _z = new THREE.Vector3()
/** rotation taking the canonical basis to (x = d, y = r ⊥ d, z = x × y) */
function basisQ(d: THREE.Vector3, r: THREE.Vector3, out: THREE.Quaternion) {
  _x.copy(d).normalize()
  _y.copy(r).addScaledVector(_x, -r.dot(_x))
  if (_y.lengthSq() < 1e-6) { _y.set(_x.y, -_x.x, 0); if (_y.lengthSq() < 1e-6) _y.set(0, -_x.z, _x.y) }
  _y.normalize(); _z.crossVectors(_x, _y)
  return out.setFromRotationMatrix(_m.makeBasis(_x, _y, _z))
}
const boneName = (o: THREE.Object3D) => o.name.toLowerCase().replace(/^.*[:|]/, '')

function buildHeroRig(obj: THREE.Object3D): HeroRig | null {
  const by = new Map<string, THREE.Object3D>()
  obj.traverse((o) => { if ((o as THREE.Bone).isBone) { const n = boneName(o); if (!by.has(n)) by.set(n, o) } })
  if (HERO_BONES.some(([n]) => !by.has(n))) return null
  obj.updateMatrixWorld(true)
  const inv = _m2.copy(obj.matrixWorld).invert().clone()
  const mpos = (n: string) => new THREE.Vector3().setFromMatrixPosition(_m.multiplyMatrices(inv, by.get(n)!.matrixWorld))
  const sr = Math.sign(mpos('upperarm_r').x - mpos('upperarm_l').x) || 1
  const depth = (o: THREE.Object3D) => { let n = 0; for (let p = o.parent; p; p = p.parent) n++; return n }
  const bones = HERO_BONES.map(([n, seg, side]) => {
    const b = by.get(n)!
    _m.multiplyMatrices(inv, b.matrixWorld).decompose(_p, _q, _s) // rest model-space orientation
    const mq = _q.clone()
    if (CHILD[n]) _d.subVectors(mpos(CHILD[n]), mpos(n))
    else if (ALONG[n]) _d.subVectors(mpos(ALONG[n][1]), mpos(ALONG[n][0]))
    else _d.set(0, 1, 0)
    if (_d.lengthSq() < 1e-10) _d.set(0, 1, 0)
    const instep = seg === 'foot' || seg === 'ball'
    _r.set(0, instep ? 1 : 0, instep ? 0 : -1) // rest front reference: face/belly/crease/kneecap forward (-Z), instep up
    const q0 = basisQ(_d, _r, new THREE.Quaternion())
    return { b, seg, side, restQ: b.quaternion.clone(), restP: b.position.clone(), qb: q0.invert().multiply(mq), pelvis: n === 'pelvis', depth: depth(b), rd: _d.clone().normalize() }
  }).sort((a, c) => a.depth - c.depth) // parents first
  const center = 0.45 * mpos('spine_03').distanceTo(mpos('pelvis')) // pelvis sits this far behind the body centre
  return { bones, sr, center, posed: false }
}

function restoreHeroRig(rig: HeroRig) {
  for (const h of rig.bones) { h.b.quaternion.copy(h.restQ); h.b.position.copy(h.restP) }
  rig.posed = false
}

/** After the mixer: drive each listed bone to its hero orientation in world space (parent world, incl. root/armature, divided out). */
function applyHeroRig(rig: HeroRig, obj: THREE.Object3D, t: number, w: number) {
  obj.updateMatrixWorld(true)
  obj.matrixWorld.decompose(_p, _q3, _s) // model → world rotation
  for (const h of rig.bones) {
    heroDir(h.seg, h.side, t, _d, _r)
    _d.x *= rig.sr; _r.x *= rig.sr // canonical right → model right
    basisQ(_d, _r, _q).multiply(h.qb).premultiply(_q3) // target world orientation
    const parent = h.b.parent!
    parent.matrixWorld.decompose(_p2, _q2, _s)
    if (w < 1) { _qt.copy(_q); _q.copy(_q2).multiply(h.b.quaternion).slerp(_qt, w) } // blend from the clip pose
    h.b.quaternion.copy(_q2.invert().multiply(_q))
    if (h.pelvis) { // body centre at the model origin (heroAt is the body centre)
      _p.set(0, 0.025 * wv(t, 2.1, 0), rig.center).applyMatrix4(obj.matrixWorld)
      if (w < 1) _p.lerp(_p2.setFromMatrixPosition(h.b.matrixWorld), 1 - w)
      h.b.position.copy(parent.worldToLocal(_p))
    }
    h.b.updateMatrixWorld(true)
  }
  rig.posed = true
}

/** No usable UE skeleton: lay the whole (clip-posed) model prone around its chest instead. */
const PRONE = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2 + 0.1)
function applyHeroFallback(obj: THREE.Object3D, on: boolean) {
  if (on) { obj.quaternion.copy(PRONE); obj.position.set(0, -1.1, 0).applyQuaternion(PRONE) }
  else { obj.quaternion.identity(); obj.position.set(0, 0, 0) }
}

const url = (p: string) => import.meta.env.BASE_URL + p
export const preloadModels = () => { for (const p of [MODELS.bike, MODELS.character]) if (p) useGLTF.preload(url(p)) }
const shadows = (o: THREE.Object3D) => o.traverse((c) => { if ((c as THREE.Mesh).isMesh) { c.castShadow = true; c.receiveShadow = false } })

/** the loaded bike, so the rider's hands can find its grips */
const bikeRoot: { obj: THREE.Object3D | null } = { obj: null }
const GRIP = 0.2, GRIP_Y = 1.15, GRIP_Z = -0.43 // bike-local grip centres (x = ±GRIP), a touch behind the grip mesh so the palm wraps it

/** Bike GLB: spins nodes named Wheel_F / Wheel_R / Crank (optional Pedal_L / Pedal_R stay level). */
export function GlbBike({ path }: { path: string }) {
  const { scene } = useGLTF(url(path))
  const obj = useMemo(() => { const c = cloneSkinned(scene); shadows(c); return c }, [scene])
  const n = useMemo(() => ({ f: obj.getObjectByName('Wheel_F'), r: obj.getObjectByName('Wheel_R'), c: obj.getObjectByName('Crank'), pl: obj.getObjectByName('Pedal_L'), pr: obj.getObjectByName('Pedal_R') }), [obj])
  useFrame(() => {
    const w = wheelAngle(), c = crankAngle()
    if (n.f) n.f.rotation.x = w
    if (n.r) n.r.rotation.x = w
    if (n.c) n.c.rotation.x = c
    if (n.pl) n.pl.rotation.x = -c
    if (n.pr) n.pr.rotation.x = -c
  })
  useLayoutEffect(() => { bikeRoot.obj = obj; return () => { if (bikeRoot.obj === obj) bikeRoot.obj = null } }, [obj])
  return <primitive object={obj} />
}

/**
 * Character GLB. Clip contract (docs/ASSET_PIPELINE.md §3): clip `Pedal`, 1.0 s = one crank turn, forward motion = clip plays forward.
 * Forward travel makes crankAngle() decrease, so clip time = euclideanModulo(-crankAngle / 2π, 1) × duration (reverse scroll plays it backwards).
 * Falls back to the first clip only if there is no clip named `Pedal`.
 */
export const PEDAL_CLIP = 'Pedal'
/** Optional clip `Stop`: one pose (waiting, one foot down). Cross-faded against `Pedal` by the stance blend; without it the legs just keep scrubbing `Pedal`. */
export const STOP_CLIP = 'Stop'
export const WALK_CLIP = 'WalkMount'
const NO_WALK = true // owner 12/18: the rider starts on the bike; the walk-to-bike beat is off (owner 12/24: the staged walk was tried and dropped)
const WALK_AT = 2, WALK_LEN = 6 // seconds after `started`
export function pickPedalClip(clips: THREE.AnimationClip[]) { return clips.find((c) => c.name === PEDAL_CLIP) ?? clips.find((c) => c.name !== WALK_CLIP) }

// ---- NATURAL-WALK: the WalkMount clip moves the body (Root) well but its limbs are linear ramps with locked knees and dead arms. While the
// Root is travelling, the limbs are driven by a human gait instead: hips swing, the knee folds through the swing and gives a little on
// landing, the foot rolls heel-to-toe, arms counter-swing with a soft elbow, pelvis and shoulders twist against each other. The phase
// advances with the distance actually covered, so the feet do not slide; it fades back to the clip pose as the walk slows to a stop.
const STRIDE = 1.2 // metres per full cycle (two steps) at the clip's 1.15 m/s -> ~115 steps / min
const pk = (x: number, c: number, n: number) => Math.pow(Math.max(0, Math.cos(x - c)), n)
function walkDir(h: HeroBone, ph: number, g: number, d: THREE.Vector3, r: THREE.Vector3) {
  const k = h.side, ps = k > 0 ? ph + Math.PI : ph // left leg leads at ph, right half a cycle later
  const tw = -0.1 * g * Math.sin(ph) // pelvis yaw: the hip of the forward leg comes forward
  const front = (a: number) => r.set(-Math.sin(a), 0, -Math.cos(a))
  switch (h.seg) {
    case 'pelvis': d.set(0.03 * g * Math.sin(ph), 1, 0); front(tw); break
    case 'spine_01': d.set(0, 1, -0.03); front(tw * 0.4); break
    case 'spine_02': d.set(0, 1, -0.05); front(-tw * 0.3); break
    case 'spine_03': d.set(0, 1, -0.06); front(-tw * 0.9); break
    case 'neck': d.set(0, 1, -0.14); front(-tw * 0.3); break
    case 'head': d.set(0, 1, 0.02); front(0); break
    case 'clavicle': d.set(k * Math.cos(tw * 0.9), 0.03, k * Math.sin(tw * 0.9)); front(-tw * 0.9); break
    case 'upperarm': case 'lowerarm': case 'hand': {
      const sw = -k * Math.sin(ph), a = g * (sw > 0 ? 0.3 : 0.38) * sw // arm swings with the opposite leg, a touch further back than forward
      const e = h.seg === 'upperarm' ? 0 : 0.2 + g * (0.16 + 0.2 * Math.max(0, sw)) // elbow never locks, bends more on the forward swing
      d.set(k * (h.seg === 'upperarm' ? 0.13 : 0.03), -Math.cos(a + e), -Math.sin(a + e)); r.set(-k * 0.5, 0, -1); break
    }
    case 'thigh': case 'calf': {
      const hip = g * (0.36 * Math.sin(ps) + 0.05)
      const knee = h.seg === 'thigh' ? 0 : 0.06 + g * (1.0 * pk(ps, 1.85 * Math.PI, 2) + 0.2 * pk(ps, 0.82 * Math.PI, 4))
      d.set(k * 0.03, -Math.cos(hip - knee), -Math.sin(hip - knee)); r.set(0, 0, -1); break
    }
    default: { // foot / ball: rest direction pitched about the hip axis (toe pushes off, heel lands first)
      const p = g * (-0.5 * pk(ps, 1.62 * Math.PI, 3) + 0.24 * pk(ps, 0.46 * Math.PI, 4)), c = Math.cos(p), s = Math.sin(p)
      d.set(h.rd.x, h.rd.y * c - h.rd.z * s, h.rd.y * s + h.rd.z * c); r.set(0, c, s)
    }
  }
}
const _qr = new THREE.Quaternion()
/** After the mixer: limbs to the gait pose (weight w), in the travelling Root's frame (`rootInv` = its rest orientation, inverted). */
function applyWalk(rig: HeroRig, root: THREE.Object3D, rootInv: THREE.Quaternion, ph: number, w: number) {
  root.updateWorldMatrix(true, false)
  root.matrixWorld.decompose(_p, _qr, _s); _qr.multiply(rootInv)
  for (const h of rig.bones) {
    walkDir(h, ph, w, _d, _r)
    _d.x *= rig.sr; _r.x *= rig.sr
    basisQ(_d, _r, _q).multiply(h.qb).premultiply(_qr)
    const parent = h.b.parent!
    parent.matrixWorld.decompose(_p2, _q2, _s)
    _qt.copy(_q); _q.copy(_q2).multiply(h.b.quaternion).slerp(_qt, w)
    h.b.quaternion.copy(_q2.invert().multiply(_q))
    h.b.updateMatrixWorld(true)
  }
}

/** BODY-SLIM: narrower shoulders and a flatter chest, done once on the shared bind geometry. Torso vertices close in on the upper-spine
 *  axis; arm vertices ride in with the shoulder by the same amount (their bones stay put: the 2-3 cm pivot offset is invisible). */
const SLIM_X = 0.86, SLIM_Z = 0.84
function slimBody(obj: THREE.Object3D) {
  obj.updateMatrixWorld(true)
  const bone = (n: string) => { let f: THREE.Object3D | undefined; obj.traverse((o) => { if (!f && (o as THREE.Bone).isBone && boneName(o) === n) f = o }); return f }
  const sp = bone('spine_03'), ul = bone('upperarm_l'), ur = bone('upperarm_r')
  if (!sp || !ul || !ur) return
  const c = new THREE.Vector3().setFromMatrixPosition(sp.matrixWorld), pl = new THREE.Vector3().setFromMatrixPosition(ul.matrixWorld), pr = new THREE.Vector3().setFromMatrixPosition(ur.matrixWorld)
  const ax = pr.clone().sub(pl).setY(0).normalize(), az = new THREE.Vector3(-ax.z, 0, ax.x), half = pr.distanceTo(pl) / 2
  const TORSO: Record<string, number> = { spine_01: 0.45, spine_02: 1, spine_03: 1, clavicle_l: 1, clavicle_r: 1, neck_01: 0.3 }
  const v = new THREE.Vector3(), m = new THREE.Matrix4(), mi = new THREE.Matrix4()
  obj.traverse((o) => {
    const sk = o as THREE.SkinnedMesh, g = sk.geometry
    if (!sk.isSkinnedMesh || g.userData.slim) return
    g.userData.slim = true
    const kind = sk.skeleton.bones.map((b) => { // per joint: torso weight, or +-1 for an arm chain
      const n = boneName(b); if (n in TORSO) return TORSO[n]
      for (let q: THREE.Object3D | null = b; q; q = q.parent) { const qn = boneName(q); if (qn === 'upperarm_l') return -2; if (qn === 'upperarm_r') return 2 }
      return 0
    })
    const pos = g.attributes.position, si = g.attributes.skinIndex, sw = g.attributes.skinWeight
    m.copy(sk.bindMatrix); mi.copy(m).invert()
    for (let i = 0; i < pos.count; i++) {
      let wt = 0, wa = 0
      for (let j = 0; j < 4; j++) { const kd = kind[si.getComponent(i, j)], w = sw.getComponent(i, j); if (Math.abs(kd) === 2) wa += w * Math.sign(kd); else wt += w * kd }
      if (!wt && !wa) continue
      v.fromBufferAttribute(pos, i).applyMatrix4(m)
      const dx = v.clone().sub(c).dot(ax), dz = v.clone().sub(c).dot(az)
      v.addScaledVector(ax, wt * (SLIM_X - 1) * dx - wa * (1 - SLIM_X) * half).addScaledVector(az, wt * (SLIM_Z - 1) * dz)
      v.applyMatrix4(mi); pos.setXYZ(i, v.x, v.y, v.z)
    }
    pos.needsUpdate = true
  })
}

/** NECK-SEAT: seen from the side the neck left the chest in front of the shoulders. The neck joint (head follows) moves back over the
 *  torso, in the upper-spine frame so it holds in every pose. Model space: front is -Z, so back is +Z. */
const NECK_BACK = 0.055
function seatNeck(obj: THREE.Object3D): (() => void) | undefined {
  let neck: THREE.Object3D | undefined
  obj.traverse((o) => { if (!neck && (o as THREE.Bone).isBone && boneName(o) === 'neck_01') neck = o })
  if (!neck?.parent) return undefined
  obj.updateMatrixWorld(true)
  const k = new THREE.Vector3().setFromMatrixScale(obj.matrixWorld).z || 1
  const p = new THREE.Vector3().setFromMatrixPosition(neck.matrixWorld).add(new THREE.Vector3(0, -0.012, NECK_BACK).multiplyScalar(k).applyQuaternion(obj.getWorldQuaternion(new THREE.Quaternion())))
  const off = neck.parent.worldToLocal(p).sub(neck.position), last = new THREE.Vector3(NaN, 0, 0), bone = neck
  // the clips key the neck position, so the offset goes on after the mixer each frame (skipped when nothing rewrote the bone)
  return () => { if (!bone.position.equals(last)) last.copy(bone.position.add(off)) }
}

/** owner: before the ride (and on About) the character turns head and shoulders toward the mouse */
function useLookAtPointer(obj: THREE.Object3D) {
  const bones = useMemo(() => ([['neck_01', 0.4], ['head', 0.75]] as const).flatMap(([n, k]) => {
    let b: THREE.Object3D | undefined
    obj.traverse((o) => { if (!b && (o as THREE.Bone).isBone && boneName(o) === n) b = o })
    return b ? [{ b, k, base: new THREE.Quaternion(), out: new THREE.Quaternion(NaN, 0, 0, 0) }] : []
  }), [obj])
  const s = useRef({ yaw: 0, pitch: 0 })
  const q = useMemo(() => ({ d: new THREE.Quaternion(), p: new THREE.Quaternion(), r: new THREE.Quaternion(), f: new THREE.Vector3(), c: new THREE.Vector3() }), [])
  useFrame(({ camera }, dt) => {
    const on = lookActive(), k = 1 - Math.exp(-5 * Math.min(dt, 0.1))
    obj.getWorldQuaternion(q.r)
    const facing = q.f.set(0, 0, -1).applyQuaternion(q.r).dot(camera.getWorldDirection(q.c)) < 0 ? -1 : 1 // camera in front: left and right swap
    s.current.yaw += ((on ? -pointer.x * 1.25 * facing : 0) - s.current.yaw) * k
    s.current.pitch += ((on ? pointer.y * 0.45 * facing : 0) - s.current.pitch) * k
    if (!on && Math.abs(s.current.yaw) < 1e-3 && Math.abs(s.current.pitch) < 1e-3) return
    camera.getWorldQuaternion(q.r)
    for (const h of bones) {
      if (h.b.quaternion.equals(h.out)) h.b.quaternion.copy(h.base); else h.base.copy(h.b.quaternion) // nothing rewrote the bone: don't stack
      q.d.setFromAxisAngle(UP_Y, s.current.yaw * h.k)
      q.p.setFromAxisAngle(RIGHT_X.set(1, 0, 0).applyQuaternion(q.r), s.current.pitch * h.k)
      q.d.multiply(q.p) // world-space turn
      h.b.parent!.getWorldQuaternion(q.p)
      h.b.quaternion.premultiply(q.p).premultiply(q.d).premultiply(q.p.invert())
      h.out.copy(h.b.quaternion)
    }
  })
}
/** two-bone arm IK: both hands sit on the grips (the clip's own hands float off the bars); keeps the clip's elbow direction */
/** owner 12/24: ready stance - at the start line (About, the walk-out, before the first scroll) the rider stands with both feet down beside the bike; it eases back to pedalling once the ride moves */
const FOOT_X = 0.3, FOOT_Y = 0.05, FOOT_Z = 0.02 // bike-local ground contact points (x = ±FOOT_X)
function useFootDown(obj: THREE.Object3D) {
  const legs = useMemo(() => (['l'] as const).map(  /* owner 12/24: only ever ONE foot down when stopping / stopped */(side) => {
    const f = (n: string) => { let b: THREE.Object3D | undefined; obj.traverse((o) => { if (!b && (o as THREE.Bone).isBone && boneName(o) === n + '_' + side) b = o }); return b }
    return { up: f('thigh'), lo: f('calf'), foot: f('foot'), sx: side === 'l' ? -1 : 1 }
  }), [obj])
  const m = useMemo(() => ({ A: new THREE.Vector3(), B: new THREE.Vector3(), C: new THREE.Vector3(), T: new THREE.Vector3(), E: new THREE.Vector3(), a: new THREE.Vector3(), p: new THREE.Vector3(),
    q: new THREE.Quaternion(), w: new THREE.Quaternion(), pq: new THREE.Quaternion() }), [])
  const st = useRef(0)
  const aim = (bone: THREE.Object3D, from: THREE.Vector3, to: THREE.Vector3, goal: THREE.Vector3) => {
    m.q.setFromUnitVectors(m.a.copy(to).sub(from).normalize(), m.p.copy(goal).sub(from).normalize())
    bone.getWorldQuaternion(m.w); m.w.premultiply(m.q)
    bone.parent!.getWorldQuaternion(m.pq); bone.quaternion.copy(m.pq.invert().multiply(m.w))
    bone.updateMatrixWorld(true)
  }
  useFrame((_, dt) => {
    const bike = bikeRoot.obj
    if (!bike || film.active) { st.current = 0; return }
    const ui = useUi.getState()
    const ready = ui.started ? (location.hash === '#about' || useStory.getState().walk || Math.abs(journey.velocity) < 0.0008) : true
    st.current += ((ready ? 1 : 0) - st.current) * (1 - Math.exp(-(ready ? 5 : 7) * dt))
    const w = st.current * st.current * (3 - 2 * st.current)
    if (w < 0.01) return
    bike.updateMatrixWorld(true); obj.updateMatrixWorld(true)
    for (const { up, lo, foot, sx } of legs) {
      if (!up || !lo || !foot) continue
      up.getWorldPosition(m.A); lo.getWorldPosition(m.B); foot.getWorldPosition(m.C)
      m.T.set(sx * FOOT_X, FOOT_Y, FOOT_Z); bike.localToWorld(m.T)
      m.T.lerpVectors(m.C, m.T, w)
      const l1 = m.A.distanceTo(m.B), l2 = m.B.distanceTo(m.C)
      const d = THREE.MathUtils.clamp(m.A.distanceTo(m.T), Math.abs(l1 - l2) + 1e-3, l1 + l2 - 1e-3)
      m.a.copy(m.T).sub(m.A).normalize()
      const x = (l1 * l1 - l2 * l2 + d * d) / (2 * d), h = Math.sqrt(Math.max(l1 * l1 - x * x, 0))
      m.p.copy(m.B).sub(m.A); m.p.addScaledVector(m.a, -m.p.dot(m.a)).normalize() // knee keeps the side the clip put it
      m.E.copy(m.A).addScaledVector(m.a, x).addScaledVector(m.p, h)
      aim(up, m.A, m.B, m.E)
      lo.getWorldPosition(m.B); foot.getWorldPosition(m.C)
      aim(lo, m.B, m.C, m.T)
    }
  })
}
function useGripHands(obj: THREE.Object3D) {
  const arms = useMemo(() => (['l', 'r'] as const).map((side) => {
    const f = (n: string) => { let b: THREE.Object3D | undefined; obj.traverse((o) => { if (!b && (o as THREE.Bone).isBone && boneName(o) === n + '_' + side) b = o }); return b }
    return { up: f('upperarm'), lo: f('lowerarm'), hand: f('hand'), sx: side === 'l' ? -1 : 1 }
  }), [obj])
  const m = useMemo(() => ({ A: new THREE.Vector3(), B: new THREE.Vector3(), C: new THREE.Vector3(), T: new THREE.Vector3(), E: new THREE.Vector3(), a: new THREE.Vector3(), p: new THREE.Vector3(),
    q: new THREE.Quaternion(), w: new THREE.Quaternion(), pq: new THREE.Quaternion() }), [])
  const aim = (bone: THREE.Object3D, from: THREE.Vector3, to: THREE.Vector3, goal: THREE.Vector3) => {
    m.q.setFromUnitVectors(m.a.copy(to).sub(from).normalize(), m.p.copy(goal).sub(from).normalize())
    bone.getWorldQuaternion(m.w); m.w.premultiply(m.q)
    bone.parent!.getWorldQuaternion(m.pq); bone.quaternion.copy(m.pq.invert().multiply(m.w))
    bone.updateMatrixWorld(true)
  }
  useFrame(() => {
    const bike = bikeRoot.obj
    if (!bike || film.active) return
    bike.updateMatrixWorld(true); obj.updateMatrixWorld(true)
    for (const { up, lo, hand, sx } of arms) {
      if (!up || !lo || !hand) continue
      up.getWorldPosition(m.A); lo.getWorldPosition(m.B); hand.getWorldPosition(m.C)
      m.T.set(sx * GRIP, GRIP_Y, GRIP_Z); bike.localToWorld(m.T)
      const l1 = m.A.distanceTo(m.B), l2 = m.B.distanceTo(m.C)
      const d = THREE.MathUtils.clamp(m.A.distanceTo(m.T), Math.abs(l1 - l2) + 1e-3, l1 + l2 - 1e-3)
      m.a.copy(m.T).sub(m.A).normalize()
      const x = (l1 * l1 - l2 * l2 + d * d) / (2 * d), h = Math.sqrt(Math.max(l1 * l1 - x * x, 0))
      m.p.copy(m.B).sub(m.A); m.p.addScaledVector(m.a, -m.p.dot(m.a)).normalize() // elbow stays on the side the clip put it
      m.E.copy(m.A).addScaledVector(m.a, x).addScaledVector(m.p, h)
      aim(up, m.A, m.B, m.E)
      lo.getWorldPosition(m.B); hand.getWorldPosition(m.C)
      aim(lo, m.B, m.C, m.T) // lower arm points its wrist at the grip
    }
  })
}
const UP_Y = new THREE.Vector3(0, 1, 0), RIGHT_X = new THREE.Vector3()

export function GlbCharacter({ path }: { path: string }) {
  const { scene, animations } = useGLTF(url(path))
  // SkeletonUtils.clone rebinds SkinnedMesh to the cloned bones (plain scene.clone keeps pointing at the original skeleton)
  // skinned bounds stay at the bind pose, so the narrow portrait frustum culled the rider off the bike; it is always on screen anyway
  const obj = useMemo(() => { const c = cloneSkinned(scene); shadows(c); c.traverse((o) => { if ((o as THREE.SkinnedMesh).isSkinnedMesh) o.frustumCulled = false }); slimBody(c); return c }, [scene])
  const clip = useMemo(() => pickPedalClip(animations), [animations])
  // Own mixer bound to the cloned skeleton. drei's useAnimations resolves its root from a ref that is still null on the
  // first render, which left the clip bound to nothing (the legs never moved from the bind pose).
  const mixer = useMemo(() => new THREE.AnimationMixer(obj), [obj])
  const action = useMemo(() => (clip ? mixer.clipAction(clip) : undefined), [mixer, clip])
  const stopAction = useMemo(() => { const c = animations.find((a) => a.name === STOP_CLIP); return c && c !== clip ? mixer.clipAction(c) : undefined }, [mixer, animations, clip])
  // Optional clip `WalkMount` (root motion included): first pose before start, played once WALK_AT..WALK_AT+WALK_LEN s after start, then blended into Pedal/Stop. Absent → old behaviour.
  const walk = useMemo(() => { const c = NO_WALK ? undefined : animations.find((a) => a.name === WALK_CLIP); return c ? mixer.clipAction(c) : undefined }, [mixer, animations])
  const t0 = useRef<number | null>(null)
  const pose = () => {
    if (!action || !clip) return
    action.time = THREE.MathUtils.euclideanModulo(-crankAngle() / (Math.PI * 2), 1) * clip.duration
    if (stopAction) { const w = restBlend(); action.setEffectiveWeight(1 - w); stopAction.setEffectiveWeight(w); stopAction.time = 0 } else action.setEffectiveWeight(1)
    mixer.update(0) // scrubbed by distance, never by wall-clock time
  }
  const tick = () => {
    if (!walk || !action) return pose()
    const { started, reduced } = useUi.getState()
    if (started && t0.current === null) t0.current = performance.now()
    const el = started && t0.current !== null ? (performance.now() - t0.current) / 1000 - WALK_AT : -1
    const k = el < 0 ? 0 : Math.min(el / WALK_LEN, 1) // 0 = first pose, 1 = finished
    walk.time = k * walk.getClip().duration
    const fade = reduced && started ? 0 : k < 1 ? 1 : 1 - Math.min((el - WALK_LEN) / 0.5, 1) // short blend into the riding pose
    walk.setEffectiveWeight(fade)
    if (k < 1 && fade > 0) { // waiting / walking: only the walk pose, limbs re-posed by the gait while the Root travels
      action.setEffectiveWeight(0); stopAction?.setEffectiveWeight(0); mixer.update(0)
      const g = gait.current
      if (rig && g.root) {
        const d = el < 0 ? 0 : g.root.position.distanceTo(g.last), dt = Math.max(el - g.el, 1e-3)
        const target = el < 0 || d > 0.5 ? 0 : THREE.MathUtils.smoothstep(d / dt, 0.15, 0.7) // d > 0.5: a seek, not a step
        g.w += (target - g.w) * Math.min(1, dt * 7); if (el < 0) { g.w = 0; g.ph = 0 }
        if (d <= 0.5) g.ph += (d / STRIDE) * Math.PI * 2
        g.last.copy(g.root.position); g.el = el
        if (g.w > 0.002) applyWalk(rig, g.root, g.inv, g.ph, g.w)
      }
      return
    }
    pose() // riding (pose() runs mixer.update with walk still weighted during the blend)
  }
  // initial pose before the first rendered frame (the intro shot shows the legs at crank angle 0, not the bind pose)
  useLayoutEffect(() => { if (!action) return; action.play(); action.paused = true; if (stopAction) { stopAction.play(); stopAction.paused = true } if (walk) { walk.play(); walk.paused = true; walk.clampWhenFinished = true } tick(); return () => { mixer.stopAllAction(); mixer.uncacheRoot(obj) } }, [action]) // eslint-disable-line react-hooks/exhaustive-deps
  // hero flight rig: rest pose captured from the freshly cloned skeleton, before any clip touches it
  const rig = useMemo(() => { const r = buildHeroRig(obj); if (!r) console.warn('[models] hero flight: UE bones missing, using whole-body fallback'); return r }, [obj])
  const fell = useRef(false)
  // NATURAL-WALK state: Root bone + its rest orientation (captured before any clip runs), gait phase / weight
  const gait = useRef(useMemo(() => { const root = obj.getObjectByName('Root'); obj.updateMatrixWorld(true); const q = new THREE.Quaternion(); root?.getWorldQuaternion(q); return { root, inv: q.invert(), last: new THREE.Vector3(), el: -1, ph: 0, w: 0 } }, [obj]))
  useFrame(() => { // priority 0: must run after Rig (-1), which advances journey.current
    if (rig?.posed) restoreHeroRig(rig) // un-pose first so the mixer (and un-keyed bones) start from the bind pose again → exact restore after the film
    tick()
    const on = film.active && film.time < HERO_HIDE_AT
    if (rig) { if (on) applyHeroRig(rig, obj, Math.max(0, film.time), sm(film.time, 0, HERO_BLEND)) }
    else if (on !== fell.current) { fell.current = on; applyHeroFallback(obj, on) }
  })
  useGripHands(obj)
  useFootDown(obj)
  const neckSeat = useMemo(() => seatNeck(obj), [obj])
  useFrame(() => neckSeat?.()) // registered last: runs after the mixer / hero rig above
  useLookAtPointer(obj)
  return <primitive object={obj} />
}

/** If a GLB fails to load, fall back to the placeholder instead of crashing the scene. */
export class Safe extends Component<{ fallback: ReactNode; children: ReactNode }, { err: boolean }> {
  state = { err: false }
  static getDerivedStateFromError() { return { err: true } }
  componentDidCatch(e: unknown) { console.warn('[models] GLB failed, using placeholder', e) }
  render() { return this.state.err ? this.props.fallback : this.props.children }
}
