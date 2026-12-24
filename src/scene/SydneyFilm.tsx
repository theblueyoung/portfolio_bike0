import { Suspense, useEffect, useLayoutEffect, useMemo, useRef, type RefObject } from 'react'
import * as THREE from 'three'
import { useFrame, useThree } from '@react-three/fiber'
import { useGLTF } from '@react-three/drei'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { Reflector } from 'three/addons/objects/Reflector.js'
import Inst, { xf, seg, type InstItem } from './Inst'
import { facadeUniforms, lawnMaterial, pavement } from './materials'
import { foliage, crownGeometry, treeGeometry, bark, plantTree as plantTreeBase } from './Foliage'
/** owner 12/24: fuller Sydney trees - every crown clump gets two jittered, slightly larger twins */
const _fm = new THREE.Matrix4(), _fs = new THREE.Matrix4()
const plantTree: typeof plantTreeBase = (trunks, leaves, x, z, h, green, yaw, y0) => {
  const n0 = leaves.length
  plantTreeBase(trunks, leaves, x, z, h, green, yaw, y0)
  const n1 = leaves.length
  for (let i = n0; i < n1; i++) for (let k = 1; k <= 2; k++) {
    const q = Math.sin((x * 12.9898 + z * 78.233 + i * 37.7 + k * 5.1)) * 43758.5453, f = q - Math.floor(q)
    _fm.makeTranslation((f - .5) * h * .28, (((f * 7) % 1) - .3) * h * .16, (((f * 13) % 1) - .5) * h * .28)
    _fs.makeScale(1.12, 1.05, 1.12)
    leaves.push({ m: _fm.clone().multiply(leaves[i].m).multiply(_fs), c: leaves[i].c })
  }
}
import { skyUniforms, SKY_SUN_GLSL } from './Sky'
import { LANDMARKS } from '../config/models'
import { TIER } from '../config/quality'
import { Safe } from './rider/Glb'
import { film } from './RouteFilm'
import { useUi } from '../store/journey'
import GlebeHome from './GlebeHome'

/**
 * Sydney film backdrop (local coords; the parent owns visibility + origin). Travel is -Z along x = 0, which stays clear.
 *   z  +90 .. -120  takeoff headland (clifftop park, ground y = 0, sea at SEA_O)
 *   z -120 .. -262  Bondi bay: layered ocean, surf foam, crescent beach, sandstone capes both sides
 *   z -262 .. -366  promenade, Bondi Park + Norfolk pines, Campbell Pde, terrace-house blocks (street on x = 0)
 *   z -366 .. -470  harbour (planar reflection), Opera House on Bennelong Point (-60, -393, turned 60° so its long axis runs SW -> NE,
 *                   left foreground of the arch), Harbour Bridge at z = -447
 *   z < -470        river along -Z (|x| < riverHW) to the horizon, quays + houses on both banks; left bank gap at z -470 .. -645 for
 *                   the quarter turn (x 0 -> -50 at z -500 .. -550) and <GlebeHome/> (other team), wrapped at [430, 0, -550] rot y +π/2
 *                   so its old z -510 front sits at x -80 facing the river (ground x -172 .. -78, z -627 .. -473)
 * All shader lookups (height texture, sea level) use group-local coordinates, so the parent may move the origin.
 */

const LOW = TIER === 'low'
const SEA_O = -8 // Bondi ocean surface
const SEA_H = -1.5 // harbour surface
const BZ = -447 // bridge centre line
const DECK = 22 // bridge deck top (camera passes at y 8: 13 m clearance under the girders)
const ARCH_L = 112 // half span between bearings
const PYLON_X = 121
const TRUSS_Z = 13
/** Opera House slot: centre, podium top, fitted footprint (long axis along the slot's own Z), yaw. GLB contract forward = -Z (steps).
 *  FX52-SHELL-VIEW: yaw π pointed the steps / open shell mouths straight at the arriving camera, so at t18-22 the sails read as two
 *  head-on dark triangles. Yaw 2π/3 turns the mouths to the south-west (world (-.87, .5)): the approach down x = 0 now looks ~85..120°
 *  off the shell axis, i.e. at the overlapping side profiles, and the later pass sees the tiled backs, never into the mouths. The
 *  podium, Bennelong Point, contact shading and reflections turn with the slot (operaLocal / POD.r). The centre moved 20 m west so the
 *  turned podium's east corner stays where the old east wall was (x -19.2; sails ≥ 20 m from the x = 0 flight line, as before) and its
 *  north corner (z -428.7) stays clear of the bridge deck edge (z -432.5). */
const OPERA = { x: -60, z: -393, base: 4, length: 58, width: 36, yaw: Math.PI * 2 / 3 }
const OP_C = Math.cos(OPERA.yaw), OP_S = Math.sin(OPERA.yaw)
/** Group-local (x, z) -> Opera slot frame (lateral, along the long axis): the inverse of the slot yaw about its centre. */
const operaLocal = (x: number, z: number) => { const dx = x - OPERA.x, dz = z - OPERA.z; return [dx * OP_C - dz * OP_S, dx * OP_S + dz * OP_C] as const }
/** Inside the turned footprint grown by mx (lateral) / mz (along the long axis) metres. */
const inOpera = (x: number, z: number, mx: number, mz: number) => { const [lx, lz] = operaLocal(x, z); return Math.abs(lx) < OPERA.width / 2 + mx && Math.abs(lz) < OPERA.length / 2 + mz }
/** River north of the bridge: open channel |x| < riverHW(z) from the harbour's north shore (z0) to the horizon (end); stone quays up
 *  to `wide`, past which the channel flares slowly so it opens toward the horizon. */
const RIVER = { z0: -470, hw: 42, wide: -900, flare: .07, end: -2400 }
const riverHW = (z: number) => RIVER.hw + RIVER.flare * Math.max(RIVER.wide - z, 0)
/** FX52-WAKE: small distant ferry in the otherwise empty river channel, seen down the river at t27-34. Static, right of the x = 0 flight
 *  line and ~240 m past the quarter turn (the camera never comes within 240 m). Group-local centre at the waterline, yaw in the `at()`
 *  frame convention (bow = local -Z, so it heads up-river and a touch toward the centre line), overall length / beam in metres. The hull
 *  is a handful of boxes in the existing plain draw (buildStructures) and the wake is shaded in the harbour surface (harbourShader),
 *  both from these numbers: no new draw, no new render pass. */
const FERRY = { x: 16, z: -790, yaw: .05, len: 25.4, beam: 6.4 }
/** Quay / seawall face: metres into the water past the land / water line. */
const QF = 1.2
/** BEACH-ACCESS: central Bondi beach stair (t13) on the x = 0 axis: from the promenade (walk top y0) through the retaining wall (beach
 *  face z0) down to the sand. hw = timber flight half width, cw = stone cheek width either side, target rise / tread in metres; the
 *  axial grass path across Bondi Park (terrain shading) has the same half width, so stair, promenade crossing and path line up. */
const BSTAIR = { hw: 3, cw: .5, z0: -261.5, y0: -3.94, rise: .165, tread: .32 }
/** GlebeHome wrapper (old local (x, z) -> world (430 + z, -550 - x)); its own ground (old x ±77, z -508 .. -602) lands on this box. */
const GLEBE = { x: 430, z: -550, cx: -125, cz: -550, hx: 47, hz: 77 }
/** Podium box (buildStructures) as GLSL literals: centre, half extents (in the slot frame), top, and r = the group-local -> slot-frame
 *  rotation (apply as r * (p.xz - c)). Shared by the ashlar and terrain contact shading and the harbour's analytic reflection. */
const POD = {
  c: `vec2(${OPERA.x.toFixed(2)}, ${OPERA.z.toFixed(2)})`, hx: (OPERA.width / 2 + 3).toFixed(2), hz: (OPERA.length / 2 + 6).toFixed(2), top: OPERA.base.toFixed(2),
  r: `mat2(${OP_C.toFixed(5)}, ${OP_S.toFixed(5)}, ${(-OP_S).toFixed(5)}, ${OP_C.toFixed(5)})`,
}

/* ------------------------------------------------------------------ terrain field (JS) */
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v))
const sm = (a: number, b: number, v: number) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t) }
const fract = (v: number) => v - Math.floor(v)
const hash2 = (x: number, y: number) => fract(Math.sin(x * 127.1 + y * 311.7) * 43758.5453)
function vnoise(x: number, y: number) {
  const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy
  const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy)
  const a = hash2(ix, iy), b = hash2(ix + 1, iy), c = hash2(ix, iy + 1), d = hash2(ix + 1, iy + 1)
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy
}
const fbm = (x: number, y: number) => .5 * vnoise(x, y) + .25 * vnoise(x * 2.03 + 5.2, y * 2.03 + 1.3) + .125 * vnoise(x * 4.1 + 9.1, y * 4.1 + 3.7)
const rng = (seed: number) => () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296 }

/** Bondi waterline: a crescent whose ends reach seaward. */
const shoreZ = (x: number) => -232 + 34 * (Math.min(Math.abs(x), 150) / 125) ** 2
/** Takeoff headland: ellipse norm (1 = cliff edge). */
const headE = (_x: number, _z: number) => 9 // owner 12/18: the rocky takeoff headland off Bondi is gone (open sea); was Math.hypot(x / 95, (z - 30) / 150)
function sdBox(x: number, z: number, cx: number, cz: number, hx: number, hz: number, r: number) {
  const qx = Math.abs(x - cx) - hx + r, qz = Math.abs(z - cz) - hz + r
  return Math.hypot(Math.max(qx, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qz), 0) - r
}
/** > 0 inside harbour water (metres from the nearest land, roughly). */
function harbourWater(x: number, z: number) {
  // FX52-SHELL-VIEW: Bennelong Point turns with the Opera slot. Its pad is a rounded box in the slot frame kept wholly under the
  // turned podium (5 m inside each wall), so no bare land or seawall block shows past the podium; the old axis-aligned shore notch is
  // gone (it would leave slivers beside the turned pad) and the podium's south corner simply stands on the foreshore.
  const shore = -367.5 + 1.5 * Math.sin(x * .05)
  let d = shore - z
  d = Math.min(d, 330 + 30 * Math.sin(z * .021) - Math.abs(x))
  const [ox, oz] = operaLocal(x, z)
  // east pier island trimmed to the pylon / skewback / first approach-pier footprints (x 110..180, z -417..-477; pylon plinths reach
  // z -472.3, ≥ 2 m inside the rounded corner)
  d = Math.min(d, sdBox(ox, oz, 0, 0, OPERA.width / 2 - 2, OPERA.length / 2 + 1, 9), sdBox(x, z, -145, -415, 35, 58, 12), sdBox(x, z, 145, -447, 35, 30, 10))
  // north shore just past the bridge (quay wall at RIVER.z0), then the river channel straight on along -Z to the horizon
  d = Math.min(d, z - RIVER.z0)
  return Math.max(d, Math.min(riverHW(z) - Math.abs(x), RIVER.z0 + 20 - z, z - RIVER.end))
}
/** GlebeHome's ground: sunk under its own ground inside the slot, easing back up to the surrounding land over 10 m (never raises water beds). */
function glebeSink(x: number, z: number, h: number) {
  const d = sdBox(x, z, GLEBE.cx, GLEBE.cz, GLEBE.hx, GLEBE.hz, 0)
  return d >= 10 ? h : Math.min(h, -.4 + (h + .4) * sm(0, 10, Math.max(d, 0)))
}
function hill(x: number, z: number) {
  const ax = Math.abs(x), q = Math.max(ax - 45, 0)
  return 40 * (1 - Math.exp(-((q / 320) ** 2))) + 1.8 * (fbm(x * .012, z * .012) - .44) * sm(25, 110, ax) + .25 * (fbm(x * .05, z * .05) - .44)
}
const capeTop = (x: number, z: number) => 18 + .045 * (Math.abs(x) - 150) + 4 * (fbm(x * .02, z * .02) - .44)

const F = { h: 0, sand: 0, urban: 0 }
function field(x: number, z: number) {
  const ax = Math.abs(x), town = hill(x, z)
  let h: number, sand = 0, urban = 0
  if (z > -262) {
    const sz = shoreZ(x)
    if (ax < 160 && z < sz) {
      const t = sz - z
      h = SEA_O + Math.min(t * .075, 2.25) + .1 * Math.sin(x * .3 + z * .11) * sm(4, 14, t) + .35 * sm(28, 60, t) * (fbm(x * .05, z * .05) - .4)
      sand = 1
    } else {
      const dB = ax < 160 ? z - sz : 1e4
      const dC = Math.hypot(Math.max(150 - ax, 0), Math.max(z + 150, 0))
      const dH = Math.max(headE(x, z) - 1, 0) * 105
      const d = Math.max(Math.min(dB, dC, dH), 0)
      h = SEA_O - Math.min(d * .11, 18) - .7 * fbm(x * .04, z * .04) * sm(0, 10, d)
      sand = dB <= Math.min(dC, dH) ? 1 : 0
    }
  } else if (z > -266) h = -4
  else if (z > -282) h = -4 + 4 * sm(-266, -282, z)
  else { h = Math.max(town, .6 * sm(-300, -345, z)); urban = 1 }
  if (z < -345) {
    const w = harbourWater(x, z), land = Math.max(town, .6)
    h = w <= 0 ? land : land + (SEA_H - 5.5 - land) * sm(0, 2.4, w)
    urban = w <= 0 ? .6 : 0
    if (z < -460) h = glebeSink(x, z, h)
  }
  // sandstone capes either side of the bay, softening into hills inland
  const fade = 1 - sm(-300, -345, z)
  if (fade > 0 && ax > 80) {
    const soft = clamp((-262 - z) * .9, 0, 60)
    const lat = sm(145 - soft, 155, ax + 6 * (vnoise(z * .08, 3.3) - .5))
    const sea = sm(-145, -157, z + 6 * (vnoise(x * .06, 7.7) - .5))
    const m = lat * sea * fade
    if (m > 0) {
      const top = capeTop(x, z), plate = top + (town - top) * sm(-262, -340, z)
      h += (plate - h) * m
      sand *= 1 - m
      urban = Math.max(urban, m * sm(-150, -160, z))
    }
  }
  if (z > -262) { // rock platforms at the cliff foot
    const dC = Math.hypot(Math.max(142 - ax, 0), Math.max(z + 142, 0))
    if (dC < 14) { const sh = SEA_O + .5 - dC * .16 + .7 * (fbm(x * .09, z * .09) - .44); if (sh > h) { h = sh; sand *= sm(.5, 3, dC) } }
  }
  const e = headE(x, z)
  if (e < 1.3) {
    const ee = e + .03 * (vnoise(x * .08, z * .08) - .5)
    const top = .3 * (fbm(x * .03, z * .03) - .44) + Math.max(z - 15, 0) * .035 - .8 * sm(.86, 1, ee)
    const hh = SEA_O + (top - SEA_O) * sm(1.03, .99, ee)
    const sh = SEA_O + .55 - Math.max(ee - 1.035, 0) * 70 + .5 * (fbm(x * .11, z * .11) - .44)
    const best = Math.max(hh, sh)
    if (best > h) { h = best; sand = 0; urban = 0 }
  }
  F.h = h; F.sand = sand; F.urban = urban
  return F
}
const H = (x: number, z: number) => field(x, z).h

/* ------------------------------------------------------------------ shared GLSL */
const NOISE = /* glsl */ `
float h21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float n21(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(h21(i), h21(i + vec2(1., 0.)), f.x), mix(h21(i + vec2(0., 1.)), h21(i + 1.), f.x), f.y); }
float sfRect(vec2 p, vec2 lo, vec2 hi, vec2 aa){ vec2 a = smoothstep(lo - aa, lo + aa, p) * (1. - smoothstep(hi - aa, hi + aa, p)); return a.x * a.y; }
`

/* ------------------------------------------------------------------ height texture (ocean / harbour depth) */
const HB = { x0: -460, x1: 460, z0: 260, z1: -540 }
const HB_UNI = new THREE.Vector4(HB.x0, HB.z0, 1 / (HB.x1 - HB.x0), 1 / (HB.z1 - HB.z0))
function heightTexture() {
  const step = LOW ? 4 : 2.5
  const nx = Math.round((HB.x1 - HB.x0) / step), nz = Math.round((HB.z0 - HB.z1) / step)
  const data = new Uint16Array(nx * nz * 2)
  for (let j = 0; j < nz; j++) {
    const z = HB.z0 + (j + .5) / nz * (HB.z1 - HB.z0)
    for (let i = 0; i < nx; i++) {
      const f = field(HB.x0 + (i + .5) / nx * (HB.x1 - HB.x0), z), k = (j * nx + i) * 2
      data[k] = THREE.DataUtils.toHalfFloat(f.h)
      data[k + 1] = THREE.DataUtils.toHalfFloat(f.sand)
    }
  }
  const tex = new THREE.DataTexture(data, nx, nz, THREE.RGFormat, THREE.HalfFloatType)
  tex.minFilter = tex.magFilter = THREE.LinearFilter
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping
  tex.needsUpdate = true
  return tex
}

/* ------------------------------------------------------------------ terrain mesh */
function axis(a: number, b: number, step: (v: number) => number) { const r = [a]; let v = a; while (v < b - 1e-6) { v = Math.min(b, v + step(v)); r.push(v) } return r }
function terrainGeometry() {
  const k = LOW ? 1.7 : 1
  const xs = axis(-700, 700, x => (Math.abs(x) < 170 ? 2.5 : Math.abs(x) < 340 ? 4 : 10) * k)
  const zs = axis(-512, 90, () => 2.5 * k)
  const nx = xs.length, pos = new Float32Array(nx * zs.length * 3), zone = new Float32Array(nx * zs.length * 2)
  zs.forEach((z, j) => xs.forEach((x, i) => {
    const f = field(x, z), v = j * nx + i
    pos[v * 3] = x; pos[v * 3 + 1] = f.h; pos[v * 3 + 2] = z
    zone[v * 2] = f.sand; zone[v * 2 + 1] = f.urban
  }))
  // TERRAIN-INDEX: exact-size typed index buffer (same triangle order and winding as the old growing array, so computeVertexNormals
  // yields identical normals on both tiers). Uint16 only while every index stays below 0xFFFF, the WebGL2 primitive-restart value.
  const nz = zs.length, vCount = nx * nz, iCount = (nx - 1) * (nz - 1) * 6
  const idx = vCount > 65535 ? new Uint32Array(iCount) : new Uint16Array(iCount)
  let p = 0
  for (let j = 0; j < nz - 1; j++) for (let i = 0; i < nx - 1; i++) {
    const a = j * nx + i, b = a + 1, c = a + nx, d = c + 1
    idx[p] = a; idx[p + 1] = c; idx[p + 2] = b; idx[p + 3] = b; idx[p + 4] = c; idx[p + 5] = d
    p += 6
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  g.setAttribute('aZone', new THREE.BufferAttribute(zone, 2))
  g.setIndex(new THREE.BufferAttribute(idx, 1))
  g.computeVertexNormals()
  return g
}
function terrainMaterial() {
  const m = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0 })
  m.customProgramCacheKey = () => 'syd-terrain'
  m.onBeforeCompile = sh => {
    sh.uniforms.uTop = skyUniforms.uTop
    sh.uniforms.uHorizon = skyUniforms.uHorizon
    sh.vertexShader = 'attribute vec2 aZone;\nvarying vec2 vZone; varying vec3 vTP; varying vec3 vTN; varying vec3 vTW;\n' + sh.vertexShader
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvZone = aZone; vTP = position; vTN = normal; vTW = (modelMatrix * vec4(position, 1.)).xyz;')
    sh.fragmentShader = 'varying vec2 vZone; varying vec3 vTP; varying vec3 vTN; varying vec3 vTW; uniform vec3 uTop, uHorizon;\n' + NOISE + sh.fragmentShader
      .replace('#include <tonemapping_fragment>', /* glsl */ `
      // aerial perspective on the north shore only (rest of the film unchanged): distance desaturates and lifts the hills toward the
      // horizon sky, valleys hazier than crests, so the far ridge dissolves into the sky instead of ending on a hard brown line
      {
        float nh_ = (1. - smoothstep(-640., -530., vTP.z));
        float hd_ = length(vTW - cameraPosition);
        float hz_ = nh_ * clamp(smoothstep(160., 1250., hd_) * (.55 + .15 * (1. - smoothstep(2., 45., vTP.y))) + .12 * smoothstep(900., 1500., hd_), 0., .74);
        vec3 hc_ = mix(uHorizon, uTop, .12);
        float hl_ = dot(gl_FragColor.rgb, vec3(.2126, .7152, .0722));
        gl_FragColor.rgb = mix(mix(gl_FragColor.rgb, vec3(hl_), .4 * hz_), hc_, hz_);
      }
      #include <tonemapping_fragment>`)
      .replace('#include <color_fragment>', /* glsl */ `#include <color_fragment>
      vec3 P_ = vTP; vec3 tn_ = normalize(vTN);
      float slope_ = 1. - clamp(tn_.y, 0., 1.);
      float above_ = P_.y - (P_.z > -300. ? ${SEA_O.toFixed(1)} : ${SEA_H.toFixed(1)});
      // north bank (behind the quay wall past the bridge, z ${(RIVER.z0 + QF).toFixed(1)}..${(RIVER.z0 - 1).toFixed(1)}): never tide-stained; macro colour fades in past the terrain overlap
      float nb_ = 1. - smoothstep(${(RIVER.z0 - 1).toFixed(1)}, ${(RIVER.z0 + 1.5).toFixed(1)}, P_.z), nf_ = 1. - smoothstep(-580., -512., P_.z);
      above_ = mix(above_, max(above_, 2.6), nb_);
      vec2 q_ = P_.xz;
      float dn_ = 1. - smoothstep(.15, .6, max(fwidth(q_.x), fwidth(q_.y)));
      // grass: two hues, dry patches, fine clumps
      vec3 grass_ = mix(vec3(.30,.40,.17), vec3(.45,.52,.24), n21(q_ * .06));
      grass_ = mix(grass_, vec3(.62,.57,.36), smoothstep(.62, .86, n21(q_ * .025 + 11.)) * .55);
      grass_ *= .84 + .26 * n21(q_ * .45 + 3.) + .16 * (n21(q_ * 2.7 + 7.) - .5) * dn_;
      vec3 gard_ = mix(grass_ * .85, vec3(.45,.40,.34), smoothstep(.5, .75, n21(q_ * .3 + 5.)) * .7);
      gard_ = mix(gard_, vec3(.66,.64,.6), step(.82, n21(floor(q_ / 3.) + .5)) * .6);
      grass_ = mix(grass_, gard_, vZone.y);
      // north shore + far ridge: broad bushland / dry-paddock patches so the background is not one flat green
      float mb_ = smoothstep(.42, .68, n21(q_ * .0085 + 4.));
      float md_ = smoothstep(.55, .8, n21(q_ * .006 + 21.));
      vec3 gn_ = mix(grass_, grass_ * vec3(.6, .7, .58), mb_ * .85);
      gn_ = mix(gn_, vec3(.6,.56,.38) * (.85 + .2 * n21(q_ * .05)), md_ * (1. - mb_) * .45);
      gn_ *= .9 + .2 * n21(q_ * .02 + 9.);
      grass_ = mix(grass_, gn_, nf_);
      // north-shore bushland on the rolling hills behind the bridge (from z -590): continuous eucalypt canopy instead of open paddock.
      // Olive / grey-green stands, crown clusters with shaded gaps (filtered to an averaged tone at distance), darker gully bands, a few
      // clearings that fall back to the paddock / garden mix. Derivatives outside any branch.
      float fz_ = (1. - smoothstep(-700., -590., P_.z)) * nf_;
      float cd_ = 1. - smoothstep(.8, 3.5, max(fwidth(q_.x), fwidth(q_.y)));
      vec3 can_ = mix(vec3(.24,.30,.18), vec3(.37,.40,.26), n21(q_ * .03 + 8.));
      can_ = mix(can_, vec3(.43,.45,.36), smoothstep(.6, .85, n21(q_ * .011 + 2.)) * .45);
      can_ *= mix(.86, .66 + .46 * smoothstep(.25, .75, n21(q_ * .2 + 17.)), cd_);
      can_ *= 1. - .22 * smoothstep(.55, .8, n21(vec2(q_.x * .004 + q_.y * .006, q_.y * .002) + 51.));
      float clr_ = smoothstep(.64, .82, n21(q_ * .0065 + 33.)) * .55;
      grass_ = mix(grass_, mix(can_, gn_, clr_), fz_);
      // foreshore walk behind the north quay wall (either side of the river mouth), then a damp darker margin before the front gardens;
      // the same walk + margin runs up both river banks behind the bank quays (to z ${RIVER.wide})
      float ax_ = abs(P_.x), rwz_ = ${RIVER.hw.toFixed(1)} + ${RIVER.flare.toFixed(3)} * max(${RIVER.wide.toFixed(1)} - P_.z, 0.), re_ = ax_ - rwz_;
      float wx_ = (1. - smoothstep(326., 334., ax_)) * smoothstep(-1.5, -.5, re_);
      float fw_ = nb_ * smoothstep(${(RIVER.z0 - 4.9).toFixed(1)}, ${(RIVER.z0 - 3.5).toFixed(1)}, P_.z) * wx_;
      float fm_ = nb_ * (1. - smoothstep(${(RIVER.z0 - 4.7).toFixed(1)}, ${(RIVER.z0 - 2.7).toFixed(1)}, P_.z)) * smoothstep(${(RIVER.z0 - 9.7).toFixed(1)}, ${(RIVER.z0 - 4.7).toFixed(1)}, P_.z) * wx_;
      float rq_ = smoothstep(${(RIVER.wide - 8).toFixed(1)}, ${(RIVER.wide + 2).toFixed(1)}, P_.z) * (1. - smoothstep(${(RIVER.z0 - 3.5).toFixed(1)}, ${(RIVER.z0 - 1).toFixed(1)}, P_.z));
      fw_ = max(fw_, rq_ * smoothstep(-1.5, -.5, re_) * (1. - smoothstep(3.6, 4.6, re_)));
      fm_ = max(fm_, rq_ * smoothstep(4.4, 5.4, re_) * (1. - smoothstep(5.4, 10., re_)));
      grass_ *= 1. - .18 * fm_;
      grass_ = mix(grass_, vec3(.58,.54,.47) * (.88 + .14 * n21(q_ * 1.3) + .06 * (n21(q_ * 6.) - .5) * dn_), fw_);
      // Hawkesbury sandstone: warped beds, ledge shadows, honeycomb, iron streaks, dark tide band
      float b_ = P_.y * 1.25 + 1.7 * n21(q_ * .045 + P_.y * .06) + .5 * n21(vec2(q_.x + q_.y, P_.y) * .5);
      float bi_ = floor(b_), bf_ = fract(b_);
      vec3 rk_ = mix(vec3(.86,.70,.50), vec3(.74,.54,.35), h21(vec2(bi_, 3.)));
      rk_ = mix(rk_, vec3(.92,.80,.62), step(.72, h21(vec2(bi_, 7.))));
      rk_ = mix(rk_, vec3(.62,.42,.27), step(.82, h21(vec2(bi_, 9.))) * .8);
      rk_ *= .84 + .2 * smoothstep(0., .25, bf_) * dn_ + .06;
      rk_ *= 1. - .28 * smoothstep(.62, .8, n21(q_ * 1.7 + P_.y * 1.3)) * dn_;
      rk_ *= 1. - .22 * smoothstep(.5, .9, n21(vec2(q_.x * .9 + q_.y * .4, P_.y * .12)));
      rk_ = mix(rk_ * vec3(.5,.52,.48), rk_, smoothstep(.3, 1.6, above_));
      // sand: dry pale, wind ripples, scuffs, dark wet band at the waterline. The wet / dry line is warped by static world-anchored
      // noise (no time term, so it never swims; the fine warp fades with pixel footprint so it cannot crawl), and a damp middle band
      // grades from saturated wet sand to dry instead of one hard contour.
      float wl_ = above_ + .3 * (n21(q_ * vec2(.06, .15) + 61.) - .5) + .12 * (n21(q_ * .55 + 23.) - .5) * dn_;
      float wet_ = 1. - smoothstep(.08, .8, wl_);
      float damp_ = 1. - smoothstep(.45, 1.6, wl_ + .25 * (n21(q_ * .27 + 71.) - .5));
      vec3 sd_ = mix(vec3(.96,.88,.70), vec3(.92,.80,.62), n21(q_ * .2));
      sd_ *= 1. + .07 * sin(q_.x * 1.9 + q_.y * .5 + 6. * n21(q_ * .15)) * dn_;
      // owner 12/24: no dark scuffs on the sand
      // grain + tone variation: broad warm-golden drifts and pale bleached patches, coarse grit up close, faint heavy-mineral streaks
      float sgn_ = 1. - smoothstep(.015, .06, max(fwidth(q_.x), fwidth(q_.y)));
      sd_ *= mix(vec3(1.), vec3(1.04, 1., .9), smoothstep(.35, .75, n21(q_ * .035 + 31.)));
      sd_ = mix(sd_, sd_ * vec3(.97, .98, 1.03) + .02, smoothstep(.55, .85, n21(q_ * .021 + 47.)) * .6);
      sd_ *= 1. + (.12 * (n21(q_ * 7.3 + 2.) - .5) * dn_ + .1 * (n21(q_ * 19.) - .5) * sgn_) * (1. - .5 * wet_);
      sd_ = mix(sd_, sd_ * vec3(.78, .74, .7), smoothstep(.7, .9, n21(vec2(q_.x * .5 + q_.y * .9, q_.y * .12 - q_.x * .2))) * .25 * (1. - wet_));
      sd_ = mix(sd_, sd_ * vec3(.88, .86, .83), damp_ * (1. - wet_) * .8);
      sd_ = mix(sd_, vec3(.70,.60,.45) * (.94 + .1 * n21(q_ * .12 + 5.)), wet_);
      float sand_ = vZone.x * (1. - smoothstep(.55, .75, slope_));
      float rock_ = max(smoothstep(.38, .6, slope_), (1. - vZone.x) * (1. - smoothstep(.8, 2.2, above_)));
      vec3 tc_ = mix(grass_, rk_, rock_);
      tc_ = mix(tc_, sd_, sand_);
      // Bondi Park seam (beach | wall z -262 | promenade | park from z -266): no straight parallel bands. Wind-blown sand eats a warped,
      // patchy edge into the grass with sandy blowouts and a sand-stressed halo; dry sand banks against the wall foot (covering the old
      // green ramp) with a wavy dry line; olive coastal-grass clumps on both sides. Shading only, same draw.
      float bp_ = (1. - smoothstep(138., 150., abs(P_.x))) * step(-300., P_.z) * (1. - smoothstep(-248., -242., P_.z));
      if (bp_ > 0.) {
        float ez_ = -266. - P_.z;
        float flat_ = 1. - smoothstep(.38, .6, slope_);
        // BEACH-ACCESS: axial mown grass path across the park on x = 0 (promenade z -266 .. Campbell Pde footpath z -281), the beach
        // stair's width: closer-cut, even turf with soft cross-mowing bands (fade to their mean at distance), a worn centre line and a
        // slightly darker cut edge. Laid in before the wind-blown sand, so the drift still eats into its promenade end.
        {
          float apx_ = abs(P_.x), aph_ = ${BSTAIR.hw.toFixed(1)};
          float ap_ = (1. - smoothstep(aph_ - .15, aph_ + .15, apx_)) * smoothstep(-.6, -.2, ez_) * (1. - smoothstep(15.2, 15.6, ez_));
          vec3 mow_ = vec3(.39, .49, .21) * (.94 + .1 * n21(q_ * .35 + 19.));
          mow_ *= 1. + .06 * sin(P_.z * 2.0944) * dn_;
          float wear_ = (1. - smoothstep(.35, 1.1, apx_)) * (.45 + .55 * n21(q_ * vec2(1.2, .3) + 27.));
          mow_ = mix(mow_, vec3(.55, .50, .36), wear_ * .3);
          mow_ *= 1. - .14 * (1. - smoothstep(0., .3, abs(apx_ - aph_ + .15)));
          tc_ = mix(tc_, mow_, ap_ * flat_ * bp_);
        }
        float ew_ = ez_ + 4.5 * (n21(q_ * vec2(.09, .05) + 13.) - .5) + 1.4 * (n21(q_ * .5 + 2.) - .5);
        float rch_ = 2. + 4.5 * n21(vec2(P_.x * .035, 4.));
        float drift_ = 1. - smoothstep(rch_ * .3, rch_, ew_);
        float blow_ = smoothstep(.66, .8, n21(q_ * vec2(.07, .11) + 17.)) * (1. - smoothstep(5., 15., ez_));
        float thin_ = mix(.75, .5 + .5 * smoothstep(.3, .7, n21(q_ * 1.6 + 6.)), dn_);
        float bank_ = (1. - smoothstep(-258.5, -251., P_.z + 3. * (n21(vec2(P_.x * .06, 9.)) - .5) + 1.2 * (n21(q_ * .4 + 5.) - .5)));
        float cov_ = ez_ > 0. ? max(drift_, blow_ * .85) * mix(thin_, 1., drift_ * drift_) : max(bank_, (1. - smoothstep(-260.5, -259., P_.z)));
        vec3 dry_ = mix(sd_, vec3(.9, .82, .65), .3) * (.93 + .1 * n21(q_ * 2.3 + 8.));
        float halo_ = ez_ > 0. ? smoothstep(rch_ * .3, rch_, ew_) * (1. - smoothstep(rch_, rch_ + 3.5, ew_)) : 0.;
        // (sand halo tint removed: it read as dirty patches)
        tc_ = mix(tc_, dry_, cov_ * flat_ * bp_);
        float tb_ = smoothstep(-272., -268., P_.z + 2. * (n21(q_ * .2) - .5)) * (1. - smoothstep(-255., -249., P_.z)) * cov_;
        float tuft_ = smoothstep(.7, .8, n21(q_ * .85 + 41.)) * smoothstep(.35, .65, n21(q_ * .13 + 3.)) * tb_;
        vec3 tc2_ = vec3(.43, .46, .25) * (.8 + .3 * n21(q_ * 5.1 + 2.) * dn_ + .15 * (1. - dn_));
        tc_ = mix(tc_, tc2_, tuft_ * 0. * flat_ * bp_); // owner 12/24: no dark olive blotches on the sand
      }
      // Bondi promenade wall foot (beach face z -261.5, |x| < 148): contact occlusion where the banked sand meets the stone
      float wfd_ = max(P_.z + 261.5, 0.) + max(abs(P_.x) - 148., 0.);
      tc_ *= 1. - .08 * (1. - smoothstep(0., 1.3, wfd_)) * step(-262.4, P_.z);
      // contact shadow on the forecourt ground hugging the Opera podium foot
      vec2 oq_ = abs(${POD.r} * (P_.xz - ${POD.c})) - vec2(${POD.hx}, ${POD.hz});
      float od_ = length(max(oq_, 0.)) + min(max(oq_.x, oq_.y), 0.);
      tc_ *= 1. - .34 * (1. - smoothstep(0., 2.4, max(od_, 0.)));
      tc_ *= mix(.55, 1., smoothstep(-3., 0., above_));
      diffuseColor.rgb = pow(tc_, vec3(2.2));
      // damp sand loses a little roughness; wet sand gets organic sheen patches (low-frequency, static) with a fine term that fades
      // with pixel footprint so the specular never sparkles or crawls at distance
      float wetR_ = mix(.5, .28, smoothstep(.45, .8, n21(q_ * .21 + 83.))) + .06 * (n21(q_ * 2.4 + 91.) - .5) * dn_;
      float tRough_ = mix(1., mix(.82, wetR_, wet_), max(damp_, wet_) * sand_);`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = tRough_;')
  }
  return m
}

/* ------------------------------------------------------------------ Bondi ocean */
const WATER_COMMON = /* glsl */ `
uniform float uTime; uniform float uSea; uniform sampler2D uHeight; uniform vec4 uHB;
uniform vec3 uTop, uHorizon, uSun, uSunColor;
${NOISE}
${SKY_SUN_GLSL}
vec2 terr(vec2 p){
  vec2 uv = vec2((p.x - uHB.x) * uHB.z, (p.y - uHB.y) * uHB.w);
  if (uv.x < 0. || uv.x > 1. || uv.y < 0. || uv.y > 1.) return vec2(-40., 0.);
  vec2 t = texture2D(uHeight, uv).rg;
  // FX52-DEPTH-SEAM: the field stops at the HB border (x ±460, z 260) at only ~6..17 m of water while everything outside is the
  // constant -40 floor, which drew a straight colour step (cobalt / teal -> navy) and, on the z 260 side, a swell-envelope step across
  // the open ocean. Over the last 70 m inside the x and seaward-z borders the sampled floor eases down to that same -40 (and the sand
  // flag to 0), so depth, water colour and the shoaling envelope are continuous across the border. Deep open water only: gated by
  // depth (none below 3.5 m, full from 6 m), so shallows, swash, foam and the cape shoreline that reaches the border keep their exact
  // values. The harbour (|x| <= 370, landward z border not feathered) and everything further than 70 m inside are bit-identical.
  float e = min(min(p.x - uHB.x, 1. / uHB.z - (p.x - uHB.x)), uHB.y - p.y);
  float w = (1. - smoothstep(0., 70., e)) * smoothstep(3.5, 6., uSea - t.r);
  return vec2(mix(t.r, -40., w), t.g * (1. - w));
}
// one swell train travelling toward -d... (d points shoreward, -Z); peaky crests, flat troughs
// FX52-SWELL-SAMPLING: the peaky profile A (2 u² - .6), u = .5 + .5 sin ph, is exactly A (sin ph - .25 cos 2ph + .15): a fundamental
// (wavelength L) plus a second harmonic (L / 2). The two bands are weighted separately (wt.x, wt.y) so each can be dropped where its
// sampler cannot carry it. Phase and speed are the old ones, so with wt = 1 the slope and peak-to-trough are identical to before and
// the long-wave timing (and the foam's ph1) is untouched.
// WAVE-MEAN: the old constant .15 A cycle mean is dropped, so each train averages to zero and the displaced surface centres on the
// nominal sea level (uSea). The depth-based swash / shoaling envelope (depth = uSea - terrain) now matches the mean waterline instead
// of the water riding up to ~.12 m above it; the analytic gradient never carried the constant, so normals are unchanged.
void wave(vec2 p, float t, vec2 d, float L, float A, vec2 wt, inout float h, inout vec2 g){
  float k = 6.2832 / L, w = sqrt(9.8 * k), ph = k * dot(p, d) - w * t;
  h += A * (wt.x * sin(ph) - wt.y * .25 * cos(2. * ph));
  g += A * k * (wt.x * cos(ph) + wt.y * .5 * sin(2. * ph)) * d;
}
// band weights (fundamental, harmonic) for a sampler stepping s metres along the train: full below .22 wavelengths per sample
// (> 4.5 samples per wave), gone by .45 (just short of Nyquist), so no band is ever sampled into an alias
vec2 bandW(float s, float L){ return 1. - smoothstep(.22, .45, s * vec2(1., 2.) / L); }
// cell = sample spacing in metres along x / z, projected on each train's direction (sum of both axes: covers the diagonal edge too).
// Vertex stage passes the local mesh spacing (geometry keeps only the bands the grid resolves), fragment stage the pixel footprint
// (the full analytic slope / height per pixel, each band fading before it goes sub-pixel).
float swell(vec2 p, float t, vec2 cell, out vec2 g){
  float h = 0.; g = vec2(0.);
  vec2 d = normalize(vec2(.08, -1.)); wave(p, t, d, 30., .45, bandW(dot(abs(d), cell), 30.), h, g);
  d = normalize(vec2(-.22, -1.)); wave(p, t, d, 18., .24, bandW(dot(abs(d), cell), 18.), h, g);
  d = normalize(vec2(.35, -.94)); wave(p, t, d, 9., .1, bandW(dot(abs(d), cell), 9.), h, g);
  d = normalize(vec2(-.6, -.8)); wave(p, t, d, 5., .05, bandW(dot(abs(d), cell), 5.), h, g);
  return h;
}
// WATER-SKY-MATCH: same clear-day elevation gradient as Sky (.62 zenith blend, horizon -> zenith over 0 .. .5), no extra noise
vec3 skyCol(vec3 R){ return mix(uHorizon, mix(uTop, vec3(.07,.22,.55), .62), smoothstep(0., .5, R.y)); }
`
function oceanMaterial(tex: THREE.Texture) {
  const m = new THREE.ShaderMaterial({
    fog: true,
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uTime: { value: 0 }, uSea: { value: SEA_O } }]) as Record<string, THREE.IUniform>,
    vertexShader: /* glsl */ `
      ${WATER_COMMON}
      #include <fog_pars_vertex>
      attribute vec2 aCell;
      varying vec3 vW; varying vec2 vP;
      void main(){
        vec3 p = position; vP = p.xz;
        float depth = uSea - terr(p.xz).r;
        vec4 w0 = modelMatrix * vec4(p, 1.);
        float dist = length(cameraPosition - w0.xyz);
        // waves shoal (grow) over the bar, die on the sand, and flatten with distance
        float amp = (.35 + .9 * (1. - smoothstep(2.5, 9., depth))) * smoothstep(0., 1.4, depth) * (1. - smoothstep(250., 900., dist));
        // FX52-SWELL-SAMPLING: displacement keeps only the bands the local mesh spacing (aCell) resolves. On the 2.5 m grid that is
        // the 30 m and 18 m trains (18 m harmonic partly), a little of the 9 m fundamental and none of the 5 m train; on the 4 m grid
        // the 30 m and 18 m fundamentals; the coarse outer skirt stays at the mean level. The dropped bands live on in the fragment
        // normal / crest light, so the mesh no longer aliases the short peaky waves into slow false crests.
        vec2 g; float h = swell(p.xz, uTime, aCell, g);
        p.y += h * amp;
        vec4 wp = modelMatrix * vec4(p, 1.); vW = wp.xyz;
        vec4 mvPosition = viewMatrix * wp;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */ `
      ${WATER_COMMON}
      #include <fog_pars_fragment>
      varying vec3 vW; varying vec2 vP;
      void main(){
        vec2 tr = terr(vP); float depth = uSea - tr.r; float sandy = tr.g;
        float dist = length(cameraPosition - vW);
        float near = 1. - smoothstep(40., 220., dist);
        vec2 rp = vP * .45 + vec2(uTime * .15, uTime * 1.0);
        float r0 = n21(rp), r1 = n21(rp * 2.7 + 5.);
        // FX52-OCEAN-GLINT: metres of water under one pixel. Each ripple octave (.45 and 1.215 cycles / m) fades out before a pixel
        // covers one of its cells, so the ripple normal never aliases; the slope variance it loses widens the sun lobe below.
        float fpx = max(fwidth(vP.x), fwidth(vP.y)) + 1e-3;
        float gw0 = 1. - smoothstep(.25, .8, fpx * .45), gw1 = 1. - smoothstep(.25, .8, fpx * 1.215);
        vec2 rg = (vec2(n21(rp + vec2(.2, 0.)) - r0, n21(rp + vec2(0., .2)) - r0) * gw0
                 + .5 * vec2(n21(rp * 2.7 + vec2(5.2, 5.)) - r1, n21(rp * 2.7 + vec2(5., 5.2)) - r1) * gw1) * 2.2;
        // FX52-SWELL-SAMPLING: swell slope and height evaluated analytically per pixel (all four trains with their harmonics, same
        // phases and the same shoaling / distance envelope as the vertex stage) instead of interpolating vertex values across 2.5 / 4 m
        // cells. Near water keeps the fine 9 m / 5 m crests the mesh no longer carries; each band fades by the pixel footprint along
        // its own direction before it can alias (the glint variance below already accounts for sub-pixel trains).
        vec2 vG; float vH = swell(vP, uTime, vec2(fwidth(vP.x), fwidth(vP.y)), vG);
        float samp = (.35 + .9 * (1. - smoothstep(2.5, 9., depth))) * smoothstep(0., 1.4, depth) * (1. - smoothstep(250., 900., dist));
        vG *= samp; vH *= samp;
        vec3 N = normalize(vec3(-vG.x, 1., -vG.y) + vec3(rg.x, 0., rg.y) * .35 * near);
        vec3 V = normalize(cameraPosition - vW);
        float Fr = .02 + .98 * pow(1. - clamp(dot(N, V), 0., 1.), 5.);
        vec3 R = reflect(-V, N);
        // depth layers: sand-tinted shallows -> turquoise -> teal -> cobalt -> navy
        vec3 c = mix(vec3(.34,.74,.64), vec3(.07,.62,.62), smoothstep(.3, 2.5, depth));
        c = mix(c, vec3(.02,.46,.56), smoothstep(2.5, 7., depth));
        c = mix(c, vec3(.01,.27,.46), smoothstep(7., 16., depth));
        c = mix(c, vec3(.008,.13,.30), smoothstep(16., 26., depth));
        float reef = (1. - sandy) * smoothstep(.45, .7, n21(vP * .07 + 3.)) * (1. - smoothstep(4., 14., depth));
        c = mix(c, vec3(.02,.12,.12), reef * .7);
        // film-thin swash over sand shows the wet sand through, so the water edge meets the terrain without a hard colour seam
        c = mix(c, vec3(.40,.33,.22), (1. - smoothstep(.02, .45, depth)) * sandy * .55);
        c *= 1. + .12 * (n21(vP * vec2(.9, 2.6)) - .5) * (1. - smoothstep(.5, 4., depth)) * near;
        c += vec3(.05,.32,.28) * clamp(vH, 0., 1.2) * (1. - smoothstep(2., 8., depth)) * .6;   // light through wave tops
        c = mix(c, skyCol(R), clamp(Fr, 0., 1.) * .9);
        vec3 L = skySunDir(uSun, uHorizon); vec3 sc = skySunTint(uSunColor, uHorizon);
        float nh = max(dot(normalize(vec3(-vG.x, 1., -vG.y) + vec3(rg.x, 0., rg.y) * 1.2), normalize(V + L)), 0.);
        // footprint-aware glint: slope variance that is no longer resolved (filtered ripple octaves, sub-pixel swell trains at distance)
        // is added to both lobe widths (n' = 1 / (1 / n + variance)) and the peak is rescaled by (n' + 2) / (n + 2), so the lobe keeps
        // its integrated energy: resolved water close up is exactly the old pow 600 / pow 80 sparkle, distant water carries the same
        // light as a broad steady glitter path instead of crawling single-pixel flashes. Sparkle noise fades to its mean (.7) likewise.
        float gaf = .35 * (1. - smoothstep(250., 900., dist));
        float gv = .05 * (1. - gw0 * gw0) + .012 * (1. - gw1 * gw1)
                 + gaf * gaf * (.0044 * smoothstep(.25, .8, fpx * .15) + .008 * smoothstep(.25, .8, fpx * .045));
        float ge0 = 1. / (1. / 600. + gv), ge1 = 1. / (1. / 80. + gv);
        float glint = pow(nh, ge0) * 4. * (ge0 + 2.) / 602. + pow(nh, ge1) * .25 * (ge1 + 2.) / 82.;
        c += sc * glint * mix(.7, .4 + .6 * n21(vP * 1.3 + uTime * .3), 1. - smoothstep(.25, .8, fpx * 1.3));
        // foam: breaking crests over the bar, whitewater inside, lacy swash, surge on the rocks
        float k1 = 6.2832 / 30.; vec2 d1 = normalize(vec2(.08, -1.));
        float ph1 = k1 * dot(vP, d1) - sqrt(9.8 * k1) * uTime + 1.2 * n21(vP * .05);
        // foam noise octaves fade to their mean once a pixel covers a cell, so distant foam averages instead of crawling
        // (fpx: pixel footprint in metres, computed with the ripples above)
        float fr0 = 1. - smoothstep(.25, .8, fpx * .6), fr1 = 1. - smoothstep(.25, .8, fpx * 2.1);
        // SURF-DRIFT: both octaves advect shoreward (-Z: +time on the sample's z) with the same modest alongshore shear, so the foam
        // drifts as one sheet instead of the two octaves swimming against each other; the fades above are unchanged
        float speck = mix(.5, n21(vP * .6 + vec2(uTime * .04, uTime * .4)), fr0) * .6 + mix(.5, n21(vP * 2.1 + vec2(uTime * .06, uTime * .5)), fr1) * .4;
        // shallow lace: slow shoreward-drifting holes in the whitewater sheet (one direction only, so it reads as flow, not swimming)
        // each lace octave fades by its own highest frequency (first: anisotropic .5 x .9 lattice -> .9; second: 1.7)
        float fr2 = 1. - smoothstep(.25, .8, fpx * .9), fr3 = 1. - smoothstep(.25, .8, fpx * 1.7);
        float lace = smoothstep(.3, .62, mix(.5, n21(vP * vec2(.5, .9) + vec2(7., uTime * .25)), fr2) * .7 + mix(.5, n21(vP * 1.7 + vec2(2., uTime * .25)), fr3) * .3);
        float crest = smoothstep(.55, .95, sin(ph1)) * (1. - smoothstep(2.2, 5.5, depth)) * smoothstep(0., .5, depth);
        float foam = crest * smoothstep(.3, .55, speck);
        foam = max(foam, (1. - smoothstep(.6, 2.2, depth)) * smoothstep(.42, .62, speck + .25 * sin(ph1 * .5 + 1.)) * .85 * mix(.55, 1., lace));
        float edge = .25 + .35 * n21(vec2(vP.x * .25, uTime * .35)) + .2 * sin(uTime * .8 + vP.x * .05);
        // FOAM-EDGE: swash sheet thins to nothing at its very tip so the foam does not draw a solid white contour along the terrain
        // intersection, and never reaches dry terrain (depth <= 0 -> 0, no halo). The fade spans ~1.5 pixels of depth change (fwidth),
        // floored for close-ups, capped at the old .1 m for distant / flat shallows and kept under half the receding band (edge * .5),
        // so the broken, noisy receding line above the tip survives.
        float dpx = fwidth(depth) + 1e-4;
        float tipW = min(clamp(dpx * 1.5, .01, .1), edge * .5);
        float tip = smoothstep(0., tipW, depth);
        foam = max(foam, (1. - smoothstep(edge * .5, edge, depth)) * mix(.5, 1., smoothstep(.4, .7, speck)) * mix(.6, 1., lace) * tip);
        // the inner whitewater sheet (also full strength at zero depth) takes the same tip on sand; rock surge below is unaffected
        foam *= mix(1., tip, sandy);
        foam = max(foam, (1. - sandy) * (1. - smoothstep(.3, 3., depth)) * smoothstep(.35, .65, speck + .3 * sin(uTime * 1.1 + depth * 2.)));
        foam *= 1. - .6 * smoothstep(350., 800., dist);
        c = mix(c, vec3(.92,.95,.95) * (.85 + .15 * N.y), clamp(foam, 0., 1.));
        gl_FragColor = vec4(c, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  })
  return withWaterUniforms(m, tex)
}
/** Height texture + live sky uniforms shared by both water bodies (sky uniforms by reference, so Rig's colour blend follows). */
function withWaterUniforms(m: THREE.ShaderMaterial, tex: THREE.Texture) {
  Object.assign(m.uniforms, {
    uHeight: { value: tex }, uHB: { value: HB_UNI },
    uTop: skyUniforms.uTop, uHorizon: skyUniforms.uHorizon, uSun: skyUniforms.uSun, uSunColor: skyUniforms.uSunColor,
  })
  return m
}

function oceanGeometry() {
  // OCEAN-ALLOC: exact-size typed buffers straight from the grid dimensions (same vertices, order and winding as before).
  // s is 2.5 or 4, so -260 + i * s and 60 - k * s reproduce the old accumulated loop values exactly.
  const s = LOW ? 4 : 2.5
  const X_OUT = [-2000, -1200, -800, -560, -420, -330], X_FAR = [330, 420, 560, 800, 1200, 2000], Z_OUT = [900, 500, 300, 200, 140, 100, 75]
  const nxIn = Math.floor((520 + 1e-6) / s) + 1 // x = -260 .. 260 step s
  const nzIn = Math.ceil(322 / s) // z = 60, 60 - s, .. > -262
  const W = X_OUT.length + nxIn + X_FAR.length, D = Z_OUT.length + nzIn + 1
  const xs = new Float64Array(W), zs = new Float64Array(D)
  let n = 0
  for (const x of X_OUT) xs[n++] = x
  for (let i = 0; i < nxIn; i++) xs[n++] = -260 + i * s
  for (const x of X_FAR) xs[n++] = x
  n = 0
  for (const z of Z_OUT) zs[n++] = z
  for (let k = 0; k < nzIn; k++) zs[n++] = 60 - k * s
  zs[n] = -262
  const vCount = W * D, pos = new Float32Array(vCount * 3)
  // FX52-SWELL-SAMPLING: aCell = mesh spacing at each vertex (the larger neighbouring step along x and along z). The vertex shader
  // drops every swell band this spacing cannot carry, so the fine inner grid keeps its long swell and the coarse skirt stays flat.
  // Same vertices, order and indices: one extra attribute, no added density.
  const cx = new Float32Array(W), cz = new Float32Array(D), cell = new Float32Array(vCount * 2)
  for (let i = 0; i < W; i++) cx[i] = Math.max(i ? xs[i] - xs[i - 1] : 0, i < W - 1 ? xs[i + 1] - xs[i] : 0)
  for (let j = 0; j < D; j++) cz[j] = Math.max(j ? zs[j - 1] - zs[j] : 0, j < D - 1 ? zs[j] - zs[j + 1] : 0)
  let p = 0, q = 0
  for (let j = 0; j < D; j++) for (let i = 0; i < W; i++) { pos[p] = xs[i]; pos[p + 2] = zs[j]; p += 3; cell[q] = cx[i]; cell[q + 1] = cz[j]; q += 2 }
  const iCount = (W - 1) * (D - 1) * 6
  const idx = vCount > 65535 ? new Uint32Array(iCount) : new Uint16Array(iCount)
  p = 0
  for (let j = 0; j < D - 1; j++) for (let i = 0; i < W - 1; i++) {
    const a = j * W + i, b = a + W
    idx[p] = a; idx[p + 1] = a + 1; idx[p + 2] = b; idx[p + 3] = a + 1; idx[p + 4] = b + 1; idx[p + 5] = b
    p += 6
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  g.setAttribute('aCell', new THREE.BufferAttribute(cell, 2))
  g.setIndex(new THREE.BufferAttribute(idx, 1))
  return g
}

/**
 * FILM-FRAMETIME2: objects skipped by the harbour reflection pass only. Either wholly below the mirror plane (the Bondi ocean surface,
 * y ≤ SEA_O + swell < SEA_H, so the Reflector's oblique clip plane removes every fragment anyway; skipping saves its vertex work) or
 * sub-pixel in the rippled half-res mirror (cast-iron lace). The main pass is untouched: its render list is built before the mirror runs.
 */
const NO_MIRROR = new Set<THREE.Object3D>()
function useNoMirror(ref: RefObject<THREE.Object3D | null>) {
  useEffect(() => {
    const o = ref.current
    if (!o) return
    NO_MIRROR.add(o)
    return () => { NO_MIRROR.delete(o) }
  }, [ref])
}

/**
 * WATER-FLOW: visual wind clock for the Bondi ocean and the harbour (plain + mirror) only. film.time holds at scroll holds and runs
 * backward on reverse scroll, which froze the water and made it flow upstream; this clock only ever advances with real frame time
 * (shared, advanced once per frame whichever water component reads it first), and stands still under prefers-reduced-motion.
 * The travel clock (film.time) and every camera / animation timing are untouched.
 */
// WIND-LIFETIME: reduced motion comes from the journey store (already driven by matchMedia there), read per frame, so this module
// installs no listener of its own that would outlive HMR
const WIND = { t: 0, last: -1 }
function windTime(elapsed: number) {
  if (elapsed !== WIND.last) {
    // clamp the step so a tab switch / entry stall does not jump the swell
    if (WIND.last >= 0 && !useUi.getState().reduced) WIND.t += clamp(elapsed - WIND.last, 0, .1)
    WIND.last = elapsed
  }
  return WIND.t
}

function Ocean({ tex }: { tex: THREE.Texture }) {
  const mat = useMemo(() => oceanMaterial(tex), [tex])
  const geo = useMemo(oceanGeometry, [])
  const ref = useRef<THREE.Mesh>(null)
  useNoMirror(ref)
  useEffect(() => () => { mat.dispose(); geo.dispose() }, [mat, geo])
  useFrame(({ clock }) => { mat.uniforms.uTime.value = windTime(clock.elapsedTime) })
  // vertices are displaced in the shader: skip frustum culling
  // renderOrder -.5: right after the terrain depth prepass (-1), so the costly ocean shader is rejected under the headland / capes /
  // beach and the sea floor under the water is rejected in turn (opaque + depth-tested: identical image, less overdraw)
  return <mesh ref={ref} name="SydOcean" geometry={geo} material={mat} position={[0, SEA_O, 0]} frustumCulled={false} renderOrder={-.5} />
}

/* ------------------------------------------------------------------ harbour (planar reflection on high tier) */
const HARB = { cx: 0, cz: -437, w: 740, d: 190 }
/** Harbour basin (x ±370, z -342 .. -480, ending under the north quay land) plus the river channel (12 m under each bank) out to the
 *  horizon, as one flat surface in the plane's local XY (x, HARB.cz - z): one draw for the plain and one for the mirror, as before. */
function harbourGeometry() {
  const L = (x: number, z: number) => new THREE.Vector2(x - HARB.cx, HARB.cz - z)
  const m = 12, a = RIVER.hw + m, e = riverHW(RIVER.end) + m, x0 = HARB.w / 2, zs = HARB.cz + HARB.d / 2
  return new THREE.ShapeGeometry(new THREE.Shape([
    L(-x0, zs), L(x0, zs), L(x0, -480), L(a, -480), L(a, RIVER.wide), L(e, RIVER.end), L(-e, RIVER.end), L(-a, RIVER.wide), L(-a, -480), L(-x0, -480),
  ]))
}
function harbourShader(refl: boolean) {
  // local structure reflections (analytic, same pass): approach piers standing in the water (west / east of the pier islands)
  const appr: number[] = []
  for (let x = PYLON_X + 18; x < DECK_X - 6; x += 24) if (x > 180) appr.push(x)
  const f = (v: number) => v.toFixed(2)
  const top = (y: number) => f(y - SEA_H)
  // FX52-WAKE: ferry heading (unit, group-local x / z) and the wake origin just under its stern (11 m aft of the hull centre)
  const wkF = [-Math.sin(FERRY.yaw), -Math.cos(FERRY.yaw)], wkS = [FERRY.x - wkF[0] * 11, FERRY.z - wkF[1] * 11]
  return {
    name: 'SydHarbour',
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
      tDiffuse: { value: null }, textureMatrix: { value: new THREE.Matrix4() }, color: { value: new THREE.Color('#0b2a33') },
      uTime: { value: 0 }, uSea: { value: SEA_H }, uOff: { value: new THREE.Vector2(HARB.cx, HARB.cz) },
      // MIRROR-BLEND: mirror-pass weight (0 = exactly the plain sky fallback, 1 = full planar reflection); used by the REFL variant only
      uMix: { value: 1 },
    }]) as Record<string, THREE.IUniform>,
    vertexShader: /* glsl */ `
      uniform mat4 textureMatrix; uniform vec2 uOff;
      #include <fog_pars_vertex>
      varying vec4 vUv; varying vec3 vW; varying vec2 vP;
      void main(){
        vUv = textureMatrix * vec4(position, 1.);
        vP = uOff + vec2(position.x, -position.y);
        vec4 wp = modelMatrix * vec4(position, 1.); vW = wp.xyz;
        vec4 mvPosition = viewMatrix * wp;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */ `
      ${refl ? '#define REFL' : ''}
      uniform sampler2D tDiffuse; uniform vec3 color; uniform float uMix;
      ${WATER_COMMON}
      #include <fog_pars_fragment>
      varying vec4 vUv; varying vec3 vW; varying vec2 vP;
      // value-noise slope in lattice units (caller scales to metres and undoes any lattice rotation)
      vec2 harbChopG(vec2 p){ float n = n21(p); return vec2(n21(p + vec2(.15, 0.)) - n, n21(p + vec2(0., .15)) - n) / .15; }
      // reflected ray (water point P, horizontal dir via inv = 1 / dir, rise te per metre) against an upright box (centre, half size,
      // top above the water): keeps the nearest hit as (distance, height fraction, height)
      void ocBox(vec2 P, vec2 inv, float te, vec2 c, vec2 hs, float top, inout vec3 hit){
        vec2 t0 = (c - hs - P) * inv, t1 = (c + hs - P) * inv, tn = min(t0, t1), tf = max(t0, t1);
        float a = max(tn.x, tn.y), b = min(tf.x, tf.y), y = a * te;
        if (a > 0. && a < b && a < hit.x && y < top) hit = vec3(a, y / top, y);
      }
      bool ocSpan(vec2 P, vec2 inv, vec2 c, vec2 hs){
        vec2 t0 = (c - hs - P) * inv, t1 = (c + hs - P) * inv, tn = min(t0, t1), tf = max(t0, t1);
        return min(tf.x, tf.y) > max(max(tn.x, tn.y), 0.);
      }
      void main(){
        float depth = uSea - terr(vP).r;
        // metres of water under one pixel: each ripple octave fades out before it can alias into sparkle; its slope goes into roughness
        vec2 dPx = dFdx(vP), dPy = dFdy(vP);
        vec2 fw = abs(dPx) + abs(dPy); float fp = max(fw.x, fw.y) + 1e-3;
        // anisotropic wind ripples: lattices compressed along the flow (+X) so crests run long across it
        const vec2 A0 = vec2(.36, .15), A1 = vec2(.92, .38), A2 = vec2(2.2, .95);
        // subtle directional flow along +X: shorter octaves advect faster; small lattice skews so no shared grid / visible repeat
        const mat2 M1 = mat2(.97, -.24, .24, .97), M2 = mat2(.96, .28, -.28, .96);
        // FX52-WATER-FLOW: each octave fades by its own pixel footprint in lattice cells, from the screen derivatives of vP carried
        // through that lattice's skew (M) and anisotropic scale (A); the advection offsets are uniform, so they drop out. The larger
        // lattice axis decides, so a pixel stretched across the flow (low Z frequency) keeps its chop where the old isotropic
        // fp * A.x bound filtered it away, while a pixel stretched along the flow still fades before a cell goes sub-pixel. Pure
        // function of vP derivatives, so the plain and mirror variants weight identically.
        vec2 f0 = fw * A0;
        vec2 f1 = (abs(M1 * dPx) + abs(M1 * dPy)) * A1;
        vec2 f2 = (abs(M2 * dPx) + abs(M2 * dPy)) * A2;
        float w0 = 1. - smoothstep(.3, .9, max(f0.x, f0.y) + 1e-3 * A0.x);
        float w1 = 1. - smoothstep(.3, .9, max(f1.x, f1.y) + 1e-3 * A1.x);
        float w2 = 1. - smoothstep(.3, .9, max(f2.x, f2.y) + 1e-3 * A2.x);
        float ws = 1. - smoothstep(6., 18., fp);
        // cat's paws: slow wind patches, stretched and carried downstream with the flow
        float gust = .65 + .7 * n21((vP - vec2(uTime * .5, uTime * 1.2)) * vec2(.011, .02));
        vec2 q0 = vP - vec2(uTime * .3, uTime * .7), q1 = M1 * (vP - vec2(uTime * .45, uTime * 1.1)), q2 = M2 * (vP - vec2(uTime * .6, uTime * 1.6)); // REAL-WATER: the chop runs down the channel (+Z, out to the harbour), each size at its own pace
        vec2 rg = harbChopG(q0 * A0) * (A0 / A0.x) * .09 * w0
                + (harbChopG(q1 * A1 + 3.7) * (A1 / A1.x)) * M1 * .085 * w1
                + (harbChopG(q2 * A2 + 9.1) * (A2 / A2.x)) * M2 * .065 * w2;
        // REAL-WATER: a fourth, hand-sized chop octave close to the eye (fades out before a cell goes sub-pixel), so near water shows
        // fine wind texture instead of only smooth metre-long swells
        const vec2 A3 = vec2(5.4, 2.5);
        vec2 f3 = fw * A3; float w3 = 1. - smoothstep(.3, .9, max(f3.x, f3.y));
        rg += harbChopG((vP - vec2(uTime * .8, uTime * 2.2)) * A3 + 4.3) * (A3 / A3.x) * .055 * w3;
        // two long low harbour swells running downstream, phase-warped so crests bend instead of marching in straight bands
        vec2 k1 = vec2(.21, .05), k2 = vec2(.14, -.1);
        rg += k1 * cos(dot(vP, k1) + 2.2 * n21(vP * .011) - uTime * 1.05) * .12 * ws;
        rg += k2 * cos(dot(vP, k2) + 2.2 * n21(vP * .013 + 5.) - uTime * .8) * .08 * ws;
        rg *= gust;
        float rough = clamp((.04 + .1 * (1. - w2) + .12 * (1. - w1) + .1 * (1. - w0) + .06 * (1. - ws)) * (.7 + .3 * gust), 0., .5);
        vec3 N = normalize(vec3(rg.x, 1., rg.y));
        vec3 V = normalize(cameraPosition - vW);
        vec3 L = skySunDir(uSun, uHorizon); vec3 sc = skySunTint(uSunColor, uHorizon);
        // under-bridge shade: deck shadow projected along the sun onto the water, plus soft occlusion straight beneath the span
        vec2 so = vP + L.xz * ((${DECK.toFixed(1)} - ${SEA_H.toFixed(1)}) / max(L.y, .2));
        float bsh = (1. - smoothstep(${(TRUSS_Z - 2).toFixed(1)}, ${(TRUSS_Z + 3).toFixed(1)}, abs(so.y - ${BZ.toFixed(1)}))) * (1. - smoothstep(150., 190., abs(so.x)));
        float bao = (1. - smoothstep(8., 24., abs(vP.y - ${BZ.toFixed(1)}))) * (1. - smoothstep(130., 175., abs(vP.x)));
        float shade = max(bsh * .75, bao * .55);
        // Schlick, water F0 .02; filtered (sub-pixel) chop lowers the grazing limit so distant water no longer turns into a white mirror
        float Fr = .02 + (max(1. - rough, .02) - .02) * pow(1. - clamp(dot(N, V), 0., 1.), 5.);
        vec3 R = reflect(-V, N);
      #ifdef REFL
        vec4 uv = vUv; uv.xy += N.xz * uv.w * .04;
        // MIRROR-UV: explicit projective divide with a guard for nonpositive w (behind the mirror camera), and a smooth taper to the
        // sky fallback as the displaced sample nears / leaves the target edges, so clamped edge texels never streak across the water.
        // Sampling stays unconditional (uniform control flow) on a clamped coordinate; interior pixels are unchanged.
        float pw = uv.w;
        vec2 puv = uv.xy / max(pw, 1e-4);
        vec2 ed = min(puv, 1. - puv);
        float inb = smoothstep(0., .035, min(ed.x, ed.y)) * step(1e-4, pw);
        vec3 mtx = texture2D(tDiffuse, clamp(puv, 0., 1.)).rgb;
        // MIRROR-BLEND: fade the reflected sample in from the plain variant's sky fallback, so the plain -> mirror switch is seamless
        vec3 mir = mix(skyCol(R) * .85, mtx, uMix * inb);
      #else
        vec3 mir = skyCol(R) * .85;
      #endif
        // local pier / pylon / quay reflections: the rippled reflected ray is traced analytically against the existing granite and
        // quay blocks (no extra pass). Ripples tilt the ray, so the mirror image stretches into broken vertical streaks; bands advected
        // with the +X flow break it further. Long paths scatter on the chop (local only, the open channel stays clear), and steep
        // views fade it (the water body shows instead).
        {
          float rl = length(R.xz);
          if (R.y > 0. && rl > 1e-3) {
            vec2 ov = normalize(V.xz + vec2(1e-4, 0.)), op = vec2(-ov.y, ov.x);
            vec2 fq = vP - vec2(uTime * .55, 0.);
            float bs = dot(fq, ov), bu = dot(fq, op);
            float jit = (n21(vec2(bs * 1.7, bu * .25)) - .5) * w1 + (n21(vec2(bs * .45, bu * .08) + 7.) - .5) * w0;
            float te = max(R.y / rl + .05 * jit, 0.);
            vec2 rd = R.xz / rl + (n21(vec2(bs * .9, bu * .3) + 13.) - .5) * .02 * w1 * op;
            vec2 inv = 1. / (rd + vec2(1e-6));
            vec3 hit = vec3(1e4, 0., 0.);
            for (int s = 0; s < 2; s++) {
              float sx = s == 0 ? -1. : 1.;
              // pylon pairs, abutment wall between them, arch skewbacks
              ocBox(vP, inv, te, vec2(sx * ${f(PYLON_X)}, ${f(BZ - TRUSS_Z - 6)}), vec2(6., 5.5), ${top(48)}, hit);
              ocBox(vP, inv, te, vec2(sx * ${f(PYLON_X)}, ${f(BZ + TRUSS_Z + 6)}), vec2(6., 5.5), ${top(48)}, hit);
              ocBox(vP, inv, te, vec2(sx * ${f(PYLON_X)}, ${f(BZ)}), vec2(5., ${f(TRUSS_Z + 1)}), ${top(DECK - 1)}, hit);
              ocBox(vP, inv, te, vec2(sx * ${f(ARCH_L + 1)}, ${f(BZ)}), vec2(3., ${f(TRUSS_Z + 2)}), ${top(ARCH_Y0 + 1)}, hit);
      ${appr.length ? `
              // approach piers in the water: one bounding test per row, then the pier pairs
              if (ocSpan(vP, inv, vec2(sx * ${f((appr[0] + appr[appr.length - 1]) / 2)}, ${f(BZ)}), vec2(${f((appr[appr.length - 1] - appr[0]) / 2 + 2)}, 12.))) {
                for (int k = 0; k < ${appr.length}; k++) {
                  float px = sx * (${f(appr[0])} + 24. * float(k));
                  ocBox(vP, inv, te, vec2(px, ${f(BZ - 10)}), vec2(1.9), ${top(DECK - 1)}, hit);
                  ocBox(vP, inv, te, vec2(px, ${f(BZ + 10)}), vec2(1.9), ${top(DECK - 1)}, hit);
                }
              }` : ''}
            }
            // Opera podium, north quay wall either side of the river mouth, river bank quays
            // (the podium is turned with the Opera slot: point and ray go into its frame; distances are unchanged by the rotation)
            {
              mat2 pr = ${POD.r};
              ocBox(pr * (vP - ${POD.c}), 1. / (pr * rd + vec2(1e-6)), te, vec2(0.), vec2(${POD.hx}, ${POD.hz}), ${top(OPERA.base)}, hit);
            }
            ocBox(vP, inv, te, vec2(${f((RIVER.hw + 330) / 2)}, ${f(RIVER.z0 + QF - 1.1)}), vec2(${f((330 - RIVER.hw) / 2)}, 1.1), ${top(.8)}, hit);
            ocBox(vP, inv, te, vec2(${f(-(RIVER.hw + 330) / 2)}, ${f(RIVER.z0 + QF - 1.1)}), vec2(${f((330 - RIVER.hw) / 2)}, 1.1), ${top(.8)}, hit);
            ocBox(vP, inv, te, vec2(${f(RIVER.hw - QF + 1.1)}, ${f((RIVER.z0 + RIVER.wide) / 2)}), vec2(1.1, ${f((RIVER.z0 - RIVER.wide) / 2)}), ${top(.8)}, hit);
            ocBox(vP, inv, te, vec2(${f(-(RIVER.hw - QF + 1.1))}, ${f((RIVER.z0 + RIVER.wide) / 2)}), vec2(1.1, ${f((RIVER.z0 - RIVER.wide) / 2)}), ${top(.8)}, hit);
            if (hit.x < 1e3) {
              float fall = 1. - smoothstep(35., 120., hit.x);
              float ang = 1. - smoothstep(.25, .7, V.y);
              float brk = mix(1., .4 + .6 * smoothstep(.3, .62, n21(vec2(bs * 2.3, bu * .4) + 3.)), w1 * (.35 + .65 * hit.y));
              float oc = fall * ang * brk * (1. - .3 * hit.y);
              // shaded dressed stone, darker wet tide band at the foot, lit by the sky
              vec3 ocC = vec3(.3, .27, .21) * mix(vec3(.44, .47, .41), vec3(1.), smoothstep(.8, 1.8, hit.z));
              ocC *= clamp(dot(uHorizon, vec3(.2126, .7152, .0722)) * 1.6, .15, 1.);
            #ifdef REFL
              oc *= mix(1., .55, uMix); // the mirror pass already carries a soft image; this adds the broken streaks (full strength at uMix 0, matching plain)
            #endif
              mir = mix(mir, ocC, clamp(oc, 0., 1.));
            }
          }
        }
        mir *= 1. - .4 * bao;
        // FX52-RIVER-HAZE: seen down the channel at t32-36 the far river read brown-grey: at grazing angles the reflection is all
        // bank / hill colour and the water had none of the aerial perspective the banks beside it get (terrainMaterial). River only
        // (group-local gate north of the north quay, so the harbour basin is bit-identical) and by eye distance: rhs_ hands the far
        // reflection from the bank image over to the sky the open channel really mirrors, rha_ (applied on the final colour below) is
        // the same distance curve as the terrain haze, a little deeper at the far end so the water dissolves into the horizon.
        // Nothing changes inside 120 m, so the near reflections, quay streaks, glint and lap lines keep their exact values.
        float rhz_ = 1. - smoothstep(-560., -470., vP.y);
        float rhd_ = length(vW - cameraPosition);
        float rhs_ = rhz_ * smoothstep(120., 520., rhd_) * .7;
        float rha_ = rhz_ * clamp(smoothstep(160., 1250., rhd_) * .7 + .16 * smoothstep(900., 1900., rhd_), 0., .86);
        mir = mix(mir, skyCol(R) * .85, rhs_);
        // optically plausible blue-green body (linear): greener, lighter shallows over sandstone -> teal -> deep harbour blue-green
        vec3 body = mix(vec3(.018, .072, .06), vec3(.006, .043, .046), smoothstep(.2, 1.6, depth));
        body = mix(body, color * vec3(1., 1.08, 1.04), smoothstep(1.6, 5., depth));
        // QUAY-RIPPLE: body mottling (.025 x .06 cycles / m lattice) fades to its .5 mean by its own pixel footprint in lattice cells
        // (same derivatives as the chop octaves; the advection offset is uniform and drops out), so glancing distant water stays steady
        vec2 fb = fw * vec2(.025, .06);
        float wb = 1. - smoothstep(.3, .9, max(fb.x, fb.y));
        body *= .94 + .12 * mix(.5, n21((vP - vec2(uTime * .35, 0.)) * vec2(.025, .06)), wb);
        body *= 1. - .45 * shade;
        // selective grazing highlights: the low bright sky shows only on ripple facets tilted away from the eye (resolved octaves only),
        // the rest of the surface keeps its body colour instead of washing into broad white sheets
        // HARBOUR-HALF: V.xz vanishes looking straight down, so its direction is undefined there; divide by a floored length and fade
        // the facet term out over the last few milli-radians instead of letting a near-zero vector flip direction per pixel
        float vxl = length(V.xz);
        vec2 vd = V.xz / max(vxl, 1e-4);
        float away = smoothstep(.02, .12, -dot(rg, vd)) * max(w1, .5 * w0) * smoothstep(1e-3, 1e-2, vxl);
        float refl = clamp(Fr * (.6 + .5 * away), 0., .72);
        vec3 c = mix(body, mir, refl);
        // HARBOUR-HALF: V + L collapses when eye and sun sit in opposing horizon directions (normalize of ~0 -> NaN / bright speckle).
        // Floor the length and fade the half-vector out as it degenerates; ordinary glint geometry (|V + L| near 1..2) is unchanged.
        vec3 hv = V + L; float hl = length(hv);
        float nh = max(dot(N, hv / max(hl, 1e-4)), 0.) * smoothstep(1e-3, 2e-2, hl);
        // sun glint: lobe widens with roughness and dims to match, sparkle noise only where its octave is resolved; none in deck shadow
        float ge = mix(1200., 40., clamp(rough * 2.2, 0., 1.));
        float glint = pow(nh, ge) * 3. * sqrt(ge / 1200.) + pow(nh, 80.) * .04;
        glint *= mix(1., .35 + .65 * n21((vP - vec2(uTime * .8, 0.)) * vec2(1.8, .9)), w2);
        glint *= 1. - smoothstep(.2, .7, bsh);
        c += sc * min(glint, 2.5);
        float lap = (1. - smoothstep(.0, 1.2, depth)) * smoothstep(.35, .7, n21(vP * 1.3 + uTime * .5));
        // north quay wall (face at z ${f(RIVER.z0 + QF)}, |x| > river) and the river bank quays (face |x| = riverHW - ${QF}, to z ${RIVER.wide}):
        // wet shadow and a thin broken lap line where the water meets the stone
        float wax = abs(vP.x), wrw = ${f(RIVER.hw - QF)} + ${RIVER.flare.toFixed(3)} * max(${f(RIVER.wide)} - vP.y, 0.), wnz = vP.y - ${f(RIVER.z0 + QF)};
        float wall;
        if (vP.y < ${f(RIVER.z0 + QF)}) wall = (1. - smoothstep(0., 2.4, wrw - wax)) * smoothstep(${f(RIVER.wide - 20)}, ${f(RIVER.wide + 5)}, vP.y);
        else if (wax > wrw) wall = (1. - smoothstep(0., 2.4, wnz)) * (1. - smoothstep(326., 334., wax));
        else wall = 1. - smoothstep(0., 2.4, length(vec2(wrw - wax, wnz)));
        c *= 1. - .22 * wall;
        lap = max(lap, wall * smoothstep(.5, .78, n21(vP * vec2(.8, 2.2) + uTime * .45)) * .75);
        c = mix(c, vec3(.82,.86,.85), lap * .6);
        // FX52-WAKE: restrained wake behind the distant ferry (FERRY), in its own frame: wks_ = metres astern of the stern, wkl_ =
        // metres off its track. A narrow turbulent wash straight astern (fades out by ~60 m) and two thin diverging arms that leave
        // the bow shoulders at a shallow angle (well inside the Kelvin wedge), widening and thinning until they taper to nothing by
        // ~105 m, so there is no hard end and neither arm reaches the quays or the x = 0 flight line. Bands are at least a pixel wide
        // with their weight scaled down as they go sub-pixel (steady energy, no crawl); the foam break-up drifts slowly astern on the
        // wind clock and fades to its mean by its own pixel footprint. Low weights, dimmed with the sky, laid in before the river
        // haze so it sits in the same air as the water around it. Same surface draw (plain and mirror variants alike), no extra pass.
        // Derivatives are taken outside the branch (uniform control flow).
        {
          vec2 wkq_ = vP - vec2(${f(wkS[0])}, ${f(wkS[1])});
          const vec2 wkd_ = vec2(${wkF[0].toFixed(5)}, ${wkF[1].toFixed(5)});
          float wks_ = -dot(wkq_, wkd_), wkl_ = dot(wkq_, vec2(-wkd_.y, wkd_.x));
          float wkfs_ = fwidth(wks_) + 1e-3, wkfl_ = fwidth(wkl_) + 1e-3;
          if (wks_ > -20. && wks_ < 108. && abs(wkl_) < 22.) {
            float wka_ = abs(wkl_);
            vec2 wkp_ = vec2((wks_ - uTime * 1.4) * .16, wkl_ * .7);
            float wkn0_ = mix(.5, n21(wkp_ + 17.), 1. - smoothstep(.3, .9, max(wkfs_ * .16, wkfl_ * .7)));
            float wkn1_ = mix(.5, n21(wkp_ * vec2(1.7, 1.) + 5.), 1. - smoothstep(.3, .9, max(wkfs_ * .27, wkfl_ * .7)));
            // turbulent wash straight astern
            float wkcw_ = 1.3 + .022 * max(wks_, 0.);
            float wkc_ = (1. - smoothstep(wkcw_ * .35, wkcw_ + wkfl_, wka_)) * min(wkcw_ / (wkcw_ + .5 * wkfl_), 1.)
              * smoothstep(-1., 2., wks_) * (1. - smoothstep(6., 62., wks_)) * mix(.55, 1., smoothstep(.3, .7, wkn0_));
            // diverging arms from the bow shoulders (18 m ahead of the stern origin, hull half beam ${f(FERRY.beam / 2)})
            float wkb_ = max(wks_ + 18., 0.);
            float wkac_ = ${f(FERRY.beam / 2 + .1)} + .11 * wkb_, wkaw_ = .35 + .012 * wkb_, wkae_ = wkfl_ + .25;
            float wkarm_ = (1. - smoothstep(wkaw_, wkaw_ + wkae_, abs(wka_ - wkac_))) * (2. * wkaw_ + .25) / (2. * wkaw_ + wkae_)
              * smoothstep(-18., -8., wks_) * (1. - smoothstep(25., 105., wks_)) * mix(.45, 1., smoothstep(.35, .65, wkn1_));
            float wk_ = clamp(max(wkc_ * .5, wkarm_ * .32), 0., 1.);
            c = mix(c, vec3(.82,.86,.85) * clamp(dot(uHorizon, vec3(.2126, .7152, .0722)) * 1.6, .15, 1.), wk_);
          }
        }
        // FX52-RIVER-HAZE: sky-tinted atmospheric depth to the horizon (same haze colour as the banks' aerial perspective, slightly
        // desaturating first so no brown survives the blend)
        {
          vec3 rhc_ = mix(uHorizon, uTop, .12);
          float rhl_ = dot(c, vec3(.2126, .7152, .0722));
          c = mix(mix(c, vec3(rhl_), .45 * rha_), rhc_, rha_);
        }
        gl_FragColor = vec4(c, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  }
}

/**
 * MIRROR-CAPS: the Reflector target is RGBA16F (HalfFloatType) with 4x MSAA by default. Probe once, at mirror creation only (never per
 * frame): RGBA16F must actually be colour-renderable (extension enabled and a test framebuffer complete), and the MSAA count is the
 * largest one the driver lists for RGBA16F renderbuffers, capped at 4 and at the renderer's maxSamples (0 = no MSAA). Returns null when
 * half float cannot be rendered, so the harbour keeps the plain (sky fallback) water. GL bindings touched by the probe are restored.
 */
function mirrorCaps(renderer: THREE.WebGLRenderer): { samples: number } | null {
  const gl = renderer.getContext()
  if (typeof WebGL2RenderingContext === 'undefined' || !(gl instanceof WebGL2RenderingContext) || gl.isContextLost()) return null
  if (!gl.getExtension('EXT_color_buffer_float') && !gl.getExtension('EXT_color_buffer_half_float')) return null
  const prevFb = gl.getParameter(gl.FRAMEBUFFER_BINDING) as WebGLFramebuffer | null
  const prevTex = gl.getParameter(gl.TEXTURE_BINDING_2D) as WebGLTexture | null
  const tex = gl.createTexture(), fb = gl.createFramebuffer()
  let ok = false
  try {
    gl.bindTexture(gl.TEXTURE_2D, tex)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, 4, 4, 0, gl.RGBA, gl.HALF_FLOAT, null)
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0)
    ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE
  } catch { ok = false } finally {
    gl.bindFramebuffer(gl.FRAMEBUFFER, prevFb)
    gl.bindTexture(gl.TEXTURE_2D, prevTex)
    gl.deleteFramebuffer(fb); gl.deleteTexture(tex)
  }
  let samples = 0
  if (ok) {
    let list: Int32Array | null = null
    try { list = gl.getInternalformatParameter(gl.RENDERBUFFER, gl.RGBA16F, gl.SAMPLES) as Int32Array | null } catch { list = null }
    if (list) for (let i = 0; i < list.length; i++) if (list[i] <= 4 && list[i] > samples) samples = list[i]
    samples = Math.min(samples, renderer.capabilities.maxSamples ?? 0)
  }
  // drain any error the probe raised so it is not misattributed later (bounded: a lost context reports once)
  for (let i = 0; i < 8 && gl.getError() !== gl.NO_ERROR; i++) { /* drain */ }
  return ok ? { samples } : null
}

/**
 * MIRROR-LIMIT: reflection target size shared by creation and resize. Normally half the drawing buffer with a 256 floor per axis
 * (unchanged). When the half buffer would exceed what the GPU can allocate / render (min of max texture size, max renderbuffer size
 * for the MSAA attachment and max viewport dims), both axes are scaled down by the same factor (aspect preserved, e.g. extreme
 * panoramas), then floored and clamped so neither axis ever exceeds the limit (compact heights keep the 256 floor when it fits).
 */
function mirrorLimit(renderer: THREE.WebGLRenderer) {
  let lim = renderer.capabilities.maxTextureSize || 2048
  const gl = renderer.getContext()
  if (gl && !gl.isContextLost()) {
    try {
      const rb = gl.getParameter(gl.MAX_RENDERBUFFER_SIZE) as number | null
      if (typeof rb === 'number' && rb > 0) lim = Math.min(lim, rb)
      const vd = gl.getParameter(gl.MAX_VIEWPORT_DIMS) as Int32Array | null
      if (vd && vd.length >= 2 && vd[0] > 0 && vd[1] > 0) lim = Math.min(lim, vd[0], vd[1])
    } catch { /* keep the texture limit */ }
  }
  return Math.max(1, Math.floor(lim))
}
function mirrorSize(bufW: number, bufH: number, lim: number, out: THREE.Vector2) {
  const hw = Math.max(1, Number.isFinite(bufW) ? bufW * .5 : 1), hh = Math.max(1, Number.isFinite(bufH) ? bufH * .5 : 1)
  const k = Math.min(1, lim / Math.max(hw, hh))
  const lo = Math.min(256, lim)
  return out.set(clamp(Math.round(hw * k), lo, lim), clamp(Math.round(hh * k), lo, lim))
}

const _cam = new THREE.Vector3()
const _buf = new THREE.Vector2()
const _mts = new THREE.Vector2()
function Harbour({ tex, root }: { tex: THREE.Texture; root: RefObject<THREE.Group | null> }) {
  const { gl, camera, size, viewport } = useThree()
  const geo = useMemo(harbourGeometry, [])
  const plain = useMemo(() => {
    const s = harbourShader(false)
    const m = withWaterUniforms(new THREE.ShaderMaterial({ ...s, fog: true }), tex)
    const me = new THREE.Mesh(geo, m)
    me.name = 'SydHarbourPlain'
    me.renderOrder = -.5 // after the terrain depth prepass, before the sea floor (see Ocean)
    return me
  }, [geo, tex])
  const mirror = useMemo(() => {
    if (LOW) return null
    // MIRROR-CAPS: creation-time capability probe; no RGBA16F rendering -> plain water only
    const caps = mirrorCaps(gl)
    if (!caps) return null
    const size = gl.getDrawingBufferSize(new THREE.Vector2())
    // MIRROR-LIMIT: shared aspect-preserving half-buffer fit within the hardware limits
    const ts = mirrorSize(size.x, size.y, mirrorLimit(gl), new THREE.Vector2())
    const r = new Reflector(geo, {
      clipBias: .003, color: 0x0b2a33, shader: harbourShader(true), multisample: caps.samples,
      textureWidth: ts.x, textureHeight: ts.y,
    })
    const u = (r.material as THREE.ShaderMaterial).uniforms
    Object.assign(u, {
      uHeight: { value: tex }, uHB: { value: HB_UNI },
      uTop: { value: new THREE.Color() }, uHorizon: { value: new THREE.Color() }, uSun: { value: new THREE.Vector3() }, uSunColor: { value: new THREE.Color() },
    })
    r.name = 'SydHarbourMirror'
    r.visible = false
    r.renderOrder = -.5
    // FILM-FRAMETIME2: the nested reflection render would re-render every shadow map (renderer.render always runs the shadow pass).
    // The main render already refreshed them this frame (its shadow pass runs before any object, and directional shadow cameras do
    // not depend on the view camera), so the mirror reuses them: identical image, one full caster pass less per frame. Objects in
    // NO_MIRROR are hidden for the mirror pass only and restored before the main pass continues.
    const base = r.onBeforeRender.bind(r)
    const hidden: THREE.Object3D[] = []
    // MIRROR-FAULT: the base pass disables XR, hides the mirror and binds its target before rendering, and only undoes that on
    // success. If it throws, restore the prior XR flag, visibility, target (with cube face / mip level) and viewport, then rethrow.
    const vp = new THREE.Vector4()
    r.onBeforeRender = (rr, sc, cam, g, m, gr) => {
      const sm = rr.shadowMap, au = sm.autoUpdate, nu = sm.needsUpdate
      const xr = rr.xr.enabled, vis = r.visible
      const rt = rr.getRenderTarget(), face = rr.getActiveCubeFace(), mip = rr.getActiveMipmapLevel()
      rr.getCurrentViewport(vp)
      sm.autoUpdate = false; sm.needsUpdate = false
      hidden.length = 0
      NO_MIRROR.forEach(o => { if (o.visible) { o.visible = false; hidden.push(o) } })
      try { base(rr, sc, cam, g, m, gr) } catch (err) {
        try {
          rr.xr.enabled = xr
          r.visible = vis
          rr.setRenderTarget(rt, face, mip)
          rr.state.viewport(vp)
        } catch { /* keep the original error */ }
        throw err
      } finally {
        for (const o of hidden) o.visible = true
        hidden.length = 0
        sm.autoUpdate = au; sm.needsUpdate = nu
      }
    }
    return r
  }, [gl, geo, tex])
  useEffect(() => () => { mirror?.dispose(); (plain.material as THREE.Material).dispose(); geo.dispose() }, [mirror, plain, geo])
  // MIRROR-RESIZE: keep the reflection target at half the drawing buffer after orientation / DPR changes (trailing debounce, so a
  // resize drag or rotation settles before reallocating). Event-driven only: nothing runs per frame. Skipped on LOW (no mirror),
  // once the mirror is torn down, or while the WebGL context is lost.
  // MIRROR-RECOVERY: a resize that lands while the context is lost (e.g. mid-rotation) bails out above, so the dimensions are rechecked
  // on webglcontextrestored through the same debounce; the listener and any pending timer are removed on cleanup.
  const dpr = viewport.dpr
  useEffect(() => {
    if (!mirror) return
    let dead = false
    let id: ReturnType<typeof setTimeout> | undefined
    const check = () => {
      id = undefined
      if (dead) return
      const ctx = gl.getContext()
      if (!ctx || ctx.isContextLost()) return
      gl.getDrawingBufferSize(_buf)
      mirrorSize(_buf.x, _buf.y, mirrorLimit(gl), _mts)
      const w = _mts.x, h = _mts.y
      const rt = mirror.getRenderTarget()
      if (rt.width !== w || rt.height !== h) rt.setSize(w, h)
    }
    const schedule = () => {
      if (dead) return
      if (id !== undefined) clearTimeout(id)
      id = setTimeout(check, 250)
    }
    const canvas = gl.domElement
    canvas.addEventListener('webglcontextrestored', schedule)
    schedule()
    return () => {
      dead = true
      canvas.removeEventListener('webglcontextrestored', schedule)
      if (id !== undefined) clearTimeout(id)
      id = undefined
    }
  }, [gl, mirror, size.width, size.height, dpr])
  useFrame(({ clock }) => {
    const t = windTime(clock.elapsedTime)
    ;(plain.material as THREE.ShaderMaterial).uniforms.uTime.value = t
    if (!mirror) return
    const u = (mirror.material as THREE.ShaderMaterial).uniforms
    u.uTime.value = t
    u.uTop.value.copy(skyUniforms.uTop.value); u.uHorizon.value.copy(skyUniforms.uHorizon.value)
    u.uSun.value.copy(skyUniforms.uSun.value); u.uSunColor.value.copy(skyUniforms.uSunColor.value)
    // the reflection pass only runs while the harbour is actually close (from the Bondi rooftops onward)
    // MIRROR-BLEND: the switch point is unchanged (z -240, so the pass never runs earlier), but the reflected sample ramps in over the
    // next 16 m from a value that matches the plain fallback exactly; position-driven, so reverse travel fades back out symmetrically
    const lz = root.current ? root.current.worldToLocal(_cam.copy(camera.position)).z : 0
    const near = root.current ? lz < -240 : false
    u.uMix.value = sm(-240, -256, lz)
    mirror.visible = near
    plain.visible = !near
  })
  return (
    <group position={[HARB.cx, SEA_H, HARB.cz]} rotation={[-Math.PI / 2, 0, 0]}>
      {mirror && <primitive object={mirror} />}
      <primitive object={plain} />
    </group>
  )
}

/* ------------------------------------------------------------------ instanced building materials */
const INST_VARY = 'varying vec3 vLoc; varying vec3 vLN; varying vec3 vObj; varying vec3 vWP; varying vec3 vWN; varying vec3 vSc; varying vec3 vTX; varying float vSeed;\n'
const INST_VERT = /* glsl */ `#include <begin_vertex>
  #ifdef USE_INSTANCING
    mat4 im_ = instanceMatrix;
  #else
    mat4 im_ = mat4(1.);
  #endif
  vSc = vec3(length(im_[0].xyz), length(im_[1].xyz), length(im_[2].xyz));
  vObj = position; vLoc = position * vSc; vLN = normal;
  vWP = (modelMatrix * im_ * vec4(position, 1.)).xyz;
  // FACADE-NORMAL: inverse transpose of a no-shear R·S is R·S⁻¹ = (R·S)·S⁻², so dividing by the squared instance scale keeps sloped
  // roof normals perpendicular under nonuniform scale (axis-aligned box faces renormalise to the same direction as before)
  vWN = normalize(mat3(modelMatrix * im_) * (normal / max(vSc * vSc, vec3(1e-8))));
  vTX = normalize(mat3(modelMatrix * im_)[0]);
  vSeed = fract(sin(dot(im_[3].xz, vec2(12.9898, 78.233))) * 43758.5453);`

/** MeshStandardMaterial with metric local coords (vLoc = unit geometry × instance scale), per-instance seed and the shared facade sky/night uniforms. */
function instMat(key: string, params: THREE.MeshStandardMaterialParameters, frag: string, extra: { funcs?: string; defines?: Record<string, string>; emissive?: string; rough?: string; normal?: string } = {}) {
  const m = new THREE.MeshStandardMaterial(params)
  if (extra.defines) m.defines = { ...(m.defines ?? {}), ...extra.defines }
  m.customProgramCacheKey = () => 'syd-' + key
  m.onBeforeCompile = sh => {
    sh.uniforms.uSky = facadeUniforms.uSky
    sh.uniforms.uNight = facadeUniforms.uNight
    sh.vertexShader = INST_VARY + sh.vertexShader.replace('#include <begin_vertex>', INST_VERT)
    let f = INST_VARY + 'uniform vec3 uSky; uniform float uNight;\n' + NOISE + (extra.funcs ?? '') + sh.fragmentShader
      .replace('#include <color_fragment>', '#include <color_fragment>\n' + frag)
    if (extra.emissive) f = f.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n' + extra.emissive)
    if (extra.rough) f = f.replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\n' + extra.rough)
    if (extra.normal) f = f.replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n' + extra.normal)
    sh.fragmentShader = f
  }
  return m
}

const WINDOW_FUNCS = /* glsl */ `
void sfWin(inout vec3 col, inout float gm, inout float lt, vec2 p, vec2 lo, vec2 hi, float kind, float seed, vec3 trim, vec2 aa, float far, float fres, vec3 skyR) {
  float sur = sfRect(p, lo - vec2(.12, .16), hi + vec2(.12, .2), aa);
  float fr = sfRect(p, lo, hi, aa);
  float gi = sfRect(p, lo + .065, hi - .065, aa);
  col = mix(col, trim * .96, sur * (1. - fr) * .9);
  col = mix(col, trim * 1.1, sfRect(p, vec2(lo.x - .18, lo.y - .15), vec2(hi.x + .18, lo.y - .03), aa));
  col *= 1. - .3 * sfRect(p, vec2(lo.x - .18, lo.y - .32), vec2(hi.x + .18, lo.y - .15), aa) * (1. - far);
  col = mix(col, trim * .82, fr * (1. - gi));
  vec2 q = (p - lo) / (hi - lo);
  float bar = kind < .5
    ? 1. - smoothstep(.022, .022 + aa.y, abs(p.y - mix(lo.y, hi.y, .5)))
    : max(1. - smoothstep(.03, .03 + aa.x, abs(p.x - mix(lo.x, hi.x, .5))), 1. - smoothstep(.022, .022 + aa.y, abs(p.y - mix(lo.y, hi.y, .7))));
  bar *= 1. - far;
  vec3 inside = mix(vec3(.008, .009, .011), vec3(.045, .032, .02), step(.5, fract(seed * 7.3)));
  float drape = step(.3, seed) * (1. - smoothstep(.15, .2, min(q.x, 1. - q.x)));
  inside = mix(inside, vec3(.3, .24, .16) * (.5 + .5 * fract(seed * 13.1)), drape * .85);
  float bl = .25 + .4 * fract(seed * 17.);
  float blind = step(.65, fract(seed * 5.1)) * (1. - smoothstep(bl, bl + .02, 1. - q.y));
  inside = mix(inside, vec3(.55, .5, .4), blind * .8);
  vec3 g = mix(inside, skyR, .16 + .7 * fres);
  g *= 1. - .45 * (1. - smoothstep(0., .2, 1. - q.y)) * (1. - far);
  float pane = gi * (1. - bar);
  col = mix(col, g, pane);
  col = mix(col, trim * .85, gi * bar);
  gm += pane;
  lt += pane * step(.6, fract(seed * 3.7)) * (1. - blind * .5);
}
void sfDoor(inout vec3 col, inout float gm, vec2 p, vec2 lo, vec2 hi, float seed, vec3 trim, vec2 aa, float far, float fres, vec3 skyR) {
  col = mix(col, trim * .96, sfRect(p, lo - vec2(.13, 0.), hi + vec2(.13, .62), aa));
  float d = sfRect(p, lo, hi, aa);
  float s = fract(seed * 9.7);
  vec3 dc = s < .2 ? vec3(.015, .05, .03) : s < .4 ? vec3(.11, .018, .016) : s < .6 ? vec3(.012, .022, .055) : s < .8 ? vec3(.01) : vec3(.08, .045, .022);
  vec2 q = (p - lo) / (hi - lo);
  vec2 pq = fract(q * 2.);
  vec2 pa = aa / (hi - lo) * 2.;
  float panel = sfRect(pq, vec2(.16, .12), vec2(.84, .88), pa) - sfRect(pq, vec2(.22, .17), vec2(.78, .83), pa);
  dc *= 1. - .5 * panel * (1. - far);
  col = mix(col, dc, d);
  float fan = sfRect(p, vec2(lo.x, hi.y + .08), vec2(hi.x, hi.y + .5), aa);
  col = mix(col, mix(vec3(.01), skyR, .2 + .6 * fres), fan);
  gm += fan;
  col = mix(col, vec3(.55, .42, .14), (1. - smoothstep(.025, .035, length(p - vec2(hi.x - .13, lo.y + 1.)))) * d * (1. - far));
}
`

/** Terrace / shop / flat walls: brick or scored render, framed sashes, French doors, panelled doors, shopfronts, cornices. */
const BODY_FRAG = /* glsl */ `
vec3 base_ = diffuseColor.rgb;
vec3 N_ = normalize(vLN);
float W_ = vSc.x, Hh_ = vSc.y, hw_ = vSc.x * .5;
float front_ = step(.5, N_.z), back_ = step(.5, -N_.z), top_ = step(.5, N_.y), side_ = step(.5, abs(N_.x));
vec2 p_ = vec2(side_ > .5 ? vLoc.z : (back_ > .5 ? -vLoc.x : vLoc.x), vLoc.y);
vec2 aa_ = fwidth(p_) * .75 + 1e-4;
float far_ = smoothstep(.05, .16, max(aa_.x, aa_.y));
float isBrick_ = step(base_.g * 2.2 + .006, base_.r);
#ifndef SHOP
// rendered front, face-brick side and back walls (Sydney cottages / federation houses): an exposed side no longer reads as a painted box
float sbk_ = (1. - isBrick_) * (1. - front_) * (1. - top_) * step(.4, fract(vSeed * 3.17));
isBrick_ = max(isBrick_, sbk_);
vec3 bb_ = mix(base_, mix(vec3(.24, .075, .04), vec3(.36, .14, .07), fract(vSeed * 7.7)), sbk_);
#else
vec3 bb_ = base_;
#endif
// MASONRY-AA: joint filter widths come from the continuous pre-offset coords (the half-brick stagger jumps at every row seam, which
// spiked fwidth there and shimmered on approach) and are floored so the smoothsteps never collapse to zero width
vec2 bc_ = p_ / vec2(.23, .076), bw_ = max(fwidth(bc_), vec2(1e-4));
bc_.x += .5 * mod(floor(bc_.y), 2.);
vec2 bf_ = fract(bc_);
float mort_ = max(1. - smoothstep(.06, .06 + bw_.y * 1.5, min(bf_.y, 1. - bf_.y)), 1. - smoothstep(.025, .025 + bw_.x * 1.5, min(bf_.x, 1. - bf_.x)));
float bfar_ = smoothstep(.25, .7, max(bw_.x, bw_.y));
vec3 brick_ = bb_ * mix(.8 + .38 * h21(floor(bc_) + vSeed * 31.), 1., bfar_);
// kiln-run mottling + clinker patches: still legible after single bricks filter out at mid distance
brick_ *= .86 + .24 * n21(p_ * vec2(.9, 2.2) + vSeed * 13.);
brick_ *= 1. - .1 * step(.8, h21(floor(bc_ / vec2(3., 2.)) + vSeed * 7.)) * (1. - bfar_);
brick_ = mix(brick_, vec3(.36, .33, .28), mort_ * (1. - bfar_) * .85);
brick_ = mix(brick_, vec3(.36, .33, .28), bfar_ * .16); // averaged mortar share once joints are sub-pixel
vec2 rc_ = p_ / vec2(1.2, .6); rc_.x += .5 * mod(floor(rc_.y), 2.);
vec2 rf_ = fract(rc_), rw_ = fwidth(rc_);
float score_ = max(1. - smoothstep(0., rw_.y * 1.2 + .015, min(rf_.y, 1. - rf_.y)), 1. - smoothstep(0., rw_.x * 1.2 + .008, min(rf_.x, 1. - rf_.x))) * (1. - far_);
vec3 rend_ = base_ * (.9 + .16 * n21(p_ * 1.7 + vSeed * 17.) + .06 * (n21(p_ * 9.) - .5) * (1. - far_)) * (1. - .1 * score_);
vec3 col_ = mix(rend_, brick_, isBrick_);
col_ *= .9 + .1 * smoothstep(0., 1.3, vLoc.y);
col_ *= 1. - .12 * smoothstep(.55, .9, n21(vec2(p_.x * 2.3, vLoc.y * .15) + vSeed * 9.));
#ifndef SHOP
// sandstone footing + damp-proof line: the wall sits on the ground instead of floating as a box
float pl_ = (1. - smoothstep(.55 - aa_.y, .55 + aa_.y, p_.y)) * (1. - top_);
col_ = mix(col_, vec3(.42, .33, .2) * (.8 + .3 * n21(p_ * vec2(2.5, 6.) + vSeed * 3.)), pl_ * .9);
col_ *= 1. - .3 * sfRect(p_, vec2(-1e3, .55), vec2(1e3, .62), aa_) * (1. - far_) * (1. - top_);
#endif
float glass_ = 0., lit_ = 0.;
vec3 trim_ = mix(vec3(.78, .74, .64), vec3(.5, .56, .5), step(.8, vSeed));
vec3 V_ = normalize(cameraPosition - vWP);
vec3 WN_ = normalize(vWN);
float fres_ = pow(1. - clamp(dot(V_, WN_), 0., 1.), 4.);
vec3 R_ = reflect(-V_, WN_);
vec3 skyR_ = mix(uSky * .35, uSky * 1.05, smoothstep(-.15, .45, R_.y));
#ifdef SHOP
if (top_ > .5) {
  col_ = vec3(.16, .16, .15) * (.75 + .35 * n21(vLoc.xz * .6 + vSeed * 7.));
  col_ = mix(col_, vec3(.3, .3, .28), 1. - smoothstep(.25, .3, min(hw_ - abs(vLoc.x), min(-vLoc.z, vSc.z + vLoc.z))));
} else if (side_ < .5) {
  #ifdef SHOPFRONT
  float g0_ = front_ > .5 ? 3.7 : 0.;
  #else
  float g0_ = 0.;
  #endif
  float n_ = max(1., floor(W_ / 2.4));
  float cw_ = W_ / n_;
  float bay_ = floor((p_.x + hw_) / cw_);
  float cx_ = (bay_ + .5) * cw_ - hw_;
  float fl_ = floor((p_.y - g0_) / 3.1);
  float fy_ = g0_ + fl_ * 3.1;
  if (p_.y > g0_ && fy_ + 2.6 < Hh_ - 1.) sfWin(col_, glass_, lit_, p_, vec2(cx_ - .62, fy_ + .8), vec2(cx_ + .62, fy_ + 2.5), 0., fract(vSeed * 11. + bay_ * .37 + fl_ * .73), trim_, aa_, far_, fres_, skyR_);
  col_ = mix(col_, trim_, sfRect(p_, vec2(-hw_ - 1., Hh_ - 1.05), vec2(hw_ + 1., Hh_ - .8), aa_));
  col_ *= 1. - .35 * sfRect(p_, vec2(-hw_ - 1., Hh_ - 1.3), vec2(hw_ + 1., Hh_ - 1.05), aa_) * (1. - far_);
  col_ = mix(col_, trim_ * .9, sfRect(p_, vec2(-hw_ - 1., Hh_ - .18), vec2(hw_ + 1., Hh_ + 1.), aa_));
  #ifdef SHOPFRONT
  // FX52-SHOP-DEPTH: the Campbell Pde ground-floor bays either side of the x = 0 approach (t18) read as sealed beige panels: a warm,
  // bright interior tone and beige frames under the awning. The glazing now sits recessed in the opening (shaded jamb / head reveal
  // returns in the wall colour, a lit sill line), behind dark slim bronze / black frames, over a dark interior that only lifts a little
  // toward the floor where street light falls in, with faint fixture shapes that fade to their mean before they can alias. The sky
  // reflection is held down under the awning and the band under the awning (glazing head + fascia) takes a soft soffit shadow. The
  // fascia stays a plain painted board: no lettering. Shading only, same shop draw; no new derivatives (all filters use aa_ / far_).
  if (front_ > .5 && p_.y < 3.7) {
    vec3 wall_ = col_;
    vec2 so0_ = vec2(-hw_ + .3, .45), so1_ = vec2(hw_ - .3, 2.95);
    float sf_ = sfRect(p_, so0_, so1_, aa_);
    float u_ = p_.x + hw_;
    float db_ = (.5 - abs(fract(u_ / 1.45) - .5)) * 1.45;
    float mull_ = (1. - smoothstep(.035, .035 + aa_.x, db_)) * (1. - far_);
    float trans_ = (1. - smoothstep(.03, .03 + aa_.y, abs(p_.y - 2.45))) * (1. - far_);
    // reveal returns (jambs + head, .14 m deep) and the sill line, measured in from the opening edge
    float rj_ = min(p_.x - so0_.x, so1_.x - p_.x), rh_ = so1_.y - p_.y;
    float rev_ = max(1. - smoothstep(.14, .14 + aa_.x, rj_), 1. - smoothstep(.14, .14 + aa_.y, rh_)) * mix(1., .5, far_);
    float sill_ = (1. - smoothstep(.04, .04 + aa_.y, p_.y - so0_.y)) * (1. - far_);
    // dark interior: deepest under the head, lifting slightly toward the floor; faint fixtures / shelving (filtered by far_)
    float iy_ = clamp((p_.y - so0_.y) / (so1_.y - so0_.y), 0., 1.);
    float fx_ = mix(.5, n21(vec2(u_ * 1.6, p_.y * 2.4) + vSeed * 5.), 1. - far_);
    vec3 shopIn_ = vec3(.012, .011, .009) + vec3(.034, .028, .02) * ((1. - smoothstep(0., .75, iy_)) * .7 + .3 * fx_);
    shopIn_ *= .8 + .4 * fract(vSeed * 3.1);
    vec3 sg_ = mix(shopIn_, skyR_ * .7, .05 + .45 * fres_);
    sg_ *= 1. - .3 * smoothstep(.55, 1., iy_);
    vec3 frame_ = mix(vec3(.018, .018, .017), vec3(.09, .07, .045), step(.5, vSeed));
    vec3 pane_ = mix(sg_, frame_, max(mull_, trans_));
    pane_ = mix(pane_, wall_ * .42, rev_);
    pane_ = mix(pane_, wall_ * 1.05, sill_ * (1. - rev_));
    col_ = mix(col_, pane_, sf_);
    float gp_ = sf_ * (1. - mull_) * (1. - rev_);
    glass_ += gp_; lit_ += gp_ * .8;
    col_ = mix(col_, vec3(.03, .04, .04), sfRect(p_, vec2(-hw_ + .3, -1.), vec2(hw_ - .3, .45), aa_));
    vec3 sc_ = vSeed < .25 ? vec3(.02, .08, .05) : vSeed < .5 ? vec3(.12, .02, .02) : vSeed < .75 ? vec3(.02, .03, .08) : vec3(.6, .55, .42);
    float sign_ = sfRect(p_, vec2(-hw_ + .3, 3.02), vec2(hw_ - .3, 3.55), aa_);
    col_ = mix(col_, sc_, sign_);
    // soft awning soffit shadow over the glazing head and fascia band
    col_ *= 1. - .28 * smoothstep(2.6, 3.6, p_.y);
  }
  #endif
}
#else
if (front_ > .5) {
  if (Hh_ > 5.) {
    float f2_ = Hh_ * .5;
    sfDoor(col_, glass_, p_, vec2(-hw_ + .45, .3), vec2(-hw_ + 1.4, 2.5), vSeed, trim_, aa_, far_, fres_, skyR_);
    sfWin(col_, glass_, lit_, p_, vec2(-hw_ + 2.05, .75), vec2(min(hw_ - .55, -hw_ + 3.85), 2.75), 0., fract(vSeed * 7.1), trim_, aa_, far_, fres_, skyR_);
    float c1_ = -hw_ + W_ * .29, c2_ = -hw_ + W_ * .71;
    float cx_ = abs(p_.x - c1_) < abs(p_.x - c2_) ? c1_ : c2_;
    sfWin(col_, glass_, lit_, p_, vec2(cx_ - .5, f2_ + .2), vec2(cx_ + .5, f2_ + 2.4), 1., fract(vSeed * 3.3 + cx_), trim_, aa_, far_, fres_, skyR_);
  } else {
    sfDoor(col_, glass_, p_, vec2(-.47, .45), vec2(.47, 2.5), vSeed, trim_, aa_, far_, fres_, skyR_);
    float cx_ = p_.x < 0. ? -hw_ * .55 - .25 : hw_ * .55 + .25;
    sfWin(col_, glass_, lit_, p_, vec2(cx_ - .65, .9), vec2(cx_ + .65, 2.7), 0., fract(vSeed * 4.9 + cx_), trim_, aa_, far_, fres_, skyR_);
  }
} else if (back_ > .5) {
  float fl_ = Hh_ > 5. && p_.y > Hh_ * .5 ? Hh_ * .5 : 0.;
  float cx_ = p_.x < 0. ? -W_ * .24 : W_ * .24;
  sfWin(col_, glass_, lit_, p_, vec2(cx_ - .45, fl_ + 1.), vec2(cx_ + .45, fl_ + 2.45), 0., fract(vSeed * 5.7 + cx_ + fl_), trim_, aa_, far_, fres_, skyR_);
} else if (side_ > .5) {
  // exposed side walls (detached houses, terrace ends): evenly spaced sashes per storey, a few bays left blind
  float D_ = vSc.z;
  float ns_ = max(1., floor((D_ - 1.6) / 3.4));
  float sw_ = (D_ - 1.6) / ns_;
  float k_ = clamp(floor((-p_.x - .8) / sw_), 0., ns_ - 1.);
  float sx_ = -.8 - (k_ + .5) * sw_;
  float fl_ = Hh_ > 5. && p_.y > Hh_ * .5 ? Hh_ * .5 : 0.;
  float sd_ = fract(vSeed * 6.1 + k_ * .41 + fl_ * .3 + N_.x * .17);
  if (sd_ > .18) sfWin(col_, glass_, lit_, p_, vec2(sx_ - .5, fl_ + 1.), vec2(sx_ + .5, fl_ + 2.4), step(.6, sd_), sd_, trim_, aa_, far_, fres_, skyR_);
}
// eave shadow under the roof overhang (deeper under the front/back eaves than under the gable rake)
if (top_ < .5) {
  float ev_ = 1. - smoothstep(0., mix(.5, 1.15, max(front_, back_)), Hh_ - p_.y);
  col_ *= 1. - mix(.26, .44, max(front_, back_)) * ev_ * sqrt(ev_);
}
#endif
diffuseColor.rgb = col_;
`
const BODY_EMISSIVE = 'totalEmissiveRadiance += vec3(1., .72, .42) * lit_ * uNight * 1.15;'
const BODY_ROUGH = 'roughnessFactor = mix(roughnessFactor, .1, clamp(glass_, 0., 1.)); metalnessFactor = 0.;'

/** Terracotta (Marseilles), slate or corrugated iron, picked from the instance colour; ridge capping, gutters, weatherboard gables, soffits. */
const ROOF_FRAG = /* glsl */ `
vec3 rc_ = diffuseColor.rgb;
float terr_ = step(rc_.g * 1.8 + .005, rc_.r);
float slate_ = (1. - terr_) * step(rc_.r * 1.12, rc_.b) * step(rc_.g * 1.02, rc_.b) * step(dot(rc_, vec3(.333)), .12);
vec3 N_ = normalize(vLN);
float gable_ = step(.5, abs(N_.x)), soff_ = step(.5, -N_.y);
float sl_ = sqrt(vSc.z * vSc.z * .25 + vSc.y * vSc.y);
vec2 p_ = vec2(vLoc.x, (1. - vObj.y) * sl_);
vec2 aa_ = fwidth(p_) + 1e-4;
float far_ = smoothstep(.03, .12, max(aa_.x, aa_.y));
float rgh_ = .8, met_ = 0.;
float rnT_ = 0., rnU_ = 0.; // tile relief: world-normal tilt along the ridge / up the slope (applied in the normal hook)
vec3 col_ = rc_;
if (terr_ > .5) {
  vec2 t_ = p_ / vec2(.24, .34);
  vec2 f_ = fract(t_);
  float course_ = .72 + .28 * smoothstep(0., .3, f_.y);
  float rib_ = .9 + .1 * sin(f_.x * 6.283);
  float tone_ = .8 + .36 * h21(floor(t_) + vSeed * 23.);
  col_ = rc_ * mix(course_ * rib_ * tone_, .9, far_);
  col_ = mix(col_, vec3(.1, .11, .06), smoothstep(.6, .85, n21(vWP.xz * .8)) * .35);
  // Marseilles interlock ribs + the thick nose of each course facing down the slope
  rnT_ = .34 * sin(f_.x * 6.283) * (1. - far_);
  rnU_ = -.6 * smoothstep(.76, .96, f_.y) * (1. - far_);
  rgh_ = .74;
} else if (slate_ > .5) {
  vec2 t_ = p_ / vec2(.3, .22); t_.x += .5 * mod(floor(t_.y), 2.);
  vec2 f_ = fract(t_);
  float e_ = (1. - smoothstep(0., .14, f_.y)) + (1. - smoothstep(0., .05, min(f_.x, 1. - f_.x))) * .5;
  col_ = rc_ * mix((.82 + .3 * h21(floor(t_) + vSeed * 9.)) * (1. - .35 * clamp(e_, 0., 1.)), .88, far_);
  rnU_ = -.45 * smoothstep(.8, .97, f_.y) * (1. - far_);
  rgh_ = .5;
} else {
  col_ = rc_ * (1. + .22 * cos(p_.x * 82.67) * (1. - smoothstep(.008, .03, aa_.x)));
  rnT_ = .3 * sin(p_.x * 82.67) * (1. - smoothstep(.008, .03, aa_.x));
  float lap_ = 1. - smoothstep(0., .02 + aa_.y, abs(fract(p_.y / 2.4 + .5) - .5) * 2.4);
  col_ *= 1. - .12 * lap_ * (1. - far_);
  col_ = mix(col_, col_ * vec3(1.15, .8, .55), smoothstep(.62, .9, n21(vec2(p_.x * .7, p_.y * .15) + vSeed * 5.)) * .35);
  float shine_ = step(.3, dot(rc_, vec3(.333)));
  met_ = .5 * shine_; rgh_ = mix(.5, .36, shine_);
}
// mid/far tile depth: kiln-batch and weathering patches, rain/lichen streaks down the fall line, grime toward the gutter
float cb_ = p_.y / mix(.22, .34, terr_), cbw_ = fwidth(cb_); // derivative outside the branch
if (terr_ + slate_ > .5) {
  col_ *= .86 + .26 * n21(p_ * vec2(.45, .8) + vSeed * 19.);
  col_ *= 1. - .17 * smoothstep(.5, .85, n21(vec2(p_.x * 1.4, p_.y * .1) + vSeed * 7.));
  col_ *= 1. - .12 * smoothstep(sl_ - 1.8, sl_ - .2, p_.y);
  // course banding that survives filtering: soft per-course tone so a far slope keeps horizontal tile rows
  col_ *= 1. - .08 * (1. - smoothstep(.35, 1.2, cbw_)) * far_ * (h21(vec2(floor(cb_), vSeed * 5.)) - .3);
}
col_ = mix(col_, rc_ * .72, (1. - smoothstep(.14, .18, p_.y)) * (1. - gable_));
col_ = mix(col_, vec3(.5, .5, .47), smoothstep(sl_ - .16, sl_ - .12, p_.y) * (1. - gable_) * (1. - soff_));
if (gable_ > .5) {
  float wb_ = fract(vLoc.y / .18);
  col_ = vec3(.62, .58, .5) * (.9 + .1 * n21(vLoc.zy * 3.)) * (1. - .2 * (1. - smoothstep(0., .15, wb_)) * (1. - far_));
  rgh_ = .9; met_ = 0.; rnT_ = 0.; rnU_ = 0.;
}
if (soff_ > .5) { col_ = vec3(.22, .21, .19); rgh_ = .9; met_ = 0.; rnT_ = 0.; rnU_ = 0.; }
diffuseColor.rgb = col_;
`
/** Roof tile relief: tilts the shading normal along the ridge (vTX) and up the fall line; no-op where the relief has filtered out. */
const ROOF_NORMAL = /* glsl */ `
if (abs(rnT_) + abs(rnU_) > 1e-4) {
  vec3 rnw_ = normalize((vec4(normal, 0.) * viewMatrix).xyz);
  vec3 rnt_ = normalize(vTX - rnw_ * dot(vTX, rnw_));
  vec3 rnu_ = vec3(0., 1., 0.) - rnw_ * rnw_.y;
  float rnl_ = length(rnu_);
  rnu_ = rnl_ > 1e-3 ? rnu_ / rnl_ : vec3(0.);
  normal = normalize((viewMatrix * vec4(normalize(rnw_ + rnt_ * rnT_ + rnu_ * rnU_), 0.)).xyz);
}
`
/** Bull-nosed verandah roof: painted stripes on corrugated sheet. */
const VER_FRAG = /* glsl */ `
vec2 aa_ = fwidth(vLoc.xz) + 1e-4;
float far_ = smoothstep(.04, .12, aa_.x);
// box-filtered stripe square wave: exact pixel coverage of the painted half-period, so borders antialias and fade to the 50 % mean
float su_ = vLoc.x / .55 + .25, sw_ = max(fwidth(su_), 1e-4);
vec2 se_ = vec2(su_ - sw_ * .5, su_ + sw_ * .5);
vec2 si_ = floor(se_) * .5 + max(fract(se_) - .5, 0.);
float st_ = clamp((si_.y - si_.x) / sw_, 0., 1.) * step(.3, vSeed);
vec3 cr_ = vec3(.8, .77, .68);
vec3 c_ = mix(mix(diffuseColor.rgb, cr_, st_), mix(diffuseColor.rgb, cr_, .5 * step(.3, vSeed)), far_);
// corrugation (7.6 cm pitch): resolved weight fades with pixel footprint; the sheet faces (top / soffit) also get a shading-normal
// ripple, vertical trim faces keep the flat albedo-only response
float vrF_ = 1. - smoothstep(.006, .02, aa_.x);
float vrH_ = step(.5, abs(normalize(vLN).y));
c_ *= 1. + .18 * cos(vLoc.x * 82.67) * vrF_ * mix(1., .55, vrH_);
float vrT_ = .32 * sin(vLoc.x * 82.67) * vrF_ * vrH_;
// sub-pixel ribs are not lost: their slope variance moves into roughness (Toksvig-style) so the distant sheet keeps a broad, dull sheen
float vrR_ = .16 * (1. - vrF_) * vrH_;
diffuseColor.rgb = c_;
`
/** Verandah corrugation: tilts the shading normal across the ribs (instance X, vTX); no-op once filtered out or on vertical trim. */
const VER_NORMAL = /* glsl */ `
if (abs(vrT_) > 1e-4) {
  vec3 vnw_ = normalize((vec4(normal, 0.) * viewMatrix).xyz);
  vec3 vnt_ = vTX - vnw_ * dot(vTX, vnw_);
  float vnl_ = length(vnt_);
  if (vnl_ > 1e-3) normal = normalize((viewMatrix * vec4(normalize(vnw_ + vnt_ / vnl_ * vrT_), 0.)).xyz);
}
`
const VER_ROUGH = 'roughnessFactor = clamp(roughnessFactor + vrR_, 0., 1.);'
/**
 * Rooftop PV: anodised aluminium module frames (the top-face frame lines and the thin box edges) vs. dark cover glass over the cells.
 * Each grid (module frames 1 × 1.7 m, cells .16 m) fades to its own coverage mean before it can alias, so distant arrays average to a
 * steady tone instead of crawling moiré; the sub-pixel cell texture moves into glass roughness. Glass picks up a subtle Fresnel sky
 * tint at grazing angles (smooth geometric normal, scaled by glass coverage). Same draw, no extra pass.
 */
const SOLAR_FRAG = /* glsl */ `
vec2 q_ = vLoc.xz / vec2(1., 1.7);
vec2 f_ = fract(q_), aa_ = fwidth(q_) + 1e-4;
float fw_ = 1. - smoothstep(.08, .3, max(aa_.x, aa_.y));
float frame_ = mix(.116, 1. - sfRect(f_, vec2(.03), vec2(.97), aa_), fw_);
vec2 cq_ = vLoc.xz / .16, ca_ = fwidth(cq_) + 1e-4;
float cw_ = 1. - smoothstep(.15, .5, max(ca_.x, ca_.y));
float cell_ = mix(.226, 1. - sfRect(fract(cq_), vec2(.06), vec2(.94), ca_), cw_);
float sfm_ = mix(1., frame_, step(.5, vLN.y));
vec3 c_ = mix(vec3(.012, .02, .045) * (1. + .6 * cell_), vec3(.5, .52, .55), sfm_);
diffuseColor.rgb = c_;
vec3 sV_ = normalize(cameraPosition - vWP), sN_ = normalize(vWN);
vec3 sR_ = reflect(-sV_, sN_);
float sFr_ = pow(1. - clamp(dot(sN_, sV_), 0., 1.), 5.);
vec3 sSky_ = mix(uSky * .4, uSky, smoothstep(-.1, .5, sR_.y));
vec3 solarTint_ = sSky_ * sFr_ * (1. - sfm_) * mix(.12, .2, cw_) * (1. - .6 * uNight);
`
const SOLAR_EMISSIVE = 'totalEmissiveRadiance += solarTint_;'
const SOLAR_ROUGH = 'roughnessFactor = mix(mix(.2, .06, cw_), .42, sfm_); metalnessFactor = mix(0., .85, sfm_);'

/**
 * FX52-HARBOUR-CITY: distant city towers (buildSkyline) on the north-east rise, seen at t18-22 behind the right bridge approach.
 * Curtain-wall floors (3.7 m) and bays from metric face coords, each axis fading to its coverage mean before it can alias, glass
 * picking up the sky; a share of the windows light at night. Heavy aerial perspective (stronger than the terrain's, a little more at
 * the tower feet) so the cluster reads as pale layered silhouettes dissolving into the horizon, never as foreground buildings.
 */
const SKYLINE_FRAG = /* glsl */ `
vec3 kN_ = normalize(vLN);
float kTop_ = step(.5, abs(kN_.y));
vec2 kp_ = vec2(abs(kN_.x) > .5 ? vLoc.z : vLoc.x, vLoc.y);
vec2 kq_ = kp_ / vec2(mix(2.6, 4.6, fract(vSeed * 5.3)), 3.7);
vec2 kw_ = max(fwidth(kq_), vec2(1e-4));
vec2 kr_ = 1. - smoothstep(vec2(.3), vec2(.9), kw_);
vec2 kf_ = fract(kq_);
vec2 klo_ = vec2(.1, .34), khi_ = vec2(.9, .92);
vec2 ka_ = smoothstep(klo_ - kw_, klo_ + kw_, kf_) * (1. - smoothstep(khi_ - kw_, khi_ + kw_, kf_));
ka_ = mix(khi_ - klo_, ka_, kr_);
ka_.x = mix(ka_.x, 1., step(.5, fract(vSeed * 9.1))); // half the towers: continuous strip glazing
float kg_ = ka_.x * ka_.y * (1. - kTop_);
float kcell_ = h21(floor(kq_) + vSeed * 17.);
float kres_ = kr_.x * kr_.y;
vec3 kV_ = normalize(cameraPosition - vWP), kWN_ = normalize(vWN);
float kFr_ = pow(1. - clamp(dot(kV_, kWN_), 0., 1.), 4.);
vec3 kR_ = reflect(-kV_, kWN_);
vec3 kSky_ = mix(uSky * .35, uSky * 1.05, smoothstep(-.15, .45, kR_.y));
vec3 kGl_ = mix(vec3(.02, .03, .045) * mix(1., .6 + .8 * kcell_, kres_), kSky_, .22 + .6 * kFr_);
vec3 kWall_ = diffuseColor.rgb * (.92 + .1 * n21(kp_ * .08 + vSeed * 11.));
kWall_ = mix(kWall_, vec3(.11, .115, .12), kTop_ * .7);
diffuseColor.rgb = mix(kWall_, kGl_, kg_);
float kLit_ = kg_ * mix(.3, step(.7, kcell_), kres_);
`
function skylineMaterial() {
  const m = instMat('skyline', { roughness: .8 }, SKYLINE_FRAG, {
    emissive: 'totalEmissiveRadiance += vec3(1., .76, .46) * kLit_ * uNight * .8;',
    rough: 'roughnessFactor = mix(roughnessFactor, .3, kg_); metalnessFactor = 0.;',
  })
  const base = m.onBeforeCompile
  m.onBeforeCompile = (sh, r) => {
    base.call(m, sh, r)
    sh.uniforms.uTop = skyUniforms.uTop
    sh.uniforms.uHorizon = skyUniforms.uHorizon
    sh.fragmentShader = 'uniform vec3 uTop, uHorizon;\n' + sh.fragmentShader.replace('#include <tonemapping_fragment>', /* glsl */ `
      {
        float khd_ = length(vWP - cameraPosition);
        float khz_ = clamp(smoothstep(120., 1100., khd_) * .8 + .1 * smoothstep(900., 1600., khd_), 0., .86);
        khz_ = min(khz_ + .1 * (1. - smoothstep(0., 40., vLoc.y)) * smoothstep(300., 900., khd_), .9);
        vec3 khc_ = mix(uHorizon, uTop, .14);
        float khl_ = dot(gl_FragColor.rgb, vec3(.2126, .7152, .0722));
        gl_FragColor.rgb = mix(mix(gl_FragColor.rgb, vec3(khl_), .45 * khz_), khc_, khz_);
      }
      #include <tonemapping_fragment>`)
  }
  m.name = 'SydSkyline'
  return m
}

/** Dressed-stone blocks (granite pylons, piers, podium, plinths, seawalls) from world position; works instanced or not. */
function ashlarMaterial(color = '#ffffff', course = .85, block = 1.9) {
  const m = new THREE.MeshStandardMaterial({ color, roughness: .88 })
  m.customProgramCacheKey = () => `syd-ashlar6-${course}-${block}`
  m.onBeforeCompile = sh => {
    sh.uniforms.uTop = skyUniforms.uTop
    sh.uniforms.uHorizon = skyUniforms.uHorizon
    sh.vertexShader = 'varying vec3 vAW; varying vec3 vAN; varying vec3 vAL; varying float vAB;\n' + sh.vertexShader.replace('#include <worldpos_vertex>', `#include <worldpos_vertex>
      vec4 aw_ = vec4(transformed, 1.); vec3 an_ = objectNormal; vAB = -.5;
      #ifdef USE_INSTANCING
        aw_ = instanceMatrix * aw_; an_ = mat3(instanceMatrix) * an_; vAB = (instanceMatrix * vec4(0., -.5, 0., 1.)).y;
      #endif
      vAL = aw_.xyz;
      aw_ = modelMatrix * aw_; vAW = aw_.xyz; vAN = normalize(mat3(modelMatrix) * an_);`)
    sh.fragmentShader = 'varying vec3 vAW; varying vec3 vAN; varying vec3 vAL; varying float vAB; uniform vec3 uTop, uHorizon;\n' + NOISE + sh.fragmentShader
      // bridge piers / pylons only (br_): soft sky fill on the shaded faces and aerial perspective with distance, matching the steel,
      // so the granite does not drop to a black silhouette against the sky
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      totalEmissiveRadiance += br_ * diffuseColor.rgb * mix(uHorizon * .55, uTop, normalize(vAN).y * .5 + .5) * .14;`)
      .replace('#include <tonemapping_fragment>', `
      gl_FragColor.rgb = mix(gl_FragColor.rgb, mix(uHorizon, uTop, .15), br_ * clamp(smoothstep(40., 900., length(vAW - cameraPosition)) * .42, 0., .42));
      #include <tonemapping_fragment>`)
      .replace('#include <color_fragment>', `#include <color_fragment>
      vec3 an_ = normalize(vAN);
      vec3 ab_ = diffuseColor.rgb;
      vec2 st_ = abs(an_.y) > .6 ? vAW.xz : vec2(abs(an_.x) > abs(an_.z) ? vAW.z : vAW.x, vAW.y);
      vec2 c_ = st_ / vec2(${block.toFixed(3)}, ${course.toFixed(3)}); c_.x += .5 * mod(floor(c_.y), 2.);
      vec2 f_ = fract(c_), aa_ = fwidth(c_);
      float jd_ = min(min(f_.x, 1. - f_.x) * ${block.toFixed(3)}, min(f_.y, 1. - f_.y) * ${course.toFixed(3)});
      float far_ = smoothstep(.12, .45, max(aa_.x, aa_.y));
      // STONE-JOINT: joint edge width follows the metric pixel footprint (from the pre-stagger world coords, so the row-seam offset
      // jump cannot spike it), floored at the close-up .018 m so the near bevel / joint look is unchanged. As the joint goes subpixel
      // the band widens and its depth scales by .03 / band, keeping the average darkening steady instead of aliasing on flyby; far_
      // still fades the joints out as before.
      vec2 jf_ = fwidth(st_); float jw_ = max(jf_.x, jf_.y) + 1e-4;
      float jb_ = max(.018, jw_ * 1.5);
      float joint_ = (1. - smoothstep(.012, .012 + jb_, jd_)) * min(.03 / (.012 + jb_), 1.) * (1. - far_);
      float bevel_ = smoothstep(0., max(.09, jw_ * 2.), jd_);
      // PYLON-STONE: at t18 (~120-200 m) the .85 m joints above have filtered out and the pylons read as blank cream boxes. On the
      // pylons' vertical faces (group-local footprint incl. plinth / crown; skewbacks and approach piers excluded) the generic ashlar is
      // replaced by Hawkesbury sandstone courses tied to the geometry: 1.7 m rusticated courses with a warm per-course tone that
      // survives until a course goes sub-pixel, staggered 3.4 m blocks with per-block tone, a recessed bed joint (band widens with the
      // pixel footprint while its weight scales down, so the average darkening stays steady on approach), lighter head joints, and a
      // soft shadow under each course's lower arris. Derivatives are taken unconditionally (no branch).
      vec2 plq_ = vec2(abs(abs(vAL.x) - ${PYLON_X.toFixed(1)}), abs(abs(vAL.z - (${BZ.toFixed(1)})) - ${(TRUSS_Z + 6).toFixed(1)}));
      float pyV_ = (1. - smoothstep(7.1, 7.3, plq_.x)) * (1. - smoothstep(6.6, 6.8, plq_.y)) * step(-6., vAL.y) * (1. - step(49.5, vAL.y)) * (1. - step(.6, abs(an_.y)));
      float pyY_ = vAL.y / 1.7, pyCi_ = floor(pyY_), pyFy_ = fract(pyY_);
      float pyU_ = abs(an_.x) > abs(an_.z) ? vAL.z : vAL.x;
      float pyBu_ = pyU_ / 3.4 + .5 * mod(pyCi_, 2.), pyBi_ = floor(pyBu_), pyFx_ = fract(pyBu_);
      float pyMy_ = fwidth(vAL.y) + 1e-4, pyMx_ = fwidth(pyU_) + 1e-4;
      float pyBh_ = max(.05, pyMy_ * 1.5), pyBv_ = max(.04, pyMx_ * 1.5);
      float pyJh_ = (1. - smoothstep(.035, .035 + pyBh_, min(pyFy_, 1. - pyFy_) * 1.7)) * min(.085 / (.035 + pyBh_), 1.) * (1. - smoothstep(.45, 1., pyMy_));
      float pyJv_ = (1. - smoothstep(.03, .03 + pyBv_, min(pyFx_, 1. - pyFx_) * 3.4)) * min(.07 / (.03 + pyBv_), 1.) * (1. - smoothstep(.35, .8, pyMx_));
      vec3 pyC_ = mix(vec3(1.), vec3(1.035, .965, .86), .35 + .65 * h21(vec2(pyCi_, 8.7)));
      pyC_ *= mix(1., .9 + .16 * h21(vec2(pyCi_, 4.1)), 1. - smoothstep(.5, 1.2, pyMy_));
      pyC_ *= mix(1., .93 + .12 * h21(vec2(pyBi_, pyCi_) + 2.3), 1. - smoothstep(.25, .7, max(pyMx_, pyMy_)));
      pyC_ *= 1. - .5 * max(pyJh_, .7 * pyJv_);
      pyC_ *= 1. - .08 * (1. - smoothstep(0., .25, pyFy_ * 1.7)) * (1. - smoothstep(.1, .4, pyMy_));
      float aj_ = mix(1., (.84 + .24 * h21(floor(c_) + 3.1)) * (.86 + .14 * bevel_), 1. - far_) * (1. - .45 * joint_);
      diffuseColor.rgb *= mix(vec3(aj_), pyC_, pyV_);
      diffuseColor.rgb *= .95 + .1 * n21(st_ * 2.1);
      diffuseColor.rgb *= 1. - .18 * smoothstep(.55, .85, n21(vec2(st_.x * 1.4, vAW.y * .09)));
      // bridge piers / pylons / skewbacks only (group-local): grime rising from each ground-founded block's foot, dark wet tide band at the harbour line
      float br_ = (1. - smoothstep(28., 34., abs(vAL.z - (${BZ.toFixed(1)})))) * smoothstep(98., 104., abs(vAL.x));
      float up_ = vAL.y - vAB, foot_ = br_ * (1. - smoothstep(6., 12., vAB));
      diffuseColor.rgb *= 1. - foot_ * (.3 * (1. - smoothstep(0., 3., up_)) + .12 * (1. - smoothstep(3., 14., up_))) * (.8 + .4 * n21(st_ * .7));
      float tide_ = br_ * (1. - smoothstep(${(SEA_H + .4).toFixed(2)}, ${(SEA_H + 1.6).toFixed(2)}, vAL.y + .35 * (n21(st_ * 1.3) - .5)));
      diffuseColor.rgb *= mix(vec3(1.), vec3(.44, .47, .41), tide_);
      // QUAY-WEAR: down the river at t34 the bank quay faces (|x| = ${(RIVER.hw - QF).toFixed(1)}, z ${RIVER.z0} .. ${RIVER.wide}) and the
      // north quay front (z ${(RIVER.z0 + QF).toFixed(1)}) read as long uniform walls. Wall blocks only (instance foot below y -3; the pale
      // coping lips and every other stone block are excluded by the group-local face gate): a ragged high-water stain whose line wanders
      // along the face (long swell, per-block jumps, fine fray, drip tongues), algae-green darkening at the waterline, a patchy salt crust
      // just above it, grime streaks under the coping, and irregularly spaced mooring recesses (ring niches with a hanging iron ring, a
      // few ladder slots with rungs) shaded into the face. Shading only: same stone draw, no new geometry / draw / pass. Derivatives are
      // taken before the branch; every edge is filtered by the pixel footprint and fine detail fades to its mean before it can alias.
      float qU_ = abs(an_.x) > abs(an_.z) ? vAL.z : vAL.x, qY_ = vAL.y - (${SEA_H.toFixed(2)});
      float qMu_ = fwidth(qU_) + 1e-4, qMy_ = fwidth(vAL.y) + 1e-4;
      float qBk_ = step(abs(an_.z), abs(an_.x)) * (1. - step(.06, abs(abs(vAL.x) - ${(RIVER.hw - QF).toFixed(2)}))) * step(${(RIVER.wide - 6).toFixed(1)}, vAL.z) * step(vAL.z, ${(RIVER.z0 + .5).toFixed(1)});
      float qNq_ = step(abs(an_.x), abs(an_.z)) * (1. - step(.06, abs(vAL.z - (${(RIVER.z0 + QF).toFixed(2)})))) * step(${(RIVER.hw - QF - .06).toFixed(2)}, abs(vAL.x)) * step(abs(vAL.x), 334.);
      float qf_ = max(qBk_, qNq_) * step(vAB, -3.) * (1. - step(.6, abs(an_.y)));
      if (qf_ > .5) {
        float qFn_ = 1. - smoothstep(.3, .9, qMu_ * .7); // fine fray / streak octave still resolved
        float qBi_ = floor(qU_ / 6.);
        // high-water line ~.6 .. 1.6 m above the harbour surface, never one straight contour
        float qTl_ = 1.05 + .6 * (n21(vec2(qU_ * .045, 3.1 + qNq_)) - .5) + .2 * (h21(vec2(qBi_, 9.3 + qNq_ + sign(vAL.x))) - .5)
          + .14 * (n21(vec2(qU_ * .7, 7.7)) - .5) * qFn_;
        float qSt_ = 1. - smoothstep(qTl_ - .1 - qMy_, qTl_ + qMy_, qY_);
        float qRun_ = smoothstep(.62, .86, n21(vec2(qU_ * 1.1, 1.7) + qNq_ * 5.)) * qFn_;
        qSt_ = max(qSt_, (1. - smoothstep(qTl_ - .05, qTl_ + .05 + .6 * qRun_ + qMy_, qY_)) * qRun_ * .65);
        vec3 qWet_ = mix(vec3(.36, .42, .33), vec3(.6, .6, .54), smoothstep(.05, .75, qY_));
        qWet_ *= .88 + .24 * n21(vec2(qU_ * .25, qY_ * .9) + 13.);
        vec3 qc_ = mix(vec3(1.), qWet_, qSt_);
        float qSalt_ = smoothstep(qTl_ - .02, qTl_ + .04 + qMy_, qY_) * (1. - smoothstep(qTl_ + .1, qTl_ + .3 + qMy_, qY_));
        qc_ *= 1. + .1 * qSalt_ * smoothstep(.4, .7, n21(vec2(qU_ * .35, 5.3)));
        float qGr_ = mix(.3, smoothstep(.55, .85, n21(vec2(qU_ * 1.8, qY_ * .14) + 21.)), qFn_) * smoothstep(qTl_ + .2, qTl_ + .9, qY_);
        qc_ *= 1. - .16 * qGr_;
        // mooring recesses: at most one per 17 m cell per face, irregular spacing (hashed presence / offset / kind)
        float qCi_ = floor(qU_ / 17.);
        vec2 qH_ = vec2(qCi_, sign(vAL.x) * 3. + qNq_ * 7.);
        float qOn_ = step(.42, h21(qH_ + .7)), qLad_ = step(.8, h21(qH_ + 5.3));
        vec2 qp_ = vec2(qU_ - (qCi_ + .15 + .7 * h21(qH_ + 2.9)) * 17., qY_), qa_ = vec2(qMu_, qMy_) * .75 + 1e-3;
        float qRf_ = 1. - smoothstep(.25, .7, max(qMu_, qMy_));
        // ring niche .76 x .62 m, 1.25 .. 1.87 m above the harbour line; ladder slot .9 m wide from under the water up under the coping
        vec2 qLo_ = mix(vec2(-.38, 1.25), vec2(-.45, -.6), qLad_), qHi_ = mix(vec2(.38, 1.87), vec2(.45, 2.4), qLad_);
        float qR_ = sfRect(qp_, qLo_, qHi_, qa_) * qOn_;
        float qHead_ = sfRect(qp_, vec2(qLo_.x, qHi_.y - .14), qHi_, qa_) * qOn_;
        float qSill_ = sfRect(qp_, vec2(qLo_.x - .04, qLo_.y - .05), vec2(qHi_.x + .04, qLo_.y), qa_) * qOn_ * (1. - qLad_);
        float qJamb_ = sfRect(qp_, vec2(qHi_.x - .08, qLo_.y), qHi_, qa_) * qOn_;
        qc_ *= 1. - .5 * qR_;
        qc_ *= 1. - .35 * qHead_;
        qc_ *= 1. + .14 * qSill_ + .1 * qJamb_ * (1. - qHead_);
        float qRing_ = (1. - smoothstep(.028, .028 + max(qMu_, qMy_), abs(length(qp_ - vec2(0., 1.47)) - .16))) * (1. - qLad_);
        float qRung_ = (1. - smoothstep(.025, .025 + qMy_, abs(fract(qY_ / .3) - .5) * .3)) * step(abs(qp_.x), .32) * qLad_;
        qc_ = mix(qc_, vec3(.28, .25, .22), max(qRing_, qRung_) * qR_ * qRf_ * .85);
        diffuseColor.rgb *= qc_;
      }
      // Opera podium (group-local box): coping + drip shadow, granite courses tied to the coping that stay legible at distance
      // (pixel-width filtered joints, per-course tone), plinth, rain streaks, ground-contact occlusion, wet band, top-side contact AO.
      // Derivatives are taken before the branch (uniform control flow).
      // FX52-SHELL-VIEW: the podium is turned with the Opera slot, so position and wall normal go into the slot frame first
      vec2 pq_ = ${POD.r} * (vAL.xz - ${POD.c}), pn_ = ${POD.r} * an_.xz;
      float py_ = vAL.y, dT_ = ${POD.top} - py_, my_ = fwidth(py_) + 1e-4;
      float pu_ = abs(pn_.x) > abs(pn_.y) ? pq_.y : pq_.x, mx_ = fwidth(pu_) + 1e-4;
      float pe_ = min(${POD.hx} - abs(pq_.x), ${POD.hz} - abs(pq_.y)), me_ = fwidth(pe_) + 1e-4;
      if (abs(pq_.x) < ${POD.hx} + .05 && abs(pq_.y) < ${POD.hz} + .05 && dT_ > -.05) {
        if (abs(an_.y) < .6) {
          float cop_ = 1. - smoothstep(.5 - my_ * .5, .5 + my_ * .5, dT_);
          float bw_ = mix(1.5, 1.2, cop_);
          float cy_ = (dT_ - .62) / .62, ci_ = floor(cy_), fy_ = fract(cy_);
          float cu_ = pu_ / bw_ + (.5 * mod(ci_, 2.) + .3 * h21(vec2(ci_, 5.))) * (1. - cop_);
          float bi_ = floor(cu_), fx_ = fract(cu_);
          float dy_ = min(fy_, 1. - fy_) * .62, dx_ = min(fx_, 1. - fx_) * bw_;
          float jh_ = (1. - smoothstep(.012, .012 + my_ * 1.3, dy_)) * (1. - smoothstep(.16, .32, my_)) * (1. - cop_);
          float jv_ = (1. - smoothstep(.01, .01 + mx_ * 1.3, dx_)) * (1. - smoothstep(.08, .2, mx_));
          float bk_ = 1. - smoothstep(.06, .22, max(mx_, my_));
          float tone_ = mix(1., .88 + .2 * h21(vec2(bi_, ci_) + 7.3), bk_) * mix(1., .94 + .1 * h21(vec2(ci_, 2.7)), 1. - smoothstep(.25, .6, my_));
          tone_ *= 1. - .1 * (1. - smoothstep(0., .1, fy_ * .62)) * bk_ * (1. - cop_); // recessed bed joint shades the block top
          vec3 pc_ = ab_ * tone_ * (1. - .4 * max(jh_, jv_ * .85));
          pc_ *= mix(1., 1.07, cop_);
          pc_ *= 1. - .32 * smoothstep(.5 - my_, .5 + my_, dT_) * (1. - smoothstep(.64 - my_, .64 + my_, dT_)); // coping drip shadow
          float pl_ = 1. - smoothstep(1.7 - my_, 1.7 + my_, py_);
          pc_ *= mix(vec3(1.), vec3(.84, .83, .82), pl_);
          pc_ *= 1. + .1 * (1. - smoothstep(0., .03 + my_, abs(py_ - 1.7))); // lit plinth chamfer
          pc_ *= 1. - .2 * smoothstep(.5, .85, n21(vec2(pu_ * 1.7, py_ * .07 + 3.))) * (1. - smoothstep(.7, 3.4, dT_)) * (1. - cop_);
          pc_ *= .93 + .12 * n21(vec2(pu_ * .12, py_ * .25) + 1.3);
          pc_ *= 1. - .38 * (1. - smoothstep(0., 1.9, py_ - .45)); // ground contact
          float tw_ = 1. - smoothstep(${(SEA_H + .4).toFixed(2)}, ${(SEA_H + 1.6).toFixed(2)}, py_ + .35 * (n21(vec2(pu_ * 1.3, 0.)) - .5));
          diffuseColor.rgb = mix(pc_, pc_ * vec3(.44, .47, .41), tw_);
        } else if (an_.y > .6) {
          float rim_ = 1. - smoothstep(.55 - me_, .55 + me_, pe_);
          diffuseColor.rgb *= mix(1., 1.06, rim_) * (1. - .3 * (1. - smoothstep(.012, .012 + me_ * 1.3, abs(pe_ - .55))) * (1. - smoothstep(.15, .35, me_)));
          vec2 bq_ = abs(pq_) - vec2(${(OPERA.width / 2).toFixed(2)}, ${(OPERA.length / 2).toFixed(2)});
          float sd_ = length(max(bq_, 0.)) + min(max(bq_.x, bq_.y), 0.);
          diffuseColor.rgb *= 1. - .2 * (1. - smoothstep(0., 1.6, max(sd_, 0.))); // building contact on the podium deck
        }
      }`)
  }
  return m
}

/**
 * Painted bridge steel (instanced G.box members, still one draw). The plain metallic material had no environment to reflect, so the
 * backlit trusses / girders rendered as black cut-outs. Added on the same material:
 *   relief   rivet rows along every wide face, splice cover plates with their own rivets every 6 m on long members, seam grooves and
 *            rolled corners, as a screen-space bump from metric face coords (faded out before it can alias);
 *   paint    faint mottling and rain streaks (group-local, so a moving origin does not swim);
 *   sky      Fresnel sky reflection + soft sky fill (skipped if the scene supplies an envMap);
 *   air      aerial perspective toward the horizon colour with distance.
 *   depth    FX52-ARCH-DEPTH: on the approach (t18-22) both arch trusses and the bracing between them shaded to one flat grey. Inside
 *            the arch span only (group-local gate, so railings / bollards / approach spans are untouched) the paint grades across the
 *            span depth: the camera-side truss plane (z BZ + TRUSS_Z) a deeper blue steel, the far plane (BZ - TRUSS_Z) lighter and
 *            cooler with a little extra air, the bracing grading between them. Sun-facing member edges pick up a restrained warm line.
 *            Both fade out at close range (under 20 m), so the pass under the deck keeps the plain paint. Same instanced draw.
 */
function steelMaterial() {
  const m = new THREE.MeshStandardMaterial({ roughness: .55, metalness: .45 })
  m.customProgramCacheKey = () => 'syd-steel2'
  m.onBeforeCompile = sh => {
    sh.uniforms.uTop = skyUniforms.uTop
    sh.uniforms.uHorizon = skyUniforms.uHorizon
    sh.uniforms.uSun = skyUniforms.uSun
    sh.uniforms.uSunColor = skyUniforms.uSunColor
    const vary = 'varying vec3 vSL; varying vec3 vSN; varying vec3 vSS; varying vec3 vSG; varying vec3 vSW;\n'
    sh.vertexShader = vary + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      #ifdef USE_INSTANCING
        mat4 sim_ = instanceMatrix;
      #else
        mat4 sim_ = mat4(1.);
      #endif
      vSS = vec3(length(sim_[0].xyz), length(sim_[1].xyz), length(sim_[2].xyz));
      vSL = position * vSS; vSN = normal;
      vSG = (sim_ * vec4(position, 1.)).xyz;
      vSW = (modelMatrix * vec4(vSG, 1.)).xyz;`)
    sh.fragmentShader = vary + 'uniform vec3 uTop, uHorizon, uSun, uSunColor;\n' + NOISE + SKY_SUN_GLSL + sh.fragmentShader
      .replace('#include <color_fragment>', /* glsl */ `#include <color_fragment>
      // face coords in metres: x along the member (longer in-face extent), y across the face
      vec3 sa_ = abs(vSN);
      float fxN_ = step(.5, sa_.x), fyN_ = step(.5, sa_.y);
      vec2 fp_ = mix(mix(vSL.xy, vSL.xz, fyN_), vSL.yz, fxN_);
      vec2 fs_ = mix(mix(vSS.xy, vSS.xz, fyN_), vSS.yz, fxN_);
      float swp_ = step(fs_.x, fs_.y);
      fp_ = mix(fp_, fp_.yx, swp_); fs_ = mix(fs_, fs_.yx, swp_);
      vec2 aw_ = fwidth(fp_) + 1e-4;
      float sfar_ = smoothstep(.025, .08, max(aw_.x, aw_.y));
      float ed_ = fs_.y * .5 - abs(fp_.y);
      // rivet lines .14 m in from both long edges at .3 m pitch (faces wider than .6 m)
      float rd_ = length(vec2((fract(fp_.x / .3) - .5) * .3, ed_ - .14)) + 9. * (1. - step(.6, fs_.y));
      // splice cover plates (.5 m wide, seam at the centre) every 6 m on members longer than 8 m, two rivet columns each
      float lg_ = step(8., fs_.x), jx_ = abs(fract(fp_.x / 6. + .5) - .5) * 6.;
      float cp_ = (1. - smoothstep(.25, .25 + aw_.x, jx_)) * lg_;
      float sj_ = (1. - smoothstep(.012, .012 + aw_.x, jx_)) * lg_;
      float cr_ = length(vec2(jx_ - .14, (fract(fp_.y / .22) - .5) * .22)) + 9. * (1. - lg_) + 9. * step(ed_, .06);
      float rr_ = min(rd_, cr_) / .038;
      float rv_ = sqrt(max(1. - rr_ * rr_, 0.));
      float stH_ = (.022 * rv_ + .01 * cp_ - .012 * sj_ - .012 * (1. - smoothstep(0., .07, ed_))) * (1. - sfar_);
      float near_ = 1. - sfar_;
      diffuseColor.rgb *= (1. - .4 * sj_ * near_) * (1. + .08 * rv_ * near_) * (1. - .16 * (1. - smoothstep(0., .07 + aw_.y, ed_)));
      diffuseColor.rgb *= .9 + .16 * n21(vSG.xz * .35 + vSG.y * .2);
      diffuseColor.rgb *= 1. - .1 * smoothstep(.55, .85, n21(vec2((vSG.x + vSG.z) * 1.3, vSG.y * .08)));
      // BRIDGE-UNDER: dark underside occlusion of the deck framing (group-local gate: under the deck slab soffit, y ≤ ${(DECK - 1).toFixed(1)},
      // between the deck edges, along the whole deck). Deeper toward the deck centre line and up into the recesses between the girders,
      // light at the outer edge-girder faces, so the soffit reads as a shadowed, framed underside instead of a thin lit plate.
      float duo_ = (1. - smoothstep(${(DECK_X - 4).toFixed(1)}, ${DECK_X.toFixed(1)}, abs(vSG.x)))
        * (1. - smoothstep(${(DECK - .99).toFixed(2)}, ${(DECK - .9).toFixed(2)}, vSG.y)) * step(${(DECK - 3).toFixed(1)}, vSG.y)
        * (1. - step(${(TRUSS_Z + 1.6).toFixed(1)}, abs(vSG.z - (${BZ.toFixed(1)}))));
      duo_ *= mix(.08, .55, smoothstep(0., 6., ${(TRUSS_Z + 1.5).toFixed(1)} - abs(vSG.z - (${BZ.toFixed(1)}))))
        * mix(.6, 1., smoothstep(${(DECK - 2.6).toFixed(1)}, ${(DECK - 1).toFixed(1)}, vSG.y));
      diffuseColor.rgb *= 1. - duo_;
      // FX52-ARCH-DEPTH: arch-span gate (group-local) x close-range fade; adT_ = 1 on the camera-side truss plane, 0 on the far one
      float adM_ = (1. - smoothstep(${(ARCH_L + 2).toFixed(1)}, ${(PYLON_X - 4).toFixed(1)}, abs(vSG.x)))
        * (1. - smoothstep(${(TRUSS_Z + 2).toFixed(1)}, ${(TRUSS_Z + 4).toFixed(1)}, abs(vSG.z - (${BZ.toFixed(1)}))))
        * smoothstep(20., 60., length(vSW - cameraPosition));
      float adT_ = smoothstep(-.8, .8, clamp((vSG.z - (${BZ.toFixed(1)})) / ${TRUSS_Z.toFixed(1)}, -1., 1.));
      // tonal separation: the real bridge is neutral grey; the far plane only goes slightly lighter and cooler
      diffuseColor.rgb *= mix(vec3(1.), mix(vec3(1.02, 1.05, 1.1) * 1.08, vec3(1.02, 1., .96), adT_), adM_);
      // long-edge band for the sun line: at least 1.5 px wide, weight scaled down as it widens so the light stays steady with distance
      float adB_ = max(.14, aw_.y * 1.5);
      float adE_ = (1. - smoothstep(0., adB_, ed_)) * min(.14 / adB_, 1.);`)
      .replace('#include <normal_fragment_maps>', /* glsl */ `#include <normal_fragment_maps>
      {
        vec3 sx_ = dFdx(-vViewPosition), sy_ = dFdy(-vViewPosition);
        vec2 dh_ = vec2(dFdx(stH_), dFdy(stH_));
        vec3 r1_ = cross(sy_, normal), r2_ = cross(normal, sx_);
        float det_ = dot(sx_, r1_);
        vec3 gr_ = sign(det_) * (dh_.x * r1_ + dh_.y * r2_);
        if (abs(det_) > 1e-12) normal = normalize(abs(det_) * normal - gr_);
      }`)
      .replace('#include <emissivemap_fragment>', /* glsl */ `#include <emissivemap_fragment>
      #ifndef USE_ENVMAP
      {
        vec3 nw_ = normalize((vec4(normal, 0.) * viewMatrix).xyz);
        vec3 v_ = normalize(cameraPosition - vSW);
        float nv_ = clamp(dot(nw_, v_), 0., 1.);
        vec3 rf_ = reflect(-v_, nw_);
        vec3 sky_ = mix(uHorizon, uTop, smoothstep(0., .55, rf_.y)) * mix(.3, 1., smoothstep(-.3, .05, rf_.y));
        vec3 f0_ = mix(vec3(.04), diffuseColor.rgb, metalnessFactor);
        vec3 fr_ = f0_ + (max(vec3(1. - roughnessFactor), f0_) - f0_) * pow(1. - nv_, 5.);
        totalEmissiveRadiance += sky_ * fr_ * (1. - .5 * roughnessFactor) * (1. - duo_) // BRIDGE-UNDER: soffit sees little sky
          + diffuseColor.rgb * (1. - metalnessFactor) * mix(uHorizon * .9, uTop, nw_.y * .5 + .5) * .75; // sky / harbour fill: shaded members read grey, not navy
      }
      #endif
      // FX52-ARCH-DEPTH: restrained warm sun line along the edges of sun-facing member faces (arch span only)
      {
        vec3 adN_ = normalize((vec4(normal, 0.) * viewMatrix).xyz);
        float adL_ = max(dot(adN_, skySunDir(uSun, uHorizon)), 0.);
        totalEmissiveRadiance += skySunTint(uSunColor, uHorizon) * (adE_ * adM_ * adL_ * sqrt(adL_) * .2);
      }`)
      .replace('#include <tonemapping_fragment>', /* glsl */ `
      gl_FragColor.rgb = mix(gl_FragColor.rgb, mix(uHorizon, uTop, .15), clamp(smoothstep(40., 900., length(vSW - cameraPosition)) * .42, 0., .42));
      // FX52-ARCH-DEPTH: a little extra air on the far truss plane, so it sits behind the near one
      gl_FragColor.rgb = mix(gl_FragColor.rgb, mix(uHorizon, uTop, .45), .14 * adM_ * (1. - adT_));
      #include <tonemapping_fragment>`)
  }
  return m
}

/** Cast-iron lace: balustrade (0) or frieze (1), white on transparent, tinted by the instance colour. */
function laceMaterial(kind: 0 | 1) {
  const cv = document.createElement('canvas')
  cv.width = 128; cv.height = kind ? 48 : 128
  const g = cv.getContext('2d')!
  g.strokeStyle = g.fillStyle = '#fff'
  g.lineWidth = 3
  const ring = (x: number, y: number, r: number) => { g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.stroke() }
  if (kind === 0) {
    g.fillRect(0, 0, 128, 9); g.fillRect(0, 118, 128, 10)
    for (let i = 0; i < 4; i++) { const x = 16 + i * 32; g.beginPath(); g.moveTo(x, 9); g.lineTo(x, 118); g.stroke() }
    for (let i = 0; i <= 4; i++) {
      const x = i * 32
      ring(x, 64, 13); ring(x, 64, 5)
      for (const s of [-1, 1]) { g.beginPath(); g.arc(x + 8 * s, 34, 9, 0, Math.PI * 2); g.stroke(); g.beginPath(); g.arc(x + 8 * s, 94, 9, 0, Math.PI * 2); g.stroke() }
      g.beginPath(); g.moveTo(x - 16, 64); g.lineTo(x + 16, 64); g.stroke()
    }
  } else {
    g.fillRect(0, 0, 128, 7)
    for (let i = 0; i < 4; i++) {
      const x = 16 + i * 32
      g.beginPath(); g.arc(x, 7, 16, 0, Math.PI); g.stroke()
      ring(x, 30, 6)
      g.beginPath(); g.moveTo(x - 16, 7); g.quadraticCurveTo(x - 12, 40, x - 16, 46); g.stroke()
    }
  }
  const tex = new THREE.CanvasTexture(cv)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.wrapS = THREE.RepeatWrapping
  tex.repeat.set(5, 1)
  tex.anisotropy = 4
  return new THREE.MeshStandardMaterial({ map: tex, alphaTest: .5, side: THREE.DoubleSide, roughness: .55, metalness: .25 })
}

/* ------------------------------------------------------------------ shared unit geometry */
/** Gable roof prism: ridge along X at y 1, eaves at y 0, z 0 (front) .. -1 (back); flat normals (gables ±X, soffit -Y). */
function roofGeometry() {
  const A = [-.5, 0, 0], B = [.5, 0, 0], R1 = [-.5, 1, -.5], R2 = [.5, 1, -.5], C = [-.5, 0, -1], D = [.5, 0, -1]
  const tris = [A, B, R2, A, R2, R1, D, C, R1, D, R1, R2, A, R1, C, B, D, R2, A, C, D, A, D, B]
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(tris.flat(), 3))
  g.computeVertexNormals()
  return g
}
/** Unit palm frond along +X (length 1): rachis rises then arcs down to the tip, leaflets fold down either side (V section), tapered at both ends.
 *  Built once (static instanced geometry); top faces wound +Y, drawn double-sided.
 *  aFr = (s along, v across: 0 spine .. ±1 edge, half-width hw) feeds the leaflet / rachis shading in frondMaterials (FROND_FRAG). */
function frondGeometry() {
  const N = 10, pos: number[] = [], fr: number[] = [], idx: number[] = []
  for (let i = 0; i <= N; i++) {
    const s = i / N, y = .5 * s - .85 * s * s, hw = .2 * s ** .4 * (1 - s) ** .7
    pos.push(s, y, 0, s - .04 * hw, y - .6 * hw, hw, s - .04 * hw, y - .6 * hw, -hw) // spine, left, right
    fr.push(s, 0, hw, s, 1, hw, s, -1, hw)
  }
  for (let i = 0; i < N; i++) {
    const S0 = i * 3, S1 = S0 + 3
    idx.push(S0, S0 + 1, S1 + 1, S0, S1 + 1, S1) // left: (L - S) × (L' - S) has +Y
    idx.push(S0, S1, S1 + 2, S0, S1 + 2, S0 + 2) // right (mirrored)
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('aFr', new THREE.Float32BufferAttribute(fr, 3))
  g.setIndex(idx)
  g.computeVertexNormals()
  return g
}
/** Main-camera world position for the frond close-range fade: the shadow pass cannot use cameraPosition (that is the light), so both
 *  passes read this and the leaflet gaps in the shadow open / close exactly with the ones on screen. Updated in SydneyFilm's frame hook. */
const FROND_EYE = { value: new THREE.Vector3(0, 1e5, 0) }
const FROND_VERT_PARS = 'attribute vec3 aFr; uniform vec3 uFrEye; varying vec3 vFr; varying float vFrD; varying float vFrS;\n'
const FROND_VERT = /* glsl */ `#include <begin_vertex>
  vFr = aFr;
  vec4 frw_ = vec4(transformed, 1.); float frs_ = 1.;
  #ifdef USE_INSTANCING
    frw_ = instanceMatrix * frw_; frs_ = length(instanceMatrix[0].xyz);
  #endif
  frw_ = modelMatrix * frw_;
  vFrD = length(frw_.xyz - uFrEye); vFrS = frs_ * length(modelMatrix[0].xyz);`
/** Shared by the colour pass and the shadow (depth / distance) passes, so coverage is identical in both. */
const FROND_FRAG = /* glsl */ `
uniform vec3 uFrEye; varying vec3 vFr; varying float vFrD; varying float vFrS;
float frH(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
// close-range weight from the main camera: leaflet gaps open inside ~26 m and close to the solid (averaged) ribbon by ~55 m
float frNear(){ return 1. - smoothstep(26., 55., vFrD); }
// rachis half-width (unit frond), tapering toward the tip
float frRibW(){ return .009 * (1. - .6 * vFr.x); }
// leaflets: ~36 per side per frond, swept toward the tip, staggered between sides, lengths jittered; ph = pitch coordinate,
// d = distance from the leaflet centre line (0 .. .5 of the pitch), w = leaflet half-width tapering from the joined base to a point
void frLeaf(out float ph, out float d, out float w){
  float av = abs(vFr.y), sd = vFr.y < 0. ? 1. : 0.;
  ph = vFr.x * 36. - av * 2.6 + .5 * sd;
  d = abs(fract(ph) - .5);
  float len = .8 + .2 * frH(vec2(floor(ph), sd + 3.));
  w = .5 * pow(1. - smoothstep(.1, 1., av / len), .75);
  w *= smoothstep(.05, .14, vFr.x); // bare petiole near the crown
}
bool frCut(){
  float ph, d, w; frLeaf(ph, d, w);
  float k = frNear();
  return k > 0. && d > mix(.52, w, k) && abs(vFr.y) * vFr.z > frRibW() * 1.3;
}
`
/** Frond colour material + matching shadow casters (one instanced draw, the shadow pass uses the casters through the mesh). */
function frondMaterials() {
  const hook = (sh: Parameters<THREE.Material['onBeforeCompile']>[0], full: boolean) => {
    sh.uniforms.uFrEye = FROND_EYE
    sh.vertexShader = FROND_VERT_PARS + sh.vertexShader.replace('#include <begin_vertex>', FROND_VERT)
    let f = FROND_FRAG + sh.fragmentShader.replace('#include <alphatest_fragment>', '#include <alphatest_fragment>\nif (frCut()) discard;')
    if (full) f = f
      .replace('#include <color_fragment>', /* glsl */ `#include <color_fragment>
      float frPh_, frD_, frW_; frLeaf(frPh_, frD_, frW_);
      float frK_ = frNear();
      // leaflet relief: lighter midrib crease, edges darkening toward the gaps; filtered out before the pitch can alias
      float frPf_ = frK_ * (1. - smoothstep(.25, .6, fwidth(frPh_)));
      float frE_ = clamp(frD_ / max(frW_, 1e-3), 0., 1.);
      diffuseColor.rgb *= 1. - frPf_ * (.16 * smoothstep(.45, 1., frE_) - .07 * (1. - smoothstep(0., .2, frE_)));
      // central rachis: paler, waxier, rounded (bump below); only where it is resolved (≥ ~1 px) and close
      float frDm_ = abs(vFr.y) * vFr.z, frRw_ = frRibW(), frAw_ = fwidth(frDm_) + 1e-6;
      float frRf_ = frK_ * (1. - smoothstep(.35, 1., frAw_ / frRw_));
      float frRib_ = (1. - smoothstep(frRw_ - frAw_, frRw_ + frAw_, frDm_)) * frRf_;
      diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.35, 1.3, .8) + vec3(.012, .012, 0.), frRib_);
      float frQ_ = frDm_ / frRw_;
      float frHt_ = frRw_ * vFrS * .7 * sqrt(max(1. - frQ_ * frQ_, 0.)) * frRf_;`)
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, .42, frRib_);')
      .replace('#include <normal_fragment_maps>', /* glsl */ `#include <normal_fragment_maps>
      {
        vec3 sx_ = dFdx(-vViewPosition), sy_ = dFdy(-vViewPosition);
        vec2 dh_ = vec2(dFdx(frHt_), dFdy(frHt_));
        vec3 r1_ = cross(sy_, normal), r2_ = cross(normal, sx_);
        float det_ = dot(sx_, r1_) * faceDirection;
        vec3 gr_ = sign(det_) * (dh_.x * r1_ + dh_.y * r2_);
        if (abs(det_) > 1e-12) normal = normalize(abs(det_) * normal - gr_);
      }`)
    sh.fragmentShader = f
  }
  const frond = new THREE.MeshStandardMaterial({ roughness: .7, side: THREE.DoubleSide })
  frond.customProgramCacheKey = () => 'syd-frond'
  frond.onBeforeCompile = sh => hook(sh, true)
  const frondDepth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide })
  frondDepth.customProgramCacheKey = () => 'syd-frond-depth'
  frondDepth.onBeforeCompile = sh => hook(sh, false)
  const frondDist = new THREE.MeshDistanceMaterial({ side: THREE.DoubleSide })
  frondDist.customProgramCacheKey = () => 'syd-frond-dist'
  frondDist.onBeforeCompile = sh => hook(sh, false)
  return { frond, frondDepth, frondDist }
}
const G = {
  frond: frondGeometry(),
  body: new THREE.BoxGeometry(1, 1, 1).translate(0, .5, -.5), // front facade at z 0, base at y 0 (BODY_FRAG contract)
  slab: new THREE.BoxGeometry(1, 1, 1).translate(0, .5, .5), // verandah / awning: projects forward from the facade
  box: new THREE.BoxGeometry(1, 1, 1), // centred: seg(), posts, stone, steel
  lace: new THREE.PlaneGeometry(1, 1).translate(0, .5, 0),
  roof: roofGeometry(),
  shell: new THREE.SphereGeometry(1, 20, 10, 0, Math.PI, 0, Math.PI / 2), // quarter dome, open toward -Z
}

/* ------------------------------------------------------------------ placement helpers */
type Frame = { x: number; y: number; z: number; yaw: number }
type Rand = () => number
const _rx = new THREE.Matrix4(), _sv = new THREE.Vector3()
/** Matrix for a part given in a house frame (yaw first, then an optional pitch about the house's own X). */
function at(f: Frame, lx: number, ly: number, lz: number, sx: number, sy: number, sz: number, rx = 0) {
  const c = Math.cos(f.yaw), s = Math.sin(f.yaw)
  const m = new THREE.Matrix4().makeRotationY(f.yaw)
  if (rx) m.multiply(_rx.makeRotationX(rx))
  m.scale(_sv.set(sx, sy, sz))
  return m.setPosition(f.x + lx * c + lz * s, f.y + ly, f.z - lx * s + lz * c)
}
const _bd = new THREE.Vector3(), _bu = new THREE.Vector3(), _bs = new THREE.Vector3()
/** Unit G.box stretched from a to b: `w` across (always horizontal), `h` up (kept upright on slopes). */
function beam(ax: number, ay: number, az: number, bx: number, by: number, bz: number, w: number, h: number) {
  _bd.set(bx - ax, by - ay, bz - az)
  const L = _bd.length()
  _bd.divideScalar(L)
  _bs.set(-_bd.z, 0, _bd.x).normalize()
  _bu.crossVectors(_bs, _bd)
  return new THREE.Matrix4().makeBasis(_bd.multiplyScalar(L), _bu.multiplyScalar(h), _bs.multiplyScalar(w)).setPosition((ax + bx) / 2, (ay + by) / 2, (az + bz) / 2)
}
const local = (f: Frame, lx: number, lz: number) => { const c = Math.cos(f.yaw), s = Math.sin(f.yaw); return [f.x + lx * c + lz * s, f.z - lx * s + lz * c] as const }
const col = (h: string) => new THREE.Color(h)
const pick = (r: Rand, a: string[]) => col(a[Math.floor(r() * a.length)])
/** North-shore ground (beyond the terrain mesh): the same hill profile, never below the seawall top. */
const NH = (x: number, z: number) => Math.max(hill(x, z), 0)
/** Far-north ground: low rolling bush knolls from z -620 (clear of GlebeHome and the shore rows), then the ridge (0 until z -680)
 *  that closes the skyline instead of leaving a gap past the ground edge. */
const NG = (x: number, z: number) => NH(x, z)
  + sm(-620, -760, z) * (2 + 11 * fbm(x * .0085 + 1.3, z * .0085 + .4))
  + sm(-680, -1100, z) * (16 + 40 * fbm(x * .0032 + 3.1, z * .0032 + 1.7))
/**
 * North ground with the river: the knolls / far ridge fall away into a valley toward each bank (full height 230 m out), so nothing
 * closes the channel's forward view; channel bed, quay land and GlebeHome sink exactly as field() does (identical where both meshes
 * overlap, z -506 .. -512).
 */
function NGR(x: number, z: number) {
  const nh = NH(x, z), land = Math.max(nh + (NG(x, z) - nh) * sm(12, 230, Math.abs(x) - riverHW(z)), .6), w = harbourWater(x, z)
  return glebeSink(x, z, w <= 0 ? land : land + (SEA_H - 5.5 - land) * sm(0, 2.4, w))
}
/** North-ground vertex grid (shared by the mesh and by anything seated on it); runs out to the river's horizon end. */
let NGRID: { xs: number[]; zs: number[]; h: Float32Array } | null = null
function northGrid() {
  if (NGRID) return NGRID
  const xs = axis(-1400, 1400, x => { const a = Math.abs(x); return a < 340 ? 6 : a <= 700 ? 12 : 28 })
  const zs = axis(506, -RIVER.end, v => (v < 700 ? 8 : v < 1000 ? 16 : 40)).map(v => -v)
  const h = new Float32Array(xs.length * zs.length)
  zs.forEach((z, j) => xs.forEach((x, i) => { h[j * xs.length + i] = NGR(x, z) }))
  return (NGRID = { xs, zs, h })
}
/** Height of the rendered north-ground triangles (not the analytic NG): on the coarse far grid (up to 28 × 40 m) the mesh chord sits
 *  metres below NG's knoll / ridge crests, which left trees seated on NG hovering over the drawn ground. Same diagonal as northGround. */
function northMeshY(x: number, z: number) {
  const { xs, zs, h } = northGrid(), nx = xs.length
  if (x <= xs[0] || x >= xs[nx - 1] || z >= zs[0] || z <= zs[zs.length - 1]) return NGR(x, z)
  let i = 0, j = 0
  while (xs[i + 1] <= x) i++
  while (zs[j + 1] >= z) j++
  const u = (x - xs[i]) / (xs[i + 1] - xs[i]), v = (zs[j] - z) / (zs[j] - zs[j + 1])
  const a = h[j * nx + i], b = h[j * nx + i + 1], c = h[(j + 1) * nx + i], d = h[(j + 1) * nx + i + 1]
  return u + v <= 1 ? a + (b - a) * u + (c - a) * v : d + (c - d) * (1 - u) + (b - d) * (1 - v)
}
/** Lowest ground under a trunk footprint (centre + 4 points at 0.7 m), so the downhill side of the root never shows a gap. */
const seatY = (gy: (x: number, z: number) => number, x: number, z: number) =>
  Math.min(gy(x, z), gy(x + .7, z), gy(x - .7, z), gy(x, z + .7), gy(x, z - .7))

const BODY_C = ['#d9ccb0', '#cfc0a0', '#e6dfd0', '#bfae8c', '#c8c1ad', '#c9a488', '#b5b0a4', '#8a4a35', '#7c3f2c', '#94563d'] // owner 12/18: sandstone / cream render / face brick (the pastel green, pink and blue walls read as a painting)
const SHOP_C = ['#e6dcc6', '#d9c7a5', '#c4a27e', '#efe7d6', '#8a4a35', '#b7c1b8']
const FLAT_C = ['#e9dfc8', '#dccfb2', '#f0ece2', '#8c4c36', '#9a5a40', '#c9b48e']
const ROOF_C = ['#84391f', '#8e4225', '#74321b', '#84391f', '#343b47', '#8a4026', '#7a3822', '#3f4b3f'] // owner 12/18: weathered terracotta / zinc instead of salmon and white (read as painted)
const VER_C = ['#3f5248', '#6e2a24', '#2d3a4a', '#e0dcd0']
const GREENS = ['#4f6b35', '#56733a', '#3d5a2a', '#62763f', '#4a6238']
const TRIM = col('#ece8de'), LACE_W = col('#f0eee8'), LACE_B = col('#24282a'), CHIMNEY = col('#8a4a35'), CHIMNEY_CAP = col('#9c8f7c'), FLUE = col('#1b1916'), WHITE = col('#ffffff')
const PINE_BARK = col('#6b5847'), PINE_GREEN = col('#3f5a33')

/* ------------------------------------------------------------------ town: houses, shops, flats, trees */
const townLists = () => ({
  body: [] as InstItem[], shop: [] as InstItem[], flat: [] as InstItem[], roof: [] as InstItem[], ver: [] as InstItem[], solar: [] as InstItem[],
  lace0: [] as InstItem[], lace1: [] as InstItem[], plain: [] as InstItem[], trunk: [] as InstItem[], leaf: [] as InstItem[], pine: [] as InstItem[],
  frond: [] as InstItem[],
})
type Town = ReturnType<typeof townLists>

function house(T: Town, r: Rand, f: Frame, W: number, D: number, two: boolean, verandah: boolean, terrace: boolean) {
  const Hh = two ? 6.9 + r() * .6 : 3.5 + r() * .5
  T.body.push({ m: at(f, 0, 0, 0, W, Hh, D), c: pick(r, BODY_C) })
  const RD = D + .7, R = RD * .5 * Math.tan((22 + r() * 12) * Math.PI / 180)
  T.roof.push({ m: at(f, 0, Hh, .35, terrace ? W : W + .3, R, RD), c: pick(r, ROOF_C) })
  if (r() < .35) {
    // same two draws in the same order as before (lateral offset, then depth), so the RNG stream is unchanged
    const cx = (r() - .5) * W * .5, cz = -RD * (.4 + r() * .2), ch = R * .9 + 1, cy = Hh + R * .55
    T.plain.push({ m: at(f, cx, cy, cz, .55, ch, .8), c: CHIMNEY })
    // flight-corridor roofs only (keeps the cap instance budget): projecting masonry cap + dark flue inset on top of the stack
    if (Math.abs(f.x) < 90 && f.z < -280 && f.z > -370) {
      const top = cy + ch / 2
      T.plain.push({ m: at(f, cx, top + .03, cz, .73, .14, .98), c: CHIMNEY_CAP })
      T.plain.push({ m: at(f, cx, top + .1, cz, .34, .03, .5), c: FLUE })
    }
  }
  if (r() < .25 && W > 4.5) { // rooftop solar on the street slope
    const a = Math.atan2(R, RD / 2)
    if (Math.hypot(R, RD / 2) > 4) T.solar.push({ m: at(f, 0, Hh + R * .5 + .08, .35 - RD * .25, Math.min(Math.floor(W - 1), 6), .05, 3.4, a), c: WHITE })
  }
  if (!verandah) return
  const vd = 2.1, vc = pick(r, VER_C), lc = r() < .6 ? LACE_W : LACE_B
  // slab (G.slab, base at y) spans top .. top + ST; the upper storey stands on the lower slab's top face (3.25 + .12 = 3.37), so its
  // posts and balustrade start on the deck instead of floating 8–20 cm above it
  const ST = .12, SH = two ? 3.25 : 2.8
  for (const y0 of two ? [0, SH + ST] : [0]) {
    const top = y0 + SH
    T.ver.push({ m: at(f, 0, top, 0, W, ST, vd), c: vc })
    for (const s of [-1, 1]) T.plain.push({ m: at(f, s * (W / 2 - .12), (y0 + top) / 2, vd - .12, .11, top - y0, .11), c: TRIM })
    T.lace1.push({ m: at(f, 0, top - .42, vd - .1, W - .25, .42, 1), c: lc })
    if (y0 > 0) T.lace0.push({ m: at(f, 0, y0, vd - .1, W - .25, 1, 1), c: lc })
  }
}

type Kind = 'house' | 'shop' | 'flat'
/** Frontage along a street: starts at (x0, z0), runs along (dx, dz) for len metres; every front faces `yaw`. */
function row(T: Town, r: Rand, gy: (x: number, z: number) => number, x0: number, z0: number, dx: number, dz: number, len: number, yaw: number, kind: Kind, maxD: number) {
  let s = 0, left = 0, tW = 5, tTwo = false
  for (;;) {
    let W: number
    if (kind === 'shop') W = 6 + r() * 4
    else if (kind === 'flat') W = 13 + r() * 9
    else {
      if (left <= 0 && r() < .55) { left = 3 + Math.floor(r() * 5); tW = 4.6 + r() * 1.2; tTwo = r() < .5 }
      W = left > 0 ? tW : 8 + r() * 5
    }
    if (s + W > len) break
    const c = s + W / 2, x = x0 + dx * c, z = z0 + dz * c
    const f: Frame = { x, z, yaw, y: gy(x, z) - .08 }
    let gap = 0
    if (kind === 'shop') {
      T.shop.push({ m: at(f, 0, 0, 0, W, 7 + r() * 3.5, maxD), c: pick(r, SHOP_C) })
      T.ver.push({ m: at(f, 0, 3.75, 0, W, .15, 2.6), c: pick(r, VER_C) })
    } else if (kind === 'flat') {
      T.flat.push({ m: at(f, 0, 0, 0, W, 3.1 * (3 + Math.floor(r() * 3)) + 1.3, maxD * (.85 + r() * .15)), c: pick(r, FLAT_C) })
      gap = 2 + r() * 3
    } else if (left > 0) {
      house(T, r, f, W, maxD * (.8 + r() * .2), tTwo, true, true)
      if (--left === 0) gap = 1.5
    } else {
      const D = maxD * (.75 + r() * .25)
      house(T, r, f, W, D, r() < .3, r() < .4, false)
      gap = 1.2 + r() * 2.5
      if (gap > 2.4 && r() < .5) { const [tx, tz] = local(f, W / 2 + gap / 2, -D * (.3 + r() * .4)); plantTree(T.trunk, T.leaf, tx, tz, 5 + r() * 3, GREENS[Math.floor(r() * GREENS.length)], r() * 6, Math.min(f.y, seatY(gy, tx, tz) - .08)) }
    }
    s += W + gap
  }
}

/** Detached houses on a jittered grid where `ground` returns a height (null = skip). */
function scatter(T: Town, r: Rand, x0: number, x1: number, z0: number, z1: number, step: number, ground: (x: number, z: number) => number | null, yaw: (x: number) => number) {
  for (let z = z0; z > z1; z -= step) for (let x = x0; x < x1; x += step) {
    const px = x + (r() - .5) * step * .45, pz = z + (r() - .5) * step * .45, y = ground(px, pz)
    if (y === null) continue
    const f: Frame = { x: px, z: pz, y: y - .15, yaw: yaw(px) + (r() - .5) * .16 }
    house(T, r, f, 8 + r() * 4, 9 + r() * 4, r() < .35, r() < .3, false)
    if (r() < .45) {
      // seat on the ground under the trunk itself (house-centre height floated it on the downhill side); never raised (RNG stream unchanged)
      const [tx, tz] = local(f, (r() - .5) * 10, -14 - r() * 3), ty = ground(tx, tz)
      plantTree(T.trunk, T.leaf, tx, tz, 5 + r() * 5, GREENS[Math.floor(r() * GREENS.length)], r() * 6, Math.min(y, ty === null ? y : seatY((a, b) => ground(a, b) ?? y, tx, tz)) - .2)
    }
  }
}

/** Norfolk Island pine: straight trunk (the shared round trunk geometry in the existing trunk draw, fitted from its own bounds so it
 *  stands base-on-ground for h metres), tiered drooping whorls. Each whorl gets a small deterministic irregularity from its position
 *  (hash only, no RNG draws, so the stream is unchanged): ±5 % size and slight ovality (tiers still shrink monotonically, keeping the
 *  Norfolk cone), a yaw offset and a few degrees of tilt, so the eight tiers no longer read as identical stacked discs.
 *  BONDI-PINES: the mirrored promenade pairs read as duplicated symmetric cones at t16. Per tree (hash of its position only, no RNG
 *  draws) the whorl count (7..9), clear-bole height and tier spacing vary, and 1..3 layered lower branch tiers hang below the crown:
 *  wider, flatter, sparse and lopsided (anisotropic, shifted away from the x = 0 flight line), with gaps between them. Their inner reach
 *  is capped so no branch comes within 9 m of x = 0, keeping the view corridor down the street open. */
function pine(T: Town, x: number, y: number, z: number, h: number) {
  const t = .4 + h * .012
  const bb = treeGeometry.boundingBox ?? (treeGeometry.computeBoundingBox(), treeGeometry.boundingBox!)
  const gh = Math.max(bb.max.y - bb.min.y, 1e-3), gw = Math.max(bb.max.x - bb.min.x, bb.max.z - bb.min.z, 1e-3)
  const sy = h / gh, sw = t / gw
  T.trunk.push({ m: xf(x, y - bb.min.y * sy, z, sw, sy, sw, x * .37 + z), c: PINE_BARK })
  const jt = hash2(x * .61 + 1.7, z * .43 - 2.9), jb = hash2(z * .37 + 4.1, x * .53 + .8)
  const n = 7 + Math.min(Math.floor(jt * 3), 2), base = .3 + .07 * jb, span = .945 - base
  for (let k = 0; k < n; k++) {
    const u = k / (n - 1)
    const j0 = hash2(x + k * 7.13, z - k * 3.31), j1 = hash2(z + k * 5.77, x + k * 1.93), j2 = hash2(x - k * 2.41, z + k * 9.07)
    const s = h * (.12 - .0945 * u) * (.95 + .1 * j0), ov = 1 + .07 * (j1 - .5)
    T.pine.push({ m: xf(x, y + h * (base + span * u), z, s * ov, s * .55, s / ov, k * 1.3 + x + (j2 - .5) * .9, (j1 - .5) * .09, (j2 - .5) * .09), c: PINE_GREEN })
  }
  // layered lower branches: sparse lopsided tiers under the crown, biased outward (away from x = 0)
  const out = x < 0 ? -1 : 1, nl = 1 + Math.min(Math.floor(hash2(x * .29 - 6.3, z * .71 + 2.2) * 3), 2)
  for (let i = 0; i < nl; i++) {
    const a = hash2(x + i * 4.37 + 11.1, z - i * 6.13), b = hash2(z + i * 3.19 - 7.7, x - i * 2.83)
    const ly = h * (base - .075 * (i + 1) - .02 * a)
    if (ly < h * .1) break
    const s = h * (.118 + .012 * i) * (.85 + .3 * b), ax = 1.15 + .2 * a, az = .7 + .15 * b
    const off = s * (.2 + .2 * a), reach = s * Math.max(ax, az)
    if (Math.abs(x) + off - reach < 9) continue
    T.pine.push({ m: xf(x + out * off, y + ly, z + (b - .5) * s * .3, s * ax, s * (.3 + .08 * b), s * az, x * .53 + i * 2.1 + a * 1.7, (a - .5) * .14, (b - .5) * .14), c: PINE_GREEN })
  }
}

const PALM_BARK = col('#b5a285'), PALM_RING = col('#957f62'), PALM_BOOT = col('#5b5034'), PALM_GREENS = ['#4b6a2c', '#56753a', '#61803e', '#6b7d3c'].map(col)
/** Garden palm: tapered, gently leaning ringed trunk (stacked boxes in the plain draw) under a crown of arcing, drooping fronds (one
 *  instanced frond draw). Deterministic from the position and yaw already drawn (no RNG draws); frond tips stop 8 m short of x = 0. */
function gardenPalm(T: Town, x: number, y: number, z: number, h: number, yaw: number) {
  const lx = Math.cos(yaw), lz = Math.sin(yaw), lean = .045 * h, n = 7, V = THREE.Vector3
  const P = (t: number) => new V(x + lx * lean * t * t, y + h * t, z + lz * lean * t * t)
  for (let k = 0; k < n; k++) {
    const a = P(k / n), b = P((k + 1) / n), w = k ? .5 - .2 * k / n : .62, d = b.clone().sub(a).setLength(.06)
    T.plain.push({ m: seg(a.sub(d), b.add(d), w), c: k % 2 ? PALM_RING : PALM_BARK })
  }
  const top = P(1)
  T.plain.push({ m: seg(P(.97), top.clone().add(new V(0, .6, 0)), .5), c: PALM_BOOT }) // crown shaft / leaf boots
  const L = Math.min(3.4 + h * .12, Math.abs(x) - 10), nf = LOW ? 8 : 12
  for (let k = 0; k < nf; k++) {
    const j = hash2(x + k, z - k), up = k % 2 ? -.15 + .25 * j : .3 + .3 * j // alternate rising (young) and spreading (old) fronds
    const s = L * (.8 + .25 * j)
    T.frond.push({ m: xf(top.x, top.y + .45, top.z, s, s, s, yaw + k * 2.39996 + j * .3, 0, up), c: PALM_GREENS[Math.floor(j * 4) % 4] })
  }
}

/** Botanic garden: spreads across both sides of the flight line between Campbell Pde and the harbour (no streets or houses inside). */
const GARDEN = { x0: -142.5, x1: 142.5, z0: -295.1, z1: -363 }
const inGardenX = (x: number) => Math.abs(x) < 146
/** open lawns: no trees inside (x, z, radius) */
const LAWNS = [[-34, -318, 14], [32, -320, 16], [-104, -316, 13], [104, -316, 13], [62, -346, 11]]
const SEGS: [number, number][] =[[23, 62.5], [77.5, 142.5], [157.5, 222.5], [237.5, 320]] // between the N-S streets x = ±70, ±150, ±230
function buildTown() {
  const T = townLists(), r = rng(1149)
  const yawIn = (x: number) => (x > 0 ? -Math.PI / 2 : Math.PI / 2) // front faces the harbour / bay centre line
  const sink = townLists()
  // Campbell Pde flats beyond the garden (the inner shop rows draw into the discarded list)
  for (const sd of [-1, 1]) SEGS.forEach(([a, b], i) => row(i < 2 ? sink : T, r, H, sd * (i ? a : 8), -295, sd, 0, b - (i ? a : 8), 0, i < 2 ? 'shop' : 'flat', 13))
  // terrace / cottage blocks either side of the cross street (z -325) and along the harbour foreshore
  // the garden blocks still draw their rows (same RNG stream → every other house and tree stays put) but into a discarded list
  for (const sd of [-1, 1]) SEGS.forEach(([a, b], i) => {
    const D = i < 2 ? sink : T
    row(D, r, H, sd * a, -318, sd, 0, b - a, Math.PI, 'house', 9.5)
    row(D, r, H, sd * a, -332, sd, 0, b - a, 0, 'house', 12)
    row(D, r, H, sd * a, -359, sd, 0, b - a, Math.PI, 'house', 11)
  })
  // the street the camera follows (x = 0): fronts at |x| 7.5
  for (const sd of [-1, 1]) for (const [za, zb] of [[-309, -319], [-332, -359]] as [number, number][]) row(sink, r, H, sd * 7.5, za, 0, -1, za - zb, -sd * Math.PI / 2, 'house', 12)
  // north shore east of the river (behind the bridge); the west rows now fall on GlebeHome's slot, so they draw into the discarded list
  // (same RNG draws: everything after stays put)
  for (const sd of [-1, 1]) for (const z of [-514, -540]) row(sd < 0 ? sink : T, r, NGR, sd * 82, z, sd, 0, 240, 0, 'house', 12)
  // river past the bridge: houses facing the channel on both banks (fronts 9 m behind the quay face line, behind the quay walk + front
  // gardens), a second row further back, and harbour-frontage rows along the north quay. The left bank stays open from the bridge to
  // z -645 for the quarter turn and GlebeHome. Own RNG stream (everything above stays put).
  const rv = rng(5021)
  const bank = (x: number, z0: number, yaw: number) => row(T, rv, NGR, x, z0, 0, -1, z0 - RIVER.wide, yaw, 'house', 11)
  const bankBody0 = T.body.length, bankRoof0 = T.roof.length
  bank(RIVER.hw + 9, RIVER.z0 - 8, -Math.PI / 2)
  bank(RIVER.hw + 34, -556, -Math.PI / 2) // behind the -540 north-shore row's backs
  bank(-(RIVER.hw + 9), -645, Math.PI / 2)
  bank(-(RIVER.hw + 34), -645, Math.PI / 2)
  // owner 12/24: twice the houses behind the bridge: one more row behind each bank
  bank(RIVER.hw + 59, -580, -Math.PI / 2)
  bank(-(RIVER.hw + 59), -660, Math.PI / 2)
  // BANK-VARIETY: the small wall / roof palettes repeat identical colours along the long terrace runs on both river banks. Each bank
  // wall and roof instance gets a seeded tone (brightness) and warm / cool drift on its own RNG stream (rv and every stream above stay
  // put; placement, geometry and draw counts unchanged). Colours are linear, so the shader's material picks (brick vs render, terracotta
  // / slate / corrugated, shiny iron) are ratio / threshold tests; any variant that would flip one keeps its palette colour instead.
  {
    const rb = rng(6113), tint = new THREE.Color()
    const mean = (c: THREE.Color) => (c.r + c.g + c.b) / 3
    const brick = (c: THREE.Color) => c.r > c.g * 2.2 + .006
    const roofKind = (c: THREE.Color) => {
      const terr = c.r > c.g * 1.8 + .005
      const slate = !terr && c.b > c.r * 1.12 && c.b > c.g * 1.02 && mean(c) < .12
      return `${terr}|${slate}|${mean(c) > .3}`
    }
    const vary = (items: InstItem[], from: number, k0: number, k1: number, warm: number, same: (a: THREE.Color, b: THREE.Color) => boolean) => {
      for (let i = from; i < items.length; i++) {
        const src = items[i].c as THREE.Color
        const k = k0 + rb() * (k1 - k0), w = (rb() * 2 - 1) * warm
        const c = src.clone().multiplyScalar(k).multiply(tint.setRGB(1 + w, 1 + w * .25, 1 - w))
        items[i].c = same(src, c) ? c : src.clone()
      }
    }
    // owner 12/24: the grey corrugated river-bank roofs read as blank slabs: every one becomes terracotta tile or slate (tile courses + tone show)
    for (let i = bankRoof0; i < T.roof.length; i++) T.roof[i].c = new THREE.Color(rb() < .72 ? ROOF_C[Math.floor(rb() * 3)] : ROOF_C[4])
    vary(T.body, bankBody0, .86, 1.1, .045, (a, b) => brick(a) === brick(b))
    vary(T.roof, bankRoof0, .84, 1.12, .035, (a, b) => roofKind(a) === roofKind(b))
  }
  row(T, rv, NGR, 95, RIVER.z0 - 8, 1, 0, 227, 0, 'house', 11) // east harbour frontage (pylon plinths end at z -472.3)
  row(T, rv, NGR, -190, RIVER.z0 - 8, -1, 0, 132, 0, 'house', 11) // west harbour frontage, clear of GlebeHome (x > -185)
  /** Keep-clear test for later tree scatters: river + bank margin m, and GlebeHome with the turn into it. */
  const clearN = (x: number, z: number, m: number) => Math.abs(x) < riverHW(z) + m || (x > -200 && x < 0 && z > -655)
  // hillside suburbs: Bondi capes, both harbour slopes, the far north
  const step = LOW ? 22 : 15
  const capes = (x: number, z: number) => { const f = field(x, z); return f.urban > .5 && f.h > 2 ? f.h : null }
  const hills = (x: number, z: number) => (z < -345 && harbourWater(x, z) > -4 ? null : H(x, z))
  const rh = rng(8801)
  for (const sd of [-1, 1]) {
    const lo = (a: number, b: number) => (sd > 0 ? a : -b), hi = (a: number, b: number) => (sd > 0 ? b : -a)
    scatter(T, r, lo(165, 460), hi(165, 460), -160, -258, step, capes, () => 0)
    scatter(T, r, lo(338, 620), hi(338, 620), -292, -362, step, hills, yawIn)
    scatter(T, r, lo(342, 620), hi(342, 620), -374, -504, step, hills, yawIn)
    scatter(T, r, lo(335, 620), hi(335, 620), -518, -600, step, NGR, () => 0)
    // owner 12/24: twice the houses on the hills behind the bridge - interleaved rows on their own RNG stream (nothing else shifts)
    scatter(T, rh, lo(344, 620), hi(344, 620), -382, -500, step, hills, yawIn)
    scatter(T, rh, lo(343, 620), hi(343, 620), -526, -606, step, NGR, () => 0)
    scatter(T, rh, lo(345, 620), hi(345, 620), -606, -700, step, NGR, () => 0)
  }
  // Bondi Park: two rows of Norfolk pines along the promenade, Moreton Bay figs on the slope
  // BONDI-PINES: staggered heights, alternating along each row, offset between the two rows and opposite across x = 0, so the mirrored
  // pairs no longer match (same r() draws in the same order: the RNG stream is unchanged)
  for (const z of [-269, -276]) for (let x = 16; x < 150; x += LOW ? 22 : 15) for (const sd of [-1, 1]) {
    const px = sd * (x + (r() - .5) * 4), pz = z + (r() - .5) * 2
    const k = Math.round((x - 16) / (LOW ? 22 : 15)), tall = (k + (z < -272 ? 1 : 0) + (sd > 0 ? 1 : 0)) % 2
    pine(T, px, H(px, pz) - .2, pz, (18 + r() * 6) * (tall ? 1.1 : .88))
  }
  for (let i = 0; i < (LOW ? 8 : 16); i++) {
    const px = (r() < .5 ? -1 : 1) * (22 + r() * 120), pz = -268 - r() * 13
    plantTree(T.trunk, T.leaf, px, pz, 9 + r() * 4, '#3d5a2a', r() * 6, H(px, pz) - .2)
  }
  // street trees: the camera street (x ±6) and the cross street
  for (let z = -300; z > -362; z -= LOW ? 18 : 12) if (Math.abs(z + 325) > 8) for (const sd of [-1, 1]) plantTree(sink.trunk, sink.leaf, sd * 6, z, 6 + r() * 2, '#56733a', r() * 6, H(sd * 6, z))
  for (let x = 12; x < 320; x += LOW ? 26 : 16) if (Math.min(...[70, 150, 230].map(c => Math.abs(x - c))) > 9) for (const sd of [-1, 1]) for (const zs of [-1, 1]) {
    const px = sd * x, pz = -325 + zs * 6.2
    const L = inGardenX(px) ? sink : T
    plantTree(L.trunk, L.leaf, px, pz, 6 + r() * 2, '#56733a', r() * 6, H(px, pz))
  }
  // harbour foreshore trees (clear of the Opera House forecourt and the camera street)
  for (let x = 14; x < 320; x += LOW ? 30 : 18) for (const sd of [-1, 1]) {
    const px = sd * x
    if (px > -62 && px < -4) continue
    const th = 7 + r() * 3, rot = r() * 6 // drawn before the forecourt test so the RNG stream (and everything planted after) is unchanged
    if (px > OPERA.x - 32 && px < OPERA.x + 30) continue
    plantTree(T.trunk, T.leaf, px, -361.5, th, '#4f6b35', rot, H(px, -361.5))
  }
  // takeoff headland: wind-sheared coastal scrub, clear of the lift-off corridor
  for (let i = 0, n = LOW ? 30 : 60; i < n; i++) {
    const a = r() * Math.PI * 2, e = Math.sqrt(r()) * .82, px = Math.cos(a) * 95 * e, pz = 30 + Math.sin(a) * 150 * e
    if (Math.abs(px) < 14 || pz < -110) continue
    plantTree(T.trunk, T.leaf, px, pz, 2.5 + r() * 3.5, '#5d6e3a', r() * 6, H(px, pz) - .1)
  }
  // north background: clumped eucalypt bush behind the foreshore rows and up the far ridge (appended last: earlier RNG draws unchanged; instances only, no extra draws)
  for (let i = 0, n = LOW ? 220 : 480; i < n; i++) { // owner 12/24: twice the trees
    const px = (r() * 2 - 1) * 900, pz = -558 - r() * 420, th = 7 + r() * 7, rot = r() * 6, tint = r()
    if (clearN(px, pz, pz > -910 ? 50 : 8)) continue // river, bank rows, GlebeHome + the turn
    if (Math.abs(px) >= 325 && pz > -620) continue // hillside scatter houses
    if (fbm(px * .006 + 2.3, pz * .006) < .4 && tint > .3) continue // clumps, not an even sprinkle
    plantTree(T.trunk, T.leaf, px, pz, th, tint < .5 ? '#4a5e36' : '#5a6a44', rot, seatY(northMeshY, px, pz) - .2)
  }
  // Bondi Park seam: low coastal-grass tussocks in clumps along the sand-eaten park edge (z -266.6 .. -273) and banked at the beach
  // wall foot (z -256.6 .. -259.3, where the mesh is still the beach slope). Own RNG stream, so nothing above shifts; flattened
  // whorls in the existing pine-crown draw (no new draw calls).
  const rt = rng(262), TUSS = ['#6f7a43', '#7b7f4c', '#5f6c3a', '#858653']
  for (let i = 0, n = LOW ? 70 : 170; i < n; i++) {
    const beach = rt() < .3, px = (rt() * 2 - 1) * 144, pz = beach ? -256.6 - rt() * 2.7 : -266.6 - rt() ** 1.6 * 6.4
    const s = .3 + rt() * .45, rot = rt() * 6, tint = TUSS[Math.floor(rt() * TUSS.length)], keep = fbm(px * .05 + 7.7, pz * .05) + rt() * .25
    if (Math.abs(px) < 6 || keep < .55 || beach || true) continue // owner 12/24: no dark clumps on the Bondi sand
    T.pine.push({ m: xf(px, H(px, pz) - s * .1, pz, s, s * .7, s, rot), c: col(tint) })
  }
  // north-shore knolls seen past the bridge (t25–28): clumped tall eucalypt stands breaking the knoll crests, so the skyline reads as
  // low treed hills. Own RNG stream (nothing above shifts); instances in the existing trunk / crown draws (no new draw calls).
  const rk = rng(1150), EUC = ['#44583a', '#4f6040', '#5c6a4c', '#3e5034']
  for (let i = 0, n = LOW ? 180 : 400; i < n; i++) { // owner 12/24: twice the trees
    const px = (rk() * 2 - 1) * 560, pz = -625 - rk() ** .8 * 260, th = 9 + rk() * 7, rot = rk() * 6, tint = EUC[Math.floor(rk() * EUC.length)]
    if (fbm(px * .011 + 5.1, pz * .011 + 2.2) + rk() * .2 < .5) continue // stands with gaps, not an even sprinkle
    if (clearN(px, pz, 50)) continue // river valley floor + bank rows, GlebeHome
    plantTree(T.trunk, T.leaf, px, pz, th, tint, rot, seatY(northMeshY, px, pz) - .3)
  }
  /** True if a crown of radius cr at (x, z) would cut the view from any approach point on x = 0 to the Opera sails. */
  const sailView = (x: number, z: number, cr: number) => {
    for (let cz = -280; cz >= -362; cz -= 6) {
      const dx = OPERA.x, dz = OPERA.z - cz, L2 = dx * dx + dz * dz, rz = z - cz
      const t = (x * dx + rz * dz) / L2
      if (t <= 0 || t >= 1) continue
      if (Math.abs(x * dz - rz * dx) / Math.sqrt(L2) < (OPERA.length / 2 + 4) * t + cr) return true
    }
    return false
  }
  // botanic garden: groves of big figs and mixed trees round open lawns, a palm avenue along the flight line, and mixed shrub /
  // flower borders following the walks (own RNG streams, instances only)
  const rg = rng(2203), GG = ['#4f7236', '#648542', '#6f9148', '#587a44', '#8a9846', '#a39748']
  for (let i = 0, n = LOW ? 260 : 620; i < n; i++) {
    const px = GARDEN.x0 + 4 + rg() * (GARDEN.x1 - GARDEN.x0 - 8), pz = GARDEN.z0 - 3 - rg() * (GARDEN.z0 - GARDEN.z1 - 6)
    const far = Math.abs(px) > 48, h = (far ? 9 : 6) + rg() * (far ? 9 : 6), rot = rg() * 6, tint = GG[Math.floor(rg() * GG.length)], palm = rg() < .14
    if (fbm(px * .03 + 1.7, pz * .03 + 4.2) + rg() * .2 + (far ? .07 : 0) < .46) continue
    if (Math.abs(px) < 11 + .45 * h || gardenPath(px, pz) < 3.2) continue
    if (LAWNS.some(([x, z, q]) => Math.hypot(px - x, pz - z) < q + .2 * h)) continue
    if (inOpera(px, pz, 7, 10) || (px < 0 && h > 8 && sailView(px, pz, .4 * h))) continue
    if (palm) gardenPalm(T, px, H(px, pz) - .2, pz, h + 3, rot)
    else plantTree(T.trunk, T.leaf, px, pz, h, tint, rot, H(px, pz) - .2)
  }
  for (let z = -301, k = 0; z > -360; z -= LOW ? 15 : 9.5, k++) for (const sd of [-1, 1]) {
    const px = sd * (15 + 3 * hash2(z, sd)), pz = z + 4 * hash2(sd, z)
    if (gardenPath(px, pz) > 2.6) gardenPalm(T, px, H(px, pz) - .2, pz, 8 + 3.5 * hash2(z, k), z + sd)
  }
  const rb = rng(4107), SHRUB = ['#86a552', '#6f9345', '#a3ad62', '#5f8644'], BLOOM = ['#f3efe2', '#e58aa6', '#b9cbd0', '#f0a04a', '#e9cf5c', '#c98ad0']
  for (const path of GARDEN_PATHS) for (let i = 1; i < path.pts.length - 1; i++) for (const sd of [-1, 1]) {
    const [ax, az] = path.pts[i], [bx, bz] = path.pts[i + 1], l = Math.hypot(bx - ax, bz - az), nx = -(bz - az) / l * sd, nz = (bx - ax) / l * sd
    const bloom = BLOOM[Math.floor(fbm(ax * .09 + 3, az * .09 + sd * 5) * 9.9) % BLOOM.length], lush = fbm(ax * .05 + sd * 9, az * .05)
    for (let k = 0; k < (LOW ? 2 : 4); k++) {
      const off = path.hw + .9 + k * .95 + rb() * .5, t = rb(), px = ax + (bx - ax) * t + nx * off, pz = az + (bz - az) * t + nz * off, v = rb()
      if (lush < .36 || gardenPath(px, pz) < .7 || pz < GARDEN.z1 + 1 || pz > GARDEN.z0 - 1 || inOpera(px, pz, 5, 8)) continue
      const size = (.34 + .13 * k) * (.75 + .5 * v) // low edging in front, taller shrubs behind
      T.leaf.push({ m: xf(px, H(px, pz) + size * .7, pz, size, size * .8, size, v * 6), c: col(k < 3 && rb() < .55 ? bloom : SHRUB[Math.floor(v * 4)]) })
    }
  }
  // GARDEN-EDGE: lush, irregular tree cover along the left (west) harbour shoreline seen on the approach (t18-22): clumped shade trees
  // of mixed height / tone (a few palms) behind the foreshore walk, from the west house rows to the garden's south edge, with low
  // understorey shrubs between them. No tree stands in the sightline fan from the x = 0 approach to the Opera sails (only shrubs,
  // well under the sail foot line), and every crown stays clear of the flight line, the N-S streets, garden paths, the turned podium
  // and the walk / water. Own RNG stream, appended last (nothing above shifts); instances in the existing trunk / crown / frond draws.
  const re = rng(3307)
  for (let i = 0, n = LOW ? 70 : 150; i < n; i++) {
    const px = -14 - re() * 312, inGarden = px > GARDEN.x0
    const pz = inGarden ? -351 - re() * 11.3 : -359.6 - re() * 2.7
    const big = re() < .62, h = big ? 7 + re() * 7 : 2.4 + re() * 1.4, rot = re() * 6, tint = GG[Math.floor(re() * GG.length)], palm = re() < .12
    if (fbm(px * .045 + 8.3, pz * .045 + 1.9) + re() * .3 < .5) continue // clumps with gaps, not an even row
    if (NS.some(c => Math.abs(px - c) < 8)) continue // street ends + footpaths
    if (inGarden && gardenPath(px, pz) < 3) continue
    if (inOpera(px, pz, 8, 10) || harbourWater(px, pz) > -2) continue
    const cr = .45 * h
    if (px + cr > -6) continue // flight line
    if (big && sailView(px, pz, cr)) continue // sails stay in view
    const y = H(px, pz) - .2
    if (palm && big && px < -24) gardenPalm(T, px, y, pz, h + 3, rot)
    else plantTree(T.trunk, T.leaf, px, pz, h, big ? tint : '#4a6238', rot, y)
  }
  // BANK-GROVES: the right (east, +X) bank slopes past the bridge, seen down the river at t33-36, read as bare paddock between the
  // bank terraces and the hillside scatter. Clustered native eucalypt groves (a few trees each, stretched along the slope, open grass
  // between) from behind the second bank row (≥ 54 m past the quay face, crowns stay off the bank rows) up to the hillside houses
  // (x ≤ 318), z -564 .. -970 (clear of the -514 / -540 north-shore rows). Lower trees nearest the bank so the channel and its
  // vista toward the horizon stay open. Own RNG stream, appended last (nothing above shifts); instances in the existing trunk / crown
  // draws (no new draw calls), seated on the rendered north ground.
  const rgv = rng(7349)
  for (let i = 0, n = LOW ? 14 : 28; i < n; i++) {
    const cz = -570 - rgv() ** .85 * 390, cw = riverHW(cz)
    const cx = cw + 64 + rgv() * Math.max(318 - cw - 72, 0), m = LOW ? 3 + Math.floor(rgv() * 3) : 4 + Math.floor(rgv() * 6), sp = 8 + rgv() * 10
    for (let k = 0; k < m; k++) {
      const a = rgv() * Math.PI * 2, d = Math.sqrt(rgv()) * sp, px = cx + Math.cos(a) * d, pz = cz + Math.sin(a) * d * 1.5
      const edge = px - riverHW(pz), th = (edge < 85 ? 7 : 9) + rgv() * 6, rot = rgv() * 6, tint = EUC[Math.floor(rgv() * EUC.length)]
      if (edge < 54 || px > 318 || pz > -564 || pz < -970) continue
      if (clearN(px, pz, 52) || harbourWater(px, pz) > -4) continue
      plantTree(T.trunk, T.leaf, px, pz, th, tint, rot, seatY(northMeshY, px, pz) - .3)
    }
  }
  return T
}
/** Garden walks: a winding main walk under the flight line and looping side walks, as ~2 m centre-line segments. */
const GARDEN_PATHS = ([
  [2.3, [[0, -295], [0, -299], [-5, -308], [6, -322], [-4, -340], [0, -352], [0, -362.6]]],
  [1.5, [[-4, -304], [-26, -300], [-52, -312], [-70, -330], [-100, -336], [-142, -326]]],
  [1.5, [[4, -326], [-18, -334], [-30, -346], [-28, -362.6]]],
  [1.5, [[-70, -330], [-80, -346], [-98, -362.6]]],
  [1.5, [[-2, -308], [28, -300], [56, -313], [78, -332], [110, -338], [142, -328]]],
  [1.5, [[-3, -342], [24, -337], [42, -347], [46, -362.6]]],
  [1.5, [[78, -332], [86, -348], [100, -362.6]]],
  [1.5, [[110, -338], [126, -314], [142, -302]]],
] as [number, [number, number][]][]).map(([hw, keys]) => {
  const c = new THREE.CatmullRomCurve3(keys.map(([x, z]) => new THREE.Vector3(x, 0, z)), false, 'centripetal')
  return { hw, pts: c.getSpacedPoints(Math.ceil(c.getLength() / 2)).map(v => [v.x, v.z] as const) }
})
/** distance (m) from a point to the nearest garden walk edge (negative on the walk) */
function gardenPath(x: number, z: number) {
  let best = Infinity
  for (const { hw, pts } of GARDEN_PATHS) for (const [a, b] of pts) best = Math.min(best, Math.hypot(x - a, z - b) - hw)
  return best
}
function gardenWalk(out: THREE.BufferGeometry[], { hw, pts }: typeof GARDEN_PATHS[number], lift: number) {
  const n = pts.length - 1, m = 4, { pos, uv, idx } = stripGrid(n, m)
  let v = 0, s = 0
  for (let i = 0; i <= n; i++) {
    const [px, pz] = pts[Math.max(i - 1, 0)], [qx, qz] = pts[Math.min(i + 1, n)], l = Math.hypot(qx - px, qz - pz)
    if (i) s += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1])
    for (let j = 0; j <= m; j++, v++) {
      const t = -hw + 2 * hw * j / m, x = pts[i][0] - (qz - pz) / l * t, z = pts[i][1] + (qx - px) / l * t
      pos[v * 3] = x; pos[v * 3 + 1] = H(x, z) + lift; pos[v * 3 + 2] = z
      uv[v * 2] = t; uv[v * 2 + 1] = s
    }
  }
  out.push(stripGeometry(pos, uv, idx))
}
/** lawn surface over the garden blocks, draped on the terrain */
function gardenLawn() {
  const nx = 110, nz = 26, pos: number[] = [], idx: number[] = []
  for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) {
    const x = GARDEN.x0 + (GARDEN.x1 - GARDEN.x0) * i / nx, z = GARDEN.z0 + (GARDEN.z1 - GARDEN.z0) * j / nz
    pos.push(x, H(x, z) + .1, z)
  }
  // x grows with i, z falls with j (z0 -299 → z1 -363): a → a+1 is +X, a → b is -Z, so (a, a+1, b) has normal (+X) × (-Z) = +Y
  // (and (a+1, b+1, b): (-Z) × (-X, 0, -Z) = +Y). Same winding as the walk strips, whose (a, a+1, b) is across × along = +Y.
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) { const a = j * (nx + 1) + i, b = a + nx + 1; idx.push(a, a + 1, b, a + 1, b + 1, b) }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals()
  return g
}

/**
 * FX52-HARBOUR-CITY: distant, asymmetric city skyline on the north-east rise (x 440 .. 1080, z -790 .. -1040). From the approach down
 * x = 0 at t18-22 it projects behind the right (east) pylons and approach spans, its tops clearing the deck line; nothing stands at
 * x < 440, so the arch opening, the river channel and its vista, and GlebeHome (west bank) stay clear. Profile: a short steep shoulder
 * on the channel side up to the tallest towers (x ≈ 620), then a long thinning, lowering tail to the east. Towers are seated on the
 * rendered north ground (lowest footprint sample, buried 3 m), some with a set-back crown tier. Own RNG stream (nothing else shifts);
 * one instanced draw (G.body + skylineMaterial), no shadows.
 */
const SKYLINE_C = ['#8fa3b4', '#a9b4bb', '#7d8f9f', '#b8b0a0', '#96a7a2', '#c3c7c8']
function buildSkyline() {
  const out: InstItem[] = [], r = rng(8821), put: [number, number, number][] = []
  const env = (x: number) => (x < 620 ? .25 + .75 * sm(440, 620, x) : Math.exp(-(x - 620) / 230))
  for (let i = 0, n = LOW ? 80 : 150; i < n; i++) {
    const x = 440 + r() * 640, z = -790 - r() * 250, W = 15 + r() * 13, D = 15 + r() * 11
    const e = env(x), Hh = 20 + e * (30 + 50 * r() ** 1.5), yaw = (r() - .5) * .6, crown = r(), tone = .85 + r() * .3
    const c = col(SKYLINE_C[Math.floor(r() * SKYLINE_C.length)]).multiplyScalar(tone)
    if (r() > .2 + .8 * e) continue // dense core, thinning tail
    const rad = Math.max(W, D) * .6
    if (put.some(([px, pz, pr]) => Math.hypot(x - px, z - pz) < rad + pr)) continue
    put.push([x, z, rad])
    const y = Math.min(northMeshY(x, z), northMeshY(x + rad, z + rad), northMeshY(x - rad, z + rad), northMeshY(x + rad, z - rad), northMeshY(x - rad, z - rad)) - 3
    const f: Frame = { x, y, z, yaw }
    out.push({ m: at(f, 0, 0, D / 2, W, Hh + 3, D), c })
    if (crown < .45 && Hh > 45) out.push({ m: at(f, 0, Hh + 2.9, D * .31, W * .62, Hh * (.12 + .1 * crown), D * .62), c })
  }
  return out
}

/* ------------------------------------------------------------------ roads and footpaths (uv = metres: x across, y along) */
/**
 * ROAD-BUFFERS: a (n + 1) × (m + 1) strip grid as exact-size typed buffers, filled in place (no intermediate JS arrays). Same vertex
 * order, uvs, triangle order and winding as before, so computeVertexNormals gives identical normals and the merged road / walk draws
 * keep the same counts and bounds. Index width follows three's setIndex(array) rule (Uint32 only past 65535 vertices).
 */
function stripGrid(n: number, m: number) {
  const vCount = (n + 1) * (m + 1), iCount = n * m * 6
  const pos = new Float32Array(vCount * 3), uv = new Float32Array(vCount * 2)
  const idx = vCount > 65535 ? new Uint32Array(iCount) : new Uint16Array(iCount)
  let p = 0
  for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) {
    const a = i * (m + 1) + j, b = a + m + 1
    idx[p] = a; idx[p + 1] = a + 1; idx[p + 2] = b; idx[p + 3] = a + 1; idx[p + 4] = b + 1; idx[p + 5] = b
    p += 6
  }
  return { pos, uv, idx }
}
function stripGeometry(pos: Float32Array, uv: Float32Array, idx: Uint16Array | Uint32Array) {
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
  g.setIndex(new THREE.BufferAttribute(idx, 1))
  g.computeVertexNormals()
  return g
}
function strip(out: THREE.BufferGeometry[], ax: number, az: number, bx: number, bz: number, hw: number, lift: number, fixedY?: number, ends?: [number, number], liftAt?: (x: number, z: number, lf: number) => number) {
  const len = Math.hypot(bx - ax, bz - az), ux = (bx - ax) / len, uz = (bz - az) / len, nx = -uz, nz = ux
  const n = Math.max(1, Math.ceil(len / 3)), m = 4, { pos, uv, idx } = stripGrid(n, m)
  let v = 0
  for (let i = 0; i <= n; i++) for (let j = 0; j <= m; j++) {
    const s = len * i / n, t = -hw + 2 * hw * j / m, x = ax + ux * s + nx * t, z = az + uz * s + nz * t
    // ROAD-JOINS: optional lift for the first / last row, so a strip ending on another road's edge meets it at that road's height
    const lf = ends && i === 0 ? ends[0] : ends && i === n ? ends[1] : lift
    // BONDI-CROSSING: optional per-vertex lift (kerb ramps), a pure function of position so neighbouring strips stay watertight
    pos[v * 3] = x; pos[v * 3 + 1] = fixedY ?? H(x, z) + (liftAt ? liftAt(x, z, lf) : lf); pos[v * 3 + 2] = z
    uv[v * 2] = t; uv[v * 2 + 1] = s
    v++
  }
  out.push(stripGeometry(pos, uv, idx))
}
/**
 * ROAD-JOINS: E-W strip at z over explicit x stations (≤ 3 m apart), same uv / vertex order / winding as strip() from x0 = xs[0].
 * Each N-S street contributes its own five across-stations (x + t, t = -hw .. hw in quarters, the exact expression strip() uses),
 * so the N-S strips that stop at this road's edges share every edge vertex (same x, z and H + lift): watertight, no T-junctions.
 */
function stationStrip(out: THREE.BufferGeometry[], x0: number, x1: number, cuts: number[], z: number, hw: number, lift: number) {
  const m = 4, keys = [x0, x1]
  for (const c of cuts) { const chw = streetHW(c); for (let j = 0; j <= m; j++) keys.push(c + (-chw + 2 * chw * j / m)) }
  keys.sort((p, q) => p - q)
  const xs: number[] = [keys[0]]
  for (let k = 1; k < keys.length; k++) {
    const a = keys[k - 1], b = keys[k], d = b - a
    if (d < 1e-6) continue
    const n = Math.max(1, Math.ceil(d / 3 - 1e-9))
    for (let i = 1; i < n; i++) xs.push(a + d * i / n)
    xs.push(b)
  }
  const n = xs.length - 1, { pos, uv, idx } = stripGrid(n, m)
  let v = 0
  for (let i = 0; i <= n; i++) for (let j = 0; j <= m; j++) {
    const t = -hw + 2 * hw * j / m, x = xs[i], zz = z + t
    pos[v * 3] = x; pos[v * 3 + 1] = H(x, zz) + lift; pos[v * 3 + 2] = zz
    uv[v * 2] = t; uv[v * 2 + 1] = x - x0
    v++
  }
  out.push(stripGeometry(pos, uv, idx))
}
/** [a, b] minus ±g around each crossing (g fixed, or per crossing). */
function spans(cs: number[], g: number | ((c: number) => number), a: number, b: number) {
  const out: [number, number][] = []
  let s = a
  for (const c of [...cs].sort((p, q) => p - q)) {
    const gc = typeof g === 'number' ? g : g(c)
    if (c - gc > s) out.push([s, c - gc]); s = Math.max(s, c + gc)
  }
  if (b > s) out.push([s, b])
  return out
}
const NS = [-230, -150, 150, 230] // N-S streets (the botanic garden fills everything between ±146)
const streetHW = (x: number) => (x ? 3.5 : 4)
/**
 * BONDI-CROSSING: the camera street's T junction with Campbell Pde (x = 0, z -288), passed over at t18, read as an empty asphalt
 * square. A faded zebra crossing now spans the camera street just south of the junction (z0 .. z1, clear of the corner squares), with
 * a stop bar on the left (north-bound, +x) approach lane `stop` metres further south; both are painted in the road shader
 * (roadAggregate), so no decal geometry sits on the asphalt (no z-fight). Each footpath drops to a flush kerb ramp opposite the
 * crossing: the kerb-side .75 m of the walk falls to `lo` (a 1-2 cm lip over the road edge, never overlapping it in plan) between
 * flared wings `flare` m long, the kerb is omitted across the ramp and slopes down over the wings (top `kerbTop` at the ramp, always
 * >= 2.5 cm over the walk under it). Walk / kerb pieces are cut at the same stations, so the surfaces stay watertight.
 */
const XING = { z0: -294.6, z1: -297.6, flare: 1, lo: .075, kerbTop: .1, stop: [-299.05, -299.45] as [number, number] }
const XING_CUTS = [XING.z0 + XING.flare, XING.z0, XING.z1, XING.z1 - XING.flare]
const xingLift = (x: number, z: number, lf: number) => {
  const wz = z > XING.z0 ? clamp((XING.z0 + XING.flare - z) / XING.flare, 0, 1) : z < XING.z1 ? clamp((z - (XING.z1 - XING.flare)) / XING.flare, 0, 1) : 1
  const wx = clamp((streetHW(0) + 1.5 - Math.abs(x)) / .75, 0, 1)
  return lf + (XING.lo - lf) * wz * wx
}
/**
 * QUAY-LANDING: GlebeHome's entrance road (z = GLEBE.cz, where the quarter turn lands heading -X at t40) stopped dead at the slot's
 * river-side ground edge (x -78), leaving bare grass to the left bank quay. The road now runs on across the grass (x0 .5 m inside the
 * slot edge, hiding any hairline) to a short paved landing on the quay (x1 .. x2, the coping's landward edge), `walk` m wider than the
 * road each side. Road surface never dips into the GlebeHome sink (clamped at y 0, so it meets the slot ground there and the grass level
 * at the bank); the landing is level, .12 m over the bank quay stone top. Kerbs (buildStructures) edge the road and the landing.
 */
const QL = { z: GLEBE.cz, hw: 3.5, x0: GLEBE.cx + GLEBE.hx - .5, x1: -49, x2: -(RIVER.hw - QF + .5), walk: 3 }
const qlRoadY = (x: number, z: number) => Math.max(H(x, z), 0) + .06
const QL_Y = NGR(-(RIVER.hw + 3), QL.z) + .05 + .12
function quayLanding(road: THREE.BufferGeometry[], walk: THREE.BufferGeometry[]) {
  const { z, hw, x0, x1, x2, walk: W } = QL
  const len = x1 - x0, n = Math.max(1, Math.ceil(len / 3)), m = 4, { pos, uv, idx } = stripGrid(n, m)
  let v = 0
  for (let i = 0; i <= n; i++) for (let j = 0; j <= m; j++) {
    // same layout / winding as strip() along +X (across = +Z)
    const s = len * i / n, t = -hw + 2 * hw * j / m, x = x0 + s, zz = z + t
    pos[v * 3] = x; pos[v * 3 + 1] = qlRoadY(x, zz); pos[v * 3 + 2] = zz
    uv[v * 2] = t; uv[v * 2 + 1] = s
    v++
  }
  road.push(stripGeometry(pos, uv, idx))
  strip(walk, x1, z, x2, z, hw + W, 0, QL_Y) // paved landing (level)
}
/** Central harbour foreshore (Bennelong Point forecourt .. east bank): the promenade widens to the seawall, which gets a coping + railing.
 *  `in` = landward edge of the foreshore walk (where the N-S streets end at a kerb). */
const FS_IN = -362.5
/** FX52-SHELL-VIEW: x0 = just east of the turned Opera podium where it crosses the foreshore walk band (first x, scanning west from
 *  the flight side, that falls inside the footprint + 5 m at either edge of the band): -58.5. */
const FS = { x0: (() => { let x = OPERA.x + 60; while (x > OPERA.x - 60 && !inOpera(x, FS_IN, 5, 8) && !inOpera(x, FS_IN - 5, 5, 8)) x -= .5; return x })(), x1: 105, in: FS_IN }
/** Railing line: 0.3 m inland of the south harbour shore used by harbourWater, so it always sits on the seawall top. */
const railZ = (x: number) => -367.2 + 1.5 * Math.sin(x * .05)
/** PROMENADE-SEAM: the straight foreshore walk's water edge (z -364.5 - 2) and the length over which shoreWalk eases into it. */
const WALK_EDGE = -366.5, FS_TAPER = 6
/** Foreshore promenade from the walk's landward edge out to the railing, following the curving shore (same uv convention as the straight walk).
 *  PROMENADE-SEAM: past each railing end (FS.x0 / FS.x1) the strip runs on for FS_TAPER m and its water edge eases (smoothstep, C1 at both
 *  ends) from the curved railing line to the straight walk's fixed edge, so the seam has no sudden step or open notch. Between the railing
 *  ends the edge is exactly railZ (railing + coping fully supported); the end rows land on the straight walk's own edge vertices (same
 *  x, z, H + .12: watertight), and uv stays metric (z + 364.5, x + 330), continuous with the west walk. */
function shoreWalk(out: THREE.BufferGeometry[]) {
  const nt = Math.round(FS_TAPER / 1.5), nc = Math.round((FS.x1 - FS.x0) / 1.5)
  const xs: number[] = []
  for (let i = 0; i < nt; i++) xs.push(FS.x0 - FS_TAPER + FS_TAPER * i / nt)
  for (let i = 0; i <= nc; i++) xs.push(FS.x0 + (FS.x1 - FS.x0) * i / nc)
  for (let i = 1; i <= nt; i++) xs.push(FS.x1 + FS_TAPER * i / nt)
  const n = xs.length - 1, m = 4, { pos, uv, idx } = stripGrid(n, m)
  let v = 0
  for (let i = 0; i <= n; i++) {
    const x = xs[i], w = x < FS.x0 ? sm(FS.x0 - FS_TAPER, FS.x0, x) : x > FS.x1 ? sm(FS.x1 + FS_TAPER, FS.x1, x) : 1
    const zo = WALK_EDGE + (railZ(x) - WALK_EDGE) * w
    for (let j = 0; j <= m; j++) {
      const z = zo + (FS.in - zo) * j / m
      pos[v * 3] = x; pos[v * 3 + 1] = H(x, z) + .12; pos[v * 3 + 2] = z
      uv[v * 2] = z + 364.5; uv[v * 2 + 1] = x + 330
      v++
    }
  }
  out.push(stripGeometry(pos, uv, idx))
}
function buildRoads() {
  const road: THREE.BufferGeometry[] = [], walk: THREE.BufferGeometry[] = []
  // CROSSWALK-GAPS: footpaths are 3 m wide (kerb at the road edge). At every intersection the N-S footpaths run through the corner
  // squares up to the E-W road edge, and the E-W footpaths stop exactly at the outer edge of each N-S footpath (street half width + 3),
  // so corners are filled once (no gap, no overlapping top faces). Campbell Pde's north side has no N-S street (T-junctions): unbroken.
  const WALK_W = 3
  const EW: [number, number, number][] = [[-288, 4, .08], [-325, 3.5, .1]] // Campbell Pde, cross street
  const [CZ, CHW, CLIFT] = EW[1]
  const [PZ, PHW, PLIFT] = EW[0]
  for (const [z, hw, lift] of EW) {
    // cross street: owns the whole crossing square. BONDI-CROSSING: Campbell Pde too, so the N-S stems (which overlapped it by .5 m
    // at a 2 cm lower lift: stacked asphalt, z-fight on the t18 pass) now stop on its south edge vertices instead
    const runs: [number, number][] = z === -288 ? [[-330, 330]] : [[-330, -146.5], [146.5, 330]] // the cross street stops at the garden
    for (const [x0, x1] of runs) stationStrip(road, x0, x1, NS.filter(c => c > x0 && c < x1), z, hw, lift)
    for (const s of [-1, 1]) {
      const tee = z === -288 && s > 0
      for (const [x0, x1] of runs) for (const [a, b] of spans(tee ? [] : NS.filter(c => c > x0 && c < x1), c => streetHW(c) + WALK_W, x0, x1)) strip(walk, a, z + s * (hw + 1.5), b, z + s * (hw + 1.5), 1.5, .16)
    }
  }
  for (const x of NS) { // N-S streets down to the harbour
    const hw = streetHW(x)
    // ROAD-JOINS: trimmed at the cross street's edges (no stacked asphalt inside the crossing at a different lift / mesh spacing:
    // no z-fight or flicker on the grazing flyover); the end rows take the cross street's lift and land on its edge vertices
    // FORESHORE-END: road and footpaths stop at the foreshore walk's landward edge (FS.in, shared by the straight walk at z -364.5 ± 2
    // and shoreWalk) instead of overlapping it to -364 at a different lift; their last row ramps to the walk's lift (.12) so each
    // street lands flush on the promenade edge (clean kerb transition, no stacked surfaces). Seawall / railing untouched.
    const FL = .12
    for (const [a, b] of spans([CZ], CHW, FS.in, PZ - PHW)) strip(road, x, b, x, a, hw, .06, undefined, [b === PZ - PHW ? PLIFT : CLIFT, a === FS.in ? FL : CLIFT])
    for (const [a, b] of spans([-325], 3.5, FS.in, -288 - 4)) {
      // BONDI-CROSSING: the camera street's footpaths are cut at the ramp stations and lowered there (xingLift)
      const zs = [b, ...(x ? [] : XING_CUTS.filter(c => c < b && c > a)), a]
      for (let k = 0; k + 1 < zs.length; k++) for (const s of [-1, 1]) {
        strip(walk, x + s * (hw + 1.5), zs[k], x + s * (hw + 1.5), zs[k + 1], 1.5, .16, undefined, [.16, zs[k + 1] === FS.in ? FL : .16], x ? undefined : xingLift)
      }
    }
  }
  strip(walk, -148, -264, 148, -264, 2, 0, -3.93) // Bondi promenade
  // harbour foreshore walk; the central stretch the camera street runs into follows the shore out to the seawall railing
  // PROMENADE-SEAM: the straight walks stop where shoreWalk's eased ends land on their edge (FS_TAPER past the railing ends)
  strip(walk, -330, -364.5, FS.x0 - FS_TAPER, -364.5, 2, .12)
  strip(walk, FS.x1 + FS_TAPER, -364.5, 330, -364.5, 2, .12)
  shoreWalk(walk)
  quayLanding(road, walk)
  GARDEN_PATHS.forEach((path, i) => gardenWalk(walk, path, .2 - i * .006)) // botanic garden walks (own lift each: no z-fight where they meet)
  const out = { road: mergeGeometries(road), walk: mergeGeometries(walk) }
  road.concat(walk).forEach(g => g.dispose())
  return out
}

/** Ground north of the harbour (the terrain mesh stops at z -512) out to the far ridge; sunk under GlebeHome's own ground.
 *  Same aZone contract as the terrain (urban .6 at the overlap so both surfaces shade identically, thinning to bush further out). */
function northGround() {
  const { xs, zs, h } = northGrid()
  const pos: number[] = [], zone: number[] = [], idx: number[] = [], nx = xs.length
  for (let j = 0; j < zs.length; j++) for (let i = 0; i < nx; i++) {
    const x = xs[i], z = zs[j]
    pos.push(x, h[j * nx + i], z)
    zone.push(0, .12 + .48 * (1 - sm(-610, -720, z)))
  }
  for (let j = 0; j < zs.length - 1; j++) for (let i = 0; i < nx - 1; i++) {
    const a = j * nx + i, b = a + nx
    idx.push(a, a + 1, b, a + 1, b + 1, b)
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('aZone', new THREE.Float32BufferAttribute(zone, 2))
  g.setIndex(idx)
  g.computeVertexNormals()
  return g
}
/** Terrain + north ground in one mesh: one draw (and one shadow-receive pass) with the shared terrain shader. */
function groundGeometry() {
  const t = terrainGeometry(), n = northGround(), g = mergeGeometries([t, n])
  if (!g) { n.dispose(); return t }
  t.dispose(); n.dispose()
  return g
}

/* ------------------------------------------------------------------ Harbour Bridge, seawalls, Opera podium */
const ARCH_Y0 = 1.5, ARCH_RISE = 50, DECK_X = 345
const archLo = (x: number) => ARCH_Y0 + ARCH_RISE * (1 - (x / ARCH_L) ** 2)
const archHi = (x: number) => archLo(x) + 8 + 16 * (x / ARCH_L) ** 2
function buildStructures() {
  const steel: InstItem[] = [], stone: InstItem[] = [], V = THREE.Vector3
  const sc = col('#78828a'), sc2 = col('#6a737a'), gr = col('#d2c2a2'), sw = col('#c4b294'), slitC = col('#9c8e74'), shadeC = col('#7e7360')
  const S = (a: THREE.Vector3, b: THREE.Vector3, t: number, c = sc) => steel.push({ m: seg(a, b, t), c })
  /** Chord segment lengthened by half its depth at both ends: consecutive square-ended boxes on the curve overlap instead of notching open on the outside of the bend. */
  const SC = (a: THREE.Vector3, b: THREE.Vector3, t: number, c = sc) => { const d = b.clone().sub(a).setLength(t * .5); S(a.clone().sub(d), b.clone().add(d), t, c) }
  const N = LOW ? 24 : 32, xs = Array.from({ length: N + 1 }, (_, i) => -ARCH_L + 2 * ARCH_L * i / N)
  const SHOE_CAP = LOW ? 80 : 200 // hanger shoe / threshold bearing instance budget (both trusses)
  let shoes = 0
  // two arch trusses: chords, verticals, diagonals sloping toward the crown
  for (const sd of [-1, 1]) {
    const z = BZ + sd * TRUSS_Z
    for (let i = 0; i < N; i++) {
      const x0 = xs[i], x1 = xs[i + 1]
      const L0 = new V(x0, archLo(x0), z), L1 = new V(x1, archLo(x1), z), U0 = new V(x0, archHi(x0), z), U1 = new V(x1, archHi(x1), z)
      SC(L0, L1, 2.2); SC(U0, U1, 1.6); S(L0, U0, .7, sc2)
      if (i < N / 2) S(L0, U1, .5, sc2); else S(L1, U0, .5, sc2)
    }
    S(new V(ARCH_L, archLo(ARCH_L), z), new V(ARCH_L, archHi(ARCH_L), z), .9, sc2)
    // gusset blocks at every panel point: members frame into a node instead of meeting edge-to-edge (same instanced draw)
    for (const x of xs) {
      steel.push({ m: xf(x, archLo(x), z, 2.7, 2.7, 2.5), c: sc2 })
      steel.push({ m: xf(x, archHi(x), z, 2.1, 2.1, 1.9), c: sc2 })
    }
    // top chord ends tie into the pylon faces instead of stopping in mid-air over the abutment
    for (const sx of [-1, 1]) SC(new V(sx * ARCH_L, archHi(ARCH_L), z), new V(sx * (PYLON_X - 5.5), archHi(ARCH_L), z), 1.6)
    // hangers carry the deck where the arch is above it; trestle posts where it is below
    for (let i = 1; i < N; i++) {
      const x = xs[i], y = archLo(x)
      if (y > DECK + 1.5) {
        S(new V(x, y + .6, z), new V(x, DECK - 1.9, z), .65) // from inside the chord node down through the edge girder (no gap at either end)
        // seated hanger shoe (capped): bearing plate on the deck top (bottom buried 4 cm, clear of the parapet at z ±14.08), gusset fins
        // in the truss plane either side of the hanger, and splice plates on both edge-girder faces under the slab (19.59..21.01, above
        // the flange outstands, nothing below y 19.4)
        if (shoes + (LOW ? 2 : 4) <= SHOE_CAP) {
          steel.push({ m: xf(x, DECK + .04, z, 1.5, .16, 1.25), c: sc2 })
          steel.push({ m: xf(x, DECK + .5, z, 1.3, .8, .12), c: sc2 })
          if (!LOW) for (const f of [-1, 1]) steel.push({ m: xf(x, DECK - 1.7, z + f * .73, 1.1, 1.42, .06), c: sc2 })
          shoes += LOW ? 2 : 4
        }
      } else if (y < DECK - 1.5) S(new V(x, y, z), new V(x, DECK - 1, z), .8)
      else if (y - 1.35 > DECK - .04) {
        // deck threshold: the chord node passes just above the deck top here; a seated bearing plate closes the hairline gap under it
        steel.push({ m: xf(x, (DECK - .04 + y - 1.2) / 2, z, 2.2, y - 1.2 - DECK + .04, 2.1), c: sc2 })
        shoes++
      }
    }
  }
  // lateral bracing between the trusses (top plane everywhere; bottom plane only with traffic clearance above the deck or below it)
  for (let i = 0; i <= N; i += 2) {
    const x = xs[i], yl = archLo(x)
    S(new V(x, archHi(x), BZ - TRUSS_Z), new V(x, archHi(x), BZ + TRUSS_Z), .6)
    if (yl > DECK + 8 || yl < DECK - 2) S(new V(x, yl, BZ - TRUSS_Z), new V(x, yl, BZ + TRUSS_Z), .7)
    if (i < N) {
      const x1 = xs[i + 2]
      S(new V(x, archHi(x), BZ - TRUSS_Z), new V(x1, archHi(x1), BZ + TRUSS_Z), .3)
      S(new V(x, archHi(x), BZ + TRUSS_Z), new V(x1, archHi(x1), BZ - TRUSS_Z), .3)
    }
  }
  // deck (underside at DECK - 1 = 21: 13 m over the camera), parapets
  steel.push({ m: xf(0, DECK - .5, BZ, DECK_X * 2, 1, 2 * TRUSS_Z + 3), c: sc2 })
  for (const sd of [-1, 1]) steel.push({ m: xf(0, DECK + .6, BZ + sd * (TRUSS_Z + 1.2), DECK_X * 2, 1.2, .25), c: sc })
  // deck edge girders in the truss planes (y 19.4–22, still 11 m over the camera at 36 s): the hangers frame into them, so the deck reads as hung from the arch
  for (const sd of [-1, 1]) steel.push({ m: xf(0, DECK - 1.3, BZ + sd * TRUSS_Z, DECK_X * 2, 2.6, 1.4), c: sc })
  // deck framing seen from below (bottoms at y 19.4, same clearance as the edge girders): cross girders at every hanger station, two inner stringers
  const bay = 2 * ARCH_L / N
  for (let k = -Math.floor((DECK_X - 2) / bay); k * bay < DECK_X - 2; k++) steel.push({ m: xf(k * bay, DECK - 1.8, BZ, .7, 1.6, 2 * TRUSS_Z), c: sc2 })
  for (const sd of [-1, 1]) steel.push({ m: xf(0, DECK - 1.45, BZ + sd * 4.5, DECK_X * 2, .9, .5), c: sc2 })
  // BRIDGE-UNDER: seen from the river at t27-32 the soffit between the cross girders read as one thin flat plate. Recessed transverse
  // floor beams at every mid-bay (y 20.25..21: shallower than the cross girders / stringers, so they sit up in the soffit and read as
  // recessed bays; ends buried .1 m in the edge-girder webs). Bottoms stay above every existing member bottom (19.4): clearance unchanged.
  // Skipped where an approach-pier cap beam already stands. Same steel draw (instances only); the soffit occlusion is in steelMaterial.
  const caps: number[] = []
  for (let x = PYLON_X + 18; x < DECK_X - 6; x += 24) caps.push(x)
  for (let k = -Math.floor((DECK_X - 2) / bay); (k + .5) * bay < DECK_X - 2; k++) {
    const x = (k + .5) * bay
    if (Math.abs(x) > DECK_X - 2 || caps.some(c => Math.abs(Math.abs(x) - c) < 1.8)) continue
    steel.push({ m: xf(x, DECK - 1.375, BZ, .45, .75, 2 * TRUSS_Z - 1.2), c: sc })
  }
  // closest bays around x -40 only: rolled lower flanges + connection stiffeners on the cross girders, stringers and edge girders.
  // Flange outstands sit beside each web (bottoms at y 19.4, never under the web, so no coplanar overlap); nothing below y 19.4.
  {
    const FY = DECK - 2.6, FT = .16, ys = FY + FT, yt = DECK - 1, sh = yt - ys // flange 19.4..19.56, stiffeners up to the deck underside (21)
    const near: number[] = []
    for (let k = Math.ceil((-40 - 1.6 * bay) / bay); k * bay < -40 + 1.6 * bay; k++) if (Math.abs(k * bay) < DECK_X - 2) near.push(k * bay)
    if (near.length) {
      const x0 = near[0], x1 = near[near.length - 1], cx = (x0 + x1) / 2, L = Math.max(x1 - x0, .7)
      for (const x of near) for (const f of [-1, 1]) {
        // cross girder: flange outstands either side of the .7 m web, stopping at the edge girders' inner outstands (z ±12)
        steel.push({ m: xf(x + f * .55, FY + FT / 2, BZ, .4, FT, 2 * (TRUSS_Z - 1)), c: sc2 })
        // web stiffeners: pairs clear of each stringer bottom flange, one at mid-span, one toward each edge girder
        for (const dz of [-5.05, -3.95, 0, 3.95, 5.05, -8.7, 8.7]) steel.push({ m: xf(x + f * .5, ys + sh / 2, BZ + dz, .3, sh, .1), c: sc })
      }
      for (const sd of [-1, 1]) {
        // stringer bottom flange plate (19.96..20.1), ends buried in the outermost near cross-girder webs
        steel.push({ m: xf(cx, DECK - 1.9 - .07, BZ + sd * 4.5, L, .14, .9), c: sc2 })
        for (const f of [-1, 1]) {
          // edge girder flange outstands either side of its 1.4 m web
          steel.push({ m: xf(cx, FY + FT / 2, BZ + sd * (TRUSS_Z + f * .85), L, FT, .3), c: sc2 })
        }
        // edge girder stiffeners: outer face at every cross-girder station, both faces at mid-bay
        for (const x of near) steel.push({ m: xf(x, ys + sh / 2, BZ + sd * (TRUSS_Z + .85), .1, sh, .3), c: sc })
        for (let i = 0; i < near.length - 1; i++) for (const f of [-1, 1]) {
          steel.push({ m: xf((near[i] + near[i + 1]) / 2, ys + sh / 2, BZ + sd * (TRUSS_Z + f * .85), .1, sh, .3), c: sc })
        }
      }
    }
  }
  // approach-span piers (granite pairs on stepped footings, banded caps + steel cap beam), from the pylons out to the hillsides
  for (let x = PYLON_X + 18; x < DECK_X - 6; x += 24) for (const sx of [-1, 1]) {
    const px = sx * x, g = Math.min(H(px, BZ - 10), H(px, BZ + 10)) - 1
    if (g > DECK - 3) continue
    for (const sd of [-1, 1]) {
      const pz = BZ + sd * 10
      stone.push({ m: xf(px, (g + DECK - 2) / 2, pz, 3.5, DECK - 2 - g, 3.5), c: gr })
      stone.push({ m: xf(px, g + .9, pz, 5.2, 1.8, 5.2), c: gr })
      stone.push({ m: xf(px, DECK - 2.45, pz, 4.1, .9, 4.1), c: gr })
    }
    steel.push({ m: xf(px, DECK - 1.5, BZ, 2, 1, 2 * TRUSS_Z + 2), c: sc2 })
  }
  // PYLON-STONE: recessed panel on a pylon face (outward normal along x if alongX, else z; sgn = its sign, face = plane coordinate,
  // uc = lateral centre, panel y0..y1, w wide): architrave jambs + head .3 proud, a deeper projecting sill, a darker inset panel only
  // .06 proud so it reads as recessed between them, and a thin shadow line under the head. Every box is let .1 into the wall (no
  // coplanar faces); jambs sit between head and sill (no overlapping fronts). Stone draw only.
  const recC = col('#ae9f80')
  const facePanel = (alongX: boolean, sgn: number, face: number, uc: number, y0: number, y1: number, w: number) => {
    const put = (d: number, u: number, y: number, uw: number, h: number, c: THREE.Color) => {
      const n = face + sgn * (d - .1) / 2
      stone.push({ m: alongX ? xf(n, y, u, d + .1, h, uw) : xf(u, y, n, uw, h, d + .1), c })
    }
    const F = .5
    for (const s of [-1, 1]) put(.3, uc + s * (w + F) / 2, (y0 + y1) / 2, F, y1 - y0, gr) // jambs
    put(.3, uc, y1 + .3, w + 2 * F, .6, gr) // head
    put(.45, uc, y0 - .25, w + 2 * F + .3, .5, gr) // projecting sill
    put(.06, uc, (y0 + y1) / 2, w, y1 - y0, recC) // recessed inset panel
    put(.1, uc, y1 - .09, w, .18, shadeC) // shadow line under the head
  }
  // granite pylons (pairs on each bank, flanking the deck), abutment wall between them, arch skewbacks
  for (const sx of [-1, 1]) {
    const px = sx * PYLON_X
    for (const sd of [-1, 1]) {
      const pz = BZ + sd * (TRUSS_Z + 6), g = H(px, pz) - 1.5
      stone.push({ m: xf(px, (g + DECK) / 2, pz, 12, DECK - g, 11), c: gr })
      stone.push({ m: xf(px, g + 1.9, pz, 13.6, 3.8, 12.6), c: gr }) // battered plinth: the pylon steps out where it meets the ground
      // PYLON-STONE: string course ringing the lower shaft just under the deck (.25 proud, top .25 below the shaft top), then recessed
      // panels on the lower shaft's harbour face (z pz ± 3.45, clear of the deck / parapet / chord ties at |z - BZ| ≤ 14.5) and outer
      // face, and on the upper shaft's outer face (below the crown shadow line; the harbour face keeps its slit relief)
      stone.push({ m: xf(px, DECK - .6, pz, 12.5, .7, 11.5), c: gr })
      facePanel(true, -sx, px - sx * 6, pz, g + 5.6, DECK - 3.4, 5.6)
      facePanel(false, sd, pz + sd * 5.5, px, g + 5.6, DECK - 3.4, 6.4)
      facePanel(false, sd, pz + sd * 4.75, px, DECK + 3.4, 40.2, 4.4)
      stone.push({ m: xf(px, (DECK + 44) / 2, pz, 10, 44 - DECK, 9.5), c: gr })
      // upper shaft relief (same stone draw): on the harbour face (toward x = 0) two projecting reveals (.35 proud, y 24..42.4, clear of
      // the parapet) flank a darker slit panel only .05 proud, so it reads as a recessed vertical slit; under the cap a stepped crown
      // course (10 → 10.5 → 11) over a thin dark shadow line. No signage.
      const fx = px - sx * 5
      for (const dz of [-1.35, 1.35]) stone.push({ m: xf(fx - sx * .125, 33.2, pz + dz, .55, 18.4, .7), c: gr })
      stone.push({ m: xf(fx - sx * .02, 33.2, pz, .14, 17.2, 2.1), c: slitC })
      stone.push({ m: xf(px, 42.7, pz, 10.06, .22, 9.56), c: shadeC })
      stone.push({ m: xf(px, 43.45, pz, 10.5, 1.06, 10), c: gr })
      stone.push({ m: xf(px, 45, pz, 11, 2, 10.5), c: gr })
      stone.push({ m: xf(px, 47.5, pz, 8, 3, 7.5), c: gr })
    }
    const g = H(px, BZ) - 1.5
    stone.push({ m: xf(px, (g + DECK - 1) / 2, BZ, 10, DECK - 1 - g, 2 * TRUSS_Z + 2), c: gr })
    stone.push({ m: xf(sx * (ARCH_L + 1), (ARCH_Y0 + 1 - 7) / 2, BZ, 6, ARCH_Y0 + 8, 2 * TRUSS_Z + 4), c: gr })
  }
  // harbour seawalls: south shore (scan to the first water), north shore in front of Glebe
  for (let x = -327; x <= 327; x += 6) {
    let z = -350
    while (z > -500 && harbourWater(x, z) <= 0) z -= .5
    if (z <= -500) continue
    const top = H(x, z + 2) + .05
    stone.push({ m: xf(x, (top - 5) / 2, z + .6, 6.05, top + 5, 1.6), c: sw })
  }
  // north quay wall just past the bridge (either side of the river mouth) and the river bank quays up to RIVER.wide. Faces QF m into the
  // water; exact 6 m blocks on 6 m centres (flush joints), the north rows starting at the bank face so the corner closes; pale coping
  // with a .02 m nosing on the water edge, a bollard on every second bank block. Nothing crosses the channel |x| < riverHW - QF.
  const lipC = col('#d8ccb2'), bolC = col('#3a3f40'), QZ = RIVER.z0 + QF, BF = RIVER.hw - QF
  for (let k = 0; BF + 6 * k + 6 <= 333; k++) for (const sd of [-1, 1]) {
    const x = sd * (BF + 3 + 6 * k)
    if (harbourWater(x, QZ + 1.5) <= 0) continue // islands / land in front: no wall
    const top = H(x, RIVER.z0 - 2) + .05
    stone.push({ m: xf(x, (top - 5) / 2, QZ - 1.1, 6, top + 5, 2.2), c: sw })
    stone.push({ m: xf(x, top + .08, QZ - .24, 6, .16, .52), c: lipC })
  }
  for (let z = RIVER.z0 - 4, k = 0; z > RIVER.wide - 3; z -= 6, k++) for (const sd of [-1, 1]) {
    const top = NGR(sd * (RIVER.hw + 3), z) + .05
    stone.push({ m: xf(sd * (BF + 1.1), (top - 5) / 2, z, 2.2, top + 5, 6), c: sw })
    stone.push({ m: xf(sd * (BF + .24), top + .08, z, .52, .16, 6), c: lipC })
    if (k % 2) steel.push({ m: xf(sd * (BF + .75), top + .45, z, .35, .7, .35), c: bolC })
  }
  // Bondi promenade wall (x ±148, top -3.9). BEACH-ACCESS: the run is opened on the x = 0 axis for the beach stair: two wall lengths
  // butt onto a threshold block whose top sits flush under the promenade walk (y0), with a low sandstone newel pier either side of the
  // opening on the wall line. Same section, same stone draw; the joints meet edge-to-edge (no coplanar faces).
  {
    const WH = BSTAIR.hw + BSTAIR.cw, wl = 148 - WH
    for (const s of [-1, 1]) {
      stone.push({ m: xf(s * (WH + wl / 2), -5.45, -261.9, wl, 3.1, .8), c: sw })
      stone.push({ m: xf(s * (BSTAIR.hw + BSTAIR.cw / 2), (-7 - 3.45) / 2, -261.9, BSTAIR.cw, 7 - 3.45, .8), c: sw }) // newel pier, top -3.45
    }
    stone.push({ m: xf(0, (-7 + BSTAIR.y0) / 2, -261.9, 2 * BSTAIR.hw, BSTAIR.y0 + 7, .8), c: sw }) // threshold under the walk
  }
  // Opera House podium on Bennelong Point, turned with the Opera slot (FX52-SHELL-VIEW): same box, 3 m past the footprint's sides and
  // 6 m past its ends in the slot frame
  stone.push({ m: at({ x: OPERA.x, y: 0, z: OPERA.z, yaw: OPERA.yaw }, 0, (OPERA.base - 3) / 2, 0, OPERA.width + 6, OPERA.base + 3, OPERA.length + 12), c: col('#cfa08a') })
  // PODIUM-STEPS: the long -X wall (slot frame) faces the approach down x = 0 (t21-24) and read as one bare box. Two fine sandstone
  // water-stair runs now descend from the deck to a landing stage over the harbour (lz 7.2 .. 28.8, all over water: the outer landing
  // edge stays ≥ 1.5 m off the seawall / railing, 6 m off the nearest bench, x ≥ -19.5 from the flight line), between stepped cheek
  // blocks. Each tread carries a pale nosing that overhangs its riser, with a dark shadow-line strip tucked under it, so the runs stay
  // legible as fine horizontal lines at distance. Box slices meet edge-to-edge (no coplanar visible faces); stone draw only.
  {
    const pf: Frame = { x: OPERA.x, y: 0, z: OPERA.z, yaw: OPERA.yaw }
    const PW = OPERA.width / 2 + 3, TOP = OPERA.base, RISE = .15, TREAD = .3, NST = 19, LAND = 1.9, FOOT = -3
    const stepC = col('#c6b089'), noseC = col('#dccaa6'), lineC = col('#7f6f54'), cheekC = col('#cdb994')
    /** Slot-frame box on the -X side: lateral i..o metres out from the slot axis, y0..y1, along the long axis a..b. */
    const pb = (i: number, o: number, y0: number, y1: number, a: number, b: number, c: THREE.Color) =>
      stone.push({ m: at(pf, -(i + o) / 2, (y0 + y1) / 2, (a + b) / 2, o - i, y1 - y0, b - a), c })
    const yk = (k: number) => TOP - (k + 1) * RISE
    const outer = (k: number) => (k < NST ? PW + (k + 1) * TREAD : PW + NST * TREAD + LAND)
    for (const [a, b] of [[7.2, 16.4], [19.6, 28.8]] as [number, number][]) {
      for (let k = 0; k <= NST; k++) {
        const y = yk(k), i = PW + k * TREAD, o = outer(k)
        pb(k ? i : PW - .3, o, FOOT, y, a, b, stepC) // tread slice (k = NST: landing stage, 1 m above the harbour)
        pb(k ? i : PW - .02, o + .025, y - .035, y + .01, a, b, noseC) // nosing, .025 proud of the riser below
        pb(o, o + .012, y - .085, y - .035, a, b, lineC) // shadow line under the nosing
      }
    }
    // cheek blocks either side of / between the runs: a high tier against the wall, a lower tier beside the lower steps, each capped
    // by a coping with a small overhang
    const T1 = PW + 3, T1Y = TOP - .1, T2 = outer(NST), T2Y = yk(9) + .2
    for (const [cz, w] of [[6.5, 1.4], [18, 3.2], [29.5, 1.4]] as [number, number][]) {
      const a = cz - w / 2, b = cz + w / 2
      pb(PW - .3, T1, FOOT, T1Y, a, b, cheekC)
      pb(T1, T2, FOOT, T2Y, a, b, cheekC)
      pb(PW - .3, T1 + .04, T1Y - .11, T1Y + .01, a - .04, b + .04, noseC)
      pb(T1, T2 + .04, T2Y - .11, T2Y + .01, a - .04, b + .04, noseC)
      pb(T2, T2 + .012, T2Y - .17, T2Y - .11, a, b, lineC)
    }
  }
  // street ends at the harbour: kerbs along every N-S street and across its end at the foreshore walk, a bollard pair on the walk
  // behind each end, then a stone coping + three-rail railing along the central seawall. All instances in existing draws (no new draw calls).
  const kerb: InstItem[] = [], kc = col('#b9b3a6'), rc = col('#4f5b57'), K = .22
  const inPod = (x: number, z: number) => inOpera(x, z, 4, 7)
  const KH = .22
  // FORESHORE-BOLLARD: pale collar band so the dark posts separate from the asphalt / walk behind them (steel draw, instance colour)
  const bolCollar = col('#d9d4c4'), bolDark = col('#2c3331')
  const kerbRun = (ax: number, az: number, bx: number, bz: number) => {
    const len = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.ceil(len / 3)), ex = (bx - ax) / len * K / 2, ez = (bz - az) / len * K / 2
    // KERB-SEAMS: shared joint stations (same x, z and H + .09 for both neighbours, so heights match at every butt joint)
    const px: number[] = [], py: number[] = [], pz: number[] = []
    for (let k = 0; k <= n; k++) { const x = ax + (bx - ax) * k / n, z = az + (bz - az) * k / n; px.push(x); pz.push(z); py.push(H(x, z) + .09) }
    const sl = len / n, pitch = (i: number) => Math.atan2(py[i + 1] - py[i], sl)
    // internal joints: square ends butt exactly on flat runs (no coplanar overlap); where the pitch changes, each end runs on just far
    // enough along its own axis ((h / 2) tan(Δ / 2)) to close the wedge on the convex side, so slopes never open a gap
    const jx = (k: number) => KH / 2 * Math.tan(Math.abs(pitch(k) - pitch(k - 1)) / 2)
    for (let i = 0; i < n; i++) {
      const x0 = px[i], z0 = pz[i], x1 = px[i + 1], z1 = pz[i + 1]
      if (inPod((x0 + x1) / 2, (z0 + z1) / 2)) continue
      let y0 = py[i], y1 = py[i + 1]
      const dl = Math.hypot(sl, y1 - y0), ux = (x1 - x0) / dl, uy = (y1 - y0) / dl, uz = (z1 - z0) / dl
      let sx = x0, sz = z0, tx = x1, tz = z1
      // run ends: half a kerb width past the end (horizontal), so the end kerb still closes the outer corners with the side kerbs
      if (i === 0) { sx -= ex; sz -= ez } else { const e = jx(i); sx -= ux * e; y0 -= uy * e; sz -= uz * e }
      if (i === n - 1) { tx += ex; tz += ez } else { const e = jx(i + 1); tx += ux * e; y1 += uy * e; tz += uz * e }
      kerb.push({ m: beam(sx, y0, sz, tx, y1, tz, K, KH), c: kc })
    }
  }
  for (const x of NS) {
    const hw = streetHW(x)
    // KERB-SYNC: same cuts as the N-S footpaths (CROSSWALK-GAPS: cross street z -325 ± 3.5, Campbell Pde edge z -292), less the half
    // kerb width kerbRun adds past each end, so both side kerbs stop flush at the E-W road edges (corner returns) on both sides of
    // the crossing; the FS.in end keeps its overlap with the end kerb
    for (const s of [-1, 1]) for (const [a, b] of spans([-325], 3.5 + K / 2, FS.in, -288 - 4 - K / 2)) {
      const kx = x + s * hw, zi = XING.z0 + XING.flare, zo = XING.z1 - XING.flare
      if (x || !(b > zi && a < zo)) { kerbRun(kx, b, kx, a); continue }
      // BONDI-CROSSING: kerb runs end exactly at the ramp wings (kerbRun adds K / 2 past each end), the wings slope from the full
      // kerb top down to XING.kerbTop at the ramp, and the ramp itself is kerb-free (flush). Butt joints only, no coplanar overlaps.
      kerbRun(kx, b, kx, zi + K / 2)
      kerbRun(kx, zo - K / 2, kx, a)
      const ky = (z: number, top: number) => H(kx, z) + top - KH / 2
      kerb.push({ m: beam(kx, ky(zi, .2), zi, kx, ky(XING.z0, XING.kerbTop), XING.z0, K, KH), c: kc })
      kerb.push({ m: beam(kx, ky(XING.z1, XING.kerbTop), XING.z1, kx, ky(zo, .2), zo, K, KH), c: kc })
    }
    kerbRun(x - hw, FS.in, x + hw, FS.in)
    if (inPod(x, FS.in)) continue
    for (const s of [-1, 1]) {
      const bx = x + s * (hw - 1.3), by = H(bx, -363.3) + .12 // walk surface under the post
      steel.push({ m: xf(bx, by + .45, -363.3, .2, .9, .2), c: rc }) // shaft y + 0 .. .9 (unchanged)
      // FORESHORE-BOLLARD: foot flange seated 1 cm into the walk, thin light collar high on the shaft, stepped cap (wide drip tier,
      // narrower crown) so the silhouette reads as a turned / bevelled head instead of a plain box. Steel instances only (no new draw).
      steel.push({ m: xf(bx, by + .02, -363.3, .3, .06, .3), c: bolDark }) // flange y - .01 .. + .05
      steel.push({ m: xf(bx, by + .74, -363.3, .214, .05, .214), c: bolCollar }) // collar y + .715 .. .765
      steel.push({ m: xf(bx, by + .915, -363.3, .25, .05, .25), c: rc }) // cap drip tier y + .89 .. .94
      steel.push({ m: xf(bx, by + .96, -363.3, .17, .05, .17), c: bolDark }) // crown y + .935 .. .985
    }
  }
  // QUAY-LANDING kerbs: both road edges (x0 .. x1), the landing's landward edge across the road end (the step up from the road) and
  // the landing's two side edges out to the quay. Butt-jointed 3 m pieces (no coplanar overlaps), each reaching from its top down
  // below the ground, so the floating road / landing edges never show. Plain-draw instances only (no new draw calls).
  {
    const { z, hw, x0, x1, x2, walk: W } = QL, HW = hw + W
    const kb = (ax: number, az: number, bx: number, bz: number, top: (x: number, z: number) => number) => {
      const len = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.ceil(len / 3))
      for (let i = 0; i < n; i++) {
        const xa = ax + (bx - ax) * i / n, za = az + (bz - az) * i / n, xb = ax + (bx - ax) * (i + 1) / n, zb = az + (bz - az) * (i + 1) / n
        const ta = top(xa, za), tb = top(xb, zb), bot = Math.min(H(xa, za), H(xb, zb), Math.min(ta, tb) - .22) - .05
        const h = Math.max(ta, tb) - bot
        kerb.push({ m: beam(xa, ta - h / 2, za, xb, tb - h / 2, zb, K, h), c: kc })
      }
    }
    const roadTop = (x: number, zz: number) => qlRoadY(x, zz) + .13, landTop = () => QL_Y + .03
    for (const s of [-1, 1]) {
      kb(x0, z + s * (hw + K / 2), x1 - K / 2, z + s * (hw + K / 2), roadTop)
      kb(x1 + K / 2, z + s * (HW + K / 2), x2, z + s * (HW + K / 2), landTop)
    }
    kb(x1, z - HW - K, x1, z + HW + K, landTop)
  }
  const rp: [number, number, number][] = []
  for (let x = FS.x0; x <= FS.x1 + 1e-6; x += 3) { const z = railZ(x); rp.push([x, H(x, z) + .12, z]) }
  // QUAY-POSTS: near the camera street (|x| ≤ 30) each post gets a dark base shoe seated on the coping top (y + .16: thin plate plus a
  // short collar) and a low end cap over the post / top-rail head (y + 1.115 .. 1.15), aligned to the railing line. Steel instances
  // only (no new draw), all under 1.15 m so the horizon line stays clear.
  const shoeC = col('#2c3331')
  rp.forEach(([x, y, z], i) => {
    steel.push({ m: xf(x, y + .62, z, .07, .96, .07), c: rc }) // post on the coping (y + .14 .. y + 1.1)
    if (Math.abs(x) <= 30) {
      const yaw = -Math.atan(.075 * Math.cos(x * .05)) // railZ tangent
      steel.push({ m: xf(x, y + .175, z, .17, .04, .17, yaw), c: shoeC }) // plate y + .155 .. .195 (seated in the coping top)
      steel.push({ m: xf(x, y + .22, z, .1, .12, .1, yaw), c: shoeC }) // collar y + .16 .. .28
      steel.push({ m: xf(x, y + 1.1325, z, .1, .035, .1, yaw), c: shoeC }) // end cap over post + top rail head
    }
    if (!i) return
    const [px, py, pz] = rp[i - 1], l = Math.hypot(x - px, z - pz), ex = (x - px) / l * .06, ez = (z - pz) / l * .06
    stone.push({ m: beam(px - ex, py + .04, pz - ez, x + ex, y + .04, z + ez, .36, .24), c: sw }) // coping: walk level -.08 .. +.16
    for (const [dy, t] of [[1.08, .07], [.62, .045], [.28, .045]] as [number, number][]) steel.push({ m: beam(px, py + dy, pz, x, y + dy, z, t, t), c: rc })
  })
  // QUAY-SEATING: a few timber slat benches facing the water on the widest stretches of the central promenade (≈ 6 m between the
  // walk's landward edge and the railing, around the railZ troughs at x ≈ -31 / 94). Clear of the street ends (x 0 / 70 plus their
  // footpaths), the Opera podium (x < -56) and the x = 0 camera street; front edge 2 m behind the railing, ≥ 3.5 m free behind.
  // Slats in the plain draw (with the kerbs), legs / frames in the steel draw: no new draw calls; everything under .9 m.
  const timber: InstItem[] = [], benchMetal = col('#2f3634'), SLAT = ['#8a6a48', '#7d5f40', '#94724f'].map(col)
  for (const bx of [-36, -24, 84, 96]) {
    if (inOpera(bx, railZ(bx) + 2.2, 9, 9)) continue // never inside / against the (turned) Opera podium
    const yaw = -Math.atan(.075 * Math.cos(bx * .05)), c = Math.cos(yaw), s = Math.sin(yaw), bz = railZ(bx) + 2.2
    const f: Frame = { x: bx, z: bz, yaw, y: Math.min(H(bx - .8 * c, bz + .8 * s), H(bx, bz), H(bx + .8 * c, bz - .8 * s)) + .12 }
    // seat: three slats (top at y + .45), back: two slats leaning back (rx .2) toward the landward side (+lz)
    const lzs = [-.15, 0, .15], lys = [.6, .76]
    for (let k = 0; k < lzs.length; k++) timber.push({ m: at(f, 0, .4325, lzs[k], 1.8, .035, .12), c: SLAT[(k + Math.abs(bx)) % 3] })
    for (let k = 0; k < lys.length; k++) timber.push({ m: at(f, 0, lys[k], .24 + (lys[k] - .5) * .2, 1.8, .1, .03, .2), c: SLAT[(k + 1 + Math.abs(bx)) % 3] })
    for (const sd of [-1, 1]) {
      const lx = sd * .72
      steel.push({ m: at(f, lx, .1825, -.17, .05, .385, .05), c: benchMetal }) // front leg (1 cm into the walk) .. seat bearer
      steel.push({ m: at(f, lx, .1825, .2, .05, .385, .05), c: benchMetal }) // back leg
      steel.push({ m: at(f, lx, .395, .03, .05, .04, .52), c: benchMetal }) // seat bearer under the slats, running back under the upright
      steel.push({ m: at(f, lx, .63, .3, .05, .48, .04, .2), c: benchMetal }) // back upright (foot in the bearer) behind the back slats
    }
  }
  // owner 12/24: park benches along both river quays behind the bridge, facing the water
  for (let bz = -500; bz > -1500; bz -= 26) for (const sd of [-1, 1]) {
    if (sd < 0 && bz > -660) continue // the left bank stays open for the turn / GlebeHome
    const bx = sd * (RIVER.hw + 4.5), yaw = sd * Math.PI / 2
    const f: Frame = { x: bx, z: bz, yaw, y: H(bx, bz) + .12 }
    for (let k = 0; k < 3; k++) timber.push({ m: at(f, 0, .4325, [-.15, 0, .15][k], 1.8, .035, .12), c: SLAT[(k + Math.abs(bz)) % 3 | 0] })
    for (let k = 0; k < 2; k++) timber.push({ m: at(f, 0, [.6, .76][k], .24 + ([.6, .76][k] - .5) * .2, 1.8, .1, .03, .2), c: SLAT[(k + 1) % 3] })
    for (const sx of [-1, 1]) {
      const lx = sx * .72
      steel.push({ m: at(f, lx, .1825, -.17, .05, .385, .05), c: benchMetal })
      steel.push({ m: at(f, lx, .1825, .2, .05, .385, .05), c: benchMetal })
      steel.push({ m: at(f, lx, .395, .03, .05, .04, .52), c: benchMetal })
      steel.push({ m: at(f, lx, .63, .3, .05, .48, .04, .2), c: benchMetal })
    }
  }
  // BEACH-ACCESS: broad timber stair (t13) from the promenade through the wall opening down to the sand, on the x = 0 axis of the
  // park's grass path. Rise / count are fitted to the analytic sand under the foot (highest sample across the flight, so no tread is
  // buried; the last riser runs on into the lowest). Each step: a riser board tucked under the tread above, a tread of two boards with
  // a narrow gap and a nosing .025 proud of the riser below. Stepped sandstone cheek walls either side (.15 over the treads) carry
  // posts and a top + mid handrail. Timber in the plain draw (with the bench slats), cheeks in the stone draw, rails in the steel draw:
  // no new draw calls. Everything stays under the promenade level + 1 m, below the park ground the flight line passes over.
  {
    const { hw, cw, z0, y0, tread: T } = BSTAIR
    const sand = (z: number) => {
      let lo = Infinity, hi = -Infinity
      for (let x = -hw - cw; x <= hw + cw + 1e-6; x += .5) { const h = H(x, z); lo = Math.min(lo, h); hi = Math.max(hi, h) }
      return [lo, hi] as const
    }
    let n = Math.max(2, Math.round((y0 - sand(z0 + 3.5)[1]) / BSTAIR.rise))
    for (let it = 0; it < 4; it++) n = Math.max(2, Math.round((y0 - sand(z0 + (n - 1) * T)[1]) / BSTAIR.rise))
    const zf = z0 + (n - 1) * T, [fLo, fHi] = sand(zf), R = (y0 - fHi) / n
    const bot = Math.min(fLo, sand(zf + .4)[0]) - .6
    const yk = (k: number) => y0 - (k + 1) * R // tread k top (k = 0 .. n - 2); k = n - 1 is the sand at the foot
    const TW = ['#9c8a6c', '#8f7d60', '#a59372', '#94825f'].map(col), cheekC = col('#c4b294')
    const RB = .03, NOSE = .025, BT = .05
    for (let k = 0; k < n; k++) {
      const zr = z0 + k * T, top = k ? y0 - k * R - BT : y0, rbot = k < n - 1 ? y0 - (k + 1) * R - BT - .05 : fLo - .3
      timber.push({ m: xf(0, (top + rbot) / 2, zr + RB / 2, 2 * hw, top - rbot, RB), c: TW[(k + 1) % TW.length] }) // riser
      if (k < n - 1) {
        const y = yk(k), za = zr + RB, zb = zr + T + RB + NOSE, bw = (zb - za) / 2 - .004
        for (let b = 0; b < 2; b++) timber.push({ m: xf(0, y - BT / 2, za + (b + .5) * (zb - za) / 2, 2 * hw, BT, bw), c: TW[(k * 2 + b) % TW.length] })
        for (const s of [-1, 1]) stone.push({ m: xf(s * (hw + cw / 2), (bot + y + .15) / 2, zr + T / 2, cw, y + .15 - bot, T), c: cheekC })
      } else for (const s of [-1, 1]) stone.push({ m: xf(s * (hw + cw / 2), (bot + fHi + .15) / 2, zr + .2, cw, fHi + .15 - bot, .4), c: cheekC }) // foot block
    }
    // handrail posts on the cheek tops (every 4th step + the foot block), top rail .85 m over the cheek, mid rail at .4
    const posts: [number, number][] = []
    for (let k = 0; k < n - 1; k += 4) posts.push([z0 + (k + .5) * T, yk(k) + .15])
    posts.push([zf + .2, fHi + .15])
    for (const s of [-1, 1]) {
      const px = s * (hw + cw / 2)
      for (const [pz, py] of posts) steel.push({ m: xf(px, py + .42, pz, .07, .86, .07), c: rc }) // 1 cm into the cheek coping
      const [az, ay] = posts[0], [bz, by] = posts[posts.length - 1]
      steel.push({ m: beam(px, ay + .85, az - .1, px, by + .85, bz + .1, .06, .06), c: rc })
      steel.push({ m: beam(px, ay + .4, az, px, by + .4, bz, .04, .04), c: rc })
    }
  }
  // FX52-WAKE: the distant ferry itself (FERRY): a small double-deck harbour ferry built from boxes in the ferry's own frame (bow =
  // local -Z, y measured from the waterline). Dark green hull with stepped bow / stern blocks and a pale sheer strake, cream main and
  // upper cabins with dark window bands standing just proud of the walls, deck slab, roof, wheelhouse, funnel and mast. Parts are let
  // into each other (no coplanar visible faces). Rides in the existing plain-box draw with the kerbs / bench slats: no new draw calls.
  const ferry: InstItem[] = []
  {
    const ff: Frame = { x: FERRY.x, y: SEA_H, z: FERRY.z, yaw: FERRY.yaw }
    const hullC = col('#1f4a36'), creamC = col('#e6dcc0'), glassC = col('#1c2a30'), roofC = col('#c9ccc8'), funC = col('#c9a04a'), blkC = col('#1a1c1c')
    /** Box centred on the keel line: lz along the hull, y0..y1 above the waterline, w across, l along. */
    const fb = (lz: number, y0: number, y1: number, w: number, l: number, c: THREE.Color) => ferry.push({ m: at(ff, 0, (y0 + y1) / 2, lz, w, y1 - y0, l), c })
    fb(0, -.8, 1.2, FERRY.beam, 21, hullC) // hull
    fb(-11.4, -.76, 1.16, 4.4, 2.4, hullC) // bow shoulder
    fb(-13, -.72, 1.12, 2.2, 1.4, hullC) // stem
    fb(10.9, -.76, 1.16, 5, 1.6, hullC) // stern
    fb(0, 1.02, 1.27, FERRY.beam + .12, 21.06, creamC) // sheer strake
    fb(.3, 1.1, 3.65, 5.6, 17, creamC) // main-deck cabin
    fb(.3, 2.2, 3, 5.66, 15, glassC) // main-deck window band (sides)
    fb(.2, 3.6, 3.8, 6.2, 18.4, hullC) // upper deck slab
    fb(-.5, 3.75, 5.85, 4.6, 11, creamC) // upper cabin
    fb(-.5, 4.5, 5.2, 4.66, 9.6, glassC) // upper window band (sides)
    fb(-.5, 5.8, 5.95, 5, 12, roofC) // roof
    fb(-4.2, 5.9, 7.5, 2.6, 2.6, creamC) // wheelhouse
    fb(-4.2, 6.7, 7.25, 2.66, 2.66, glassC) // wheelhouse windows (all round)
    fb(-4.2, 7.5, 7.62, 3, 3, roofC) // wheelhouse roof
    fb(1.6, 5.9, 8.1, 1.3, 1.8, funC) // funnel
    fb(1.6, 7.75, 8.15, 1.34, 1.84, blkC) // funnel top band
    fb(-4.2, 7.6, 9.4, .12, .12, blkC) // mast
  }
  return { steel, stone, kerb, timber, ferry }
}

/* ------------------------------------------------------------------ Opera House (GLB slot, procedural fallback) */
/** World → Opera-slot frame (metric, y 0 = podium deck) and fitted model height; shared by every patched shell material. */
const OP_U = { inv: { value: new THREE.Matrix4() }, h: { value: 20 } }
/**
 * Shell skin on top of the model's own material (geometry, axes and fit untouched; same draws, one extra program):
 *   curvature  normals bowed sphere-like (crest tilts skyward, foot outward) and each lid between ribs bowed convex,
 *              so a flat GLB facet shades as a curved shell instead of a flat grey triangle;
 *   ribs       a fan of rib joints along the steepest-ascent lines, widening with height;
 *   tiles      glossy off-white tiles with buff matte chevron borders per lid, filtered to an averaged cream tone at distance;
 *   light      foot / underside occlusion, sun-direction backlight rim (shells against the sun glow at their edges), faint sky fill.
 * Only bright, opaque fragments above the deck are affected (podium, glazing and dark parts keep the original look).
 */
const SHELL_SKIN = new WeakMap<THREE.Material, THREE.Material>()
function shellSkin(src: THREE.Material) {
  const hit = SHELL_SKIN.get(src)
  if (hit) return hit
  if (src.transparent) { SHELL_SKIN.set(src, src); return src }
  const s = src as THREE.MeshStandardMaterial & { color?: THREE.Color; map?: THREE.Texture | null }
  const m = s.isMeshStandardMaterial ? s.clone() : new THREE.MeshStandardMaterial({ color: s.color ?? WHITE, map: s.map ?? null, side: src.side })
  m.customProgramCacheKey = () => 'syd-opera-shell2'
  m.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, { uOpInv: OP_U.inv, uOpH: OP_U.h, uTop: skyUniforms.uTop, uHorizon: skyUniforms.uHorizon, uSun: skyUniforms.uSun, uSunColor: skyUniforms.uSunColor })
    // OPERA-AXIS-NORMAL: normals go through the inverse transpose of each linear part (cofactor matrix = det · M⁻ᵀ, sign-corrected for
    // mirrors, renormalized per stage so tiny GLB fits never underflow), so the anisotropic fallback sails (scale [w/2, h, l]) and any
    // non-uniform instance / GLB node scale keep true surface normals; zero stays zero for the face-normal fallback in the fragment
    sh.vertexShader = `varying vec3 vOpW; varying vec3 vOpN;
vec3 opCofN_(mat3 m, vec3 n){
  vec3 r = mat3(cross(m[1], m[2]), cross(m[2], m[0]), cross(m[0], m[1])) * n;
  r *= dot(m[0], cross(m[1], m[2])) < 0. ? -1. : 1.;
  float l = dot(r, r);
  return l > 0. ? r * inversesqrt(l) : r;
}
` + sh.vertexShader.replace('#include <worldpos_vertex>', `#include <worldpos_vertex>
      vec4 opw_ = vec4(transformed, 1.); vec3 opn_ = objectNormal;
      #ifdef USE_INSTANCING
        opw_ = instanceMatrix * opw_; opn_ = opCofN_(mat3(instanceMatrix), opn_);
      #endif
      vOpW = (modelMatrix * opw_).xyz; vOpN = opCofN_(mat3(modelMatrix), opn_);`)
    sh.fragmentShader = 'varying vec3 vOpW; varying vec3 vOpN; uniform mat4 uOpInv; uniform float uOpH; uniform vec3 uTop, uHorizon, uSun, uSunColor;\n' + NOISE + SKY_SUN_GLSL + sh.fragmentShader
      .replace('#include <color_fragment>', /* glsl */ `#include <color_fragment>
      vec3 opP_ = (uOpInv * vec4(vOpW, 1.)).xyz;
      float opH_ = opP_.y, opHn_ = clamp(opH_ / max(uOpH, 1.), 0., 1.);
      vec3 opV_ = normalize(cameraPosition - vOpW);
      // OPERA-DERIVATIVE: the screen-space face normal degenerates (zero / near-parallel derivatives) on thin silhouette triangles and
      // sub-pixel facets, where normalize() would return NaN. The cross product is only trusted when it is non-negligible relative to the
      // pixel footprint (sin of the derivative angle > 1e-3); otherwise the smooth normal stands in, then the view vector if the mesh has
      // no normals. A smooth normal that already faces the viewer is never flipped by an unreliable facet.
      vec3 opDx_ = dFdx(vOpW), opDy_ = dFdy(vOpW), opFc_ = cross(opDx_, opDy_);
      float opFl_ = dot(opFc_, opFc_);
      bool opFok_ = opFl_ > max(dot(opDx_, opDx_) * dot(opDy_, opDy_) * 1e-6, 1e-30);
      bool opSok_ = dot(vOpN, vOpN) > 1e-8;
      vec3 opFN_ = opFok_ ? opFc_ * inversesqrt(opFl_) : (opSok_ ? normalize(vOpN) : opV_);
      opFN_ *= sign(dot(opFN_, opV_) + 1e-5);
      vec3 opN_ = opSok_ ? normalize(vOpN) : opFN_;
      if (dot(opN_, opFN_) < 0. && dot(opN_, opV_) < 0.) opN_ = -opN_;
      float opLum_ = dot(diffuseColor.rgb, vec3(.2126, .7152, .0722));
      float opM_ = smoothstep(1.2, 3.2, opH_) * smoothstep(.05, .16, opLum_);
      // horizontal surface tangent (rib-crossing direction); rib fan coordinate widens toward the crest
      vec2 opT2_ = vec2(-opN_.z, opN_.x); float opTl_ = length(opT2_);
      vec3 opTw_ = opTl_ > 1e-3 ? vec3(opT2_.x, 0., opT2_.y) / opTl_ : vec3(1., 0., 0.);
      float opU_ = dot(opP_, mat3(uOpInv) * opTw_);
      float opRc_ = opU_ / (2.4 * (1. + .45 * opHn_));
      // SHELL-AA: footprints floored so grazing / quantized UVs never hand smoothstep equal edges (undefined result)
      float opRw_ = max(fwidth(opRc_), 1e-4), opRf_ = 1. - smoothstep(.12, .45, opRw_);
      float opPf_ = fract(opRc_) - .5;
      float opRib_ = (1. - smoothstep(.03, .03 + opRw_ * 1.2, .5 - abs(opPf_))) * opRf_;
      // chevron lids: buff matte borders pointing up the shell, glossy tiles between
      float opC_ = opH_ / 1.1 - (.5 - abs(opPf_)) * 2.;
      float opCw_ = max(fwidth(opC_), 1e-4), opFracTile_ = fract(opC_);
      float opFt_ = 1. - smoothstep(.15, .5, opCw_);
      float opBd_ = 1. - smoothstep(.07, .07 + opCw_ * 1.3, min(opFracTile_, 1. - opFracTile_));
      vec2 opTq_ = vec2(opU_, opH_) * 4.;
      float opTf_ = 1. - smoothstep(.2, .6, max(fwidth(opTq_.x), fwidth(opTq_.y)));
      // FX52-SAIL-CONTRAST: the tile albedo came down from (.89, .85, .75), which clipped to flat white in full sun at t21
      vec3 opWh_ = vec3(.76, .73, .65), opBf_ = vec3(.6, .54, .39); // linear: glossy off-white, buff matte
      vec3 opCol_ = mix(opWh_ * (1. + .05 * (h21(floor(opTq_)) - .5) * opTf_), opBf_, opBd_);
      opCol_ = mix(mix(opWh_, opBf_, .2), opCol_, opFt_);
      opCol_ *= 1. - .2 * opRib_;
      opCol_ *= 1. - .07 * smoothstep(.55, .85, n21(vec2(opU_ * .6, opH_ * .08))) * (1. - opHn_); // faint weathering low on the shells
      opCol_ *= mix(.54, 1., smoothstep(1., 6., opH_)); // foot occlusion where the shells meet the podium (deeper, reaching higher)
      opCol_ *= mix(.78, 1., smoothstep(-.6, .15, opN_.y)); // undersides of the overhanging lips
      // FX52-SAIL-CONTRAST: curved ceramic gradient. The same sphere-like bow the normal hook applies (crest skyward, each lid convex)
      // is evaluated here against the sun as a wrapped term, so even a flat GLB facet grades continuously from a full-tone sunlit crown
      // through a cooler blue-grey shaded flank instead of one clipped white plane. A height ramp keeps the lower shell a tone under
      // the crest (roofs read apart from the pale sandstone podium), and the tile tone falls off toward grazing silhouettes so the
      // shell edge holds a line against the bright sky. Albedo only, shell fragments only (opM_); smooth in position, no new derivatives.
      {
        vec3 opGL_ = skySunDir(uSun, uHorizon);
        vec3 opGn_ = normalize(opN_ + opTw_ * opPf_ * .42 * opRf_ + vec3(0., 1., 0.) * (opHn_ - .4) * .5);
        float opGw_ = smoothstep(.16, .86, dot(opGn_, opGL_) * .5 + .5);
        opCol_ *= mix(vec3(.86, .87, .88), vec3(1.), opGw_); // the lights already shade this flank: a strong blue tint here turned the cream tiles navy
        opCol_ *= mix(.82, 1., smoothstep(.05, .8, opHn_));
        float opGv_ = 1. - clamp(dot(opGn_, opV_), 0., 1.);
        opCol_ *= 1. - .24 * opGv_ * opGv_ * mix(1., .5, opGw_);
      }
      diffuseColor.rgb = mix(diffuseColor.rgb, opCol_, opM_);
      float opBdR_ = opBd_ * opFt_;`)
      .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
      roughnessFactor = mix(roughnessFactor, mix(.28, .62, opBdR_), opM_); metalnessFactor = mix(metalnessFactor, 0., opM_);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      {
        vec3 nw_ = normalize((vec4(normal, 0.) * viewMatrix).xyz);
        vec3 nb_ = normalize(nw_ + opTw_ * opPf_ * .42 * opRf_ * sign(dot(nw_, opN_) + 1e-5) + vec3(0., 1., 0.) * (opHn_ - .4) * .5);
        normal = normalize(mix(normal, (viewMatrix * vec4(nb_, 0.)).xyz, opM_));
      }`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      {
        vec3 L_ = skySunDir(uSun, uHorizon), sc_ = skySunTint(uSunColor, uHorizon);
        vec3 nw_ = normalize((vec4(normal, 0.) * viewMatrix).xyz);
        float fr_ = pow(1. - clamp(dot(nw_, opV_), 0., 1.), 3.);
        float back_ = pow(max(dot(-opV_, L_), 0.), 3.);
        totalEmissiveRadiance += opM_ * diffuseColor.rgb * (sc_ * back_ * (fr_ * .45 + .05) + uTop * max(nw_.y, 0.) * .05 + mix(uHorizon, vec3(1., .95, .86), .6) * .3 * (1. - smoothstep(-.1, .5, dot(nw_, L_)))); // sky / harbour bounce on the shaded tiles
      }`)
  }
  SHELL_SKIN.set(src, m)
  return m
}
let shellMat: THREE.Material | null = null
const SAILS: [number, number, number, number, number][] = [ // local (steps toward -Z): x, z, width, height, length
  [-6, 14, 9, 20, 12], [-6, 3, 8, 16, 10], [-6, -6, 6, 11, 8], [7, 12, 8, 17, 11], [7, 2, 7, 13, 9], [7, -6, 5, 9, 7], [-15, -14, 4, 7, 5],
]
/** OPERA-HEIGHT: fitted height of the procedural sails (tallest SAILS entry), bound to OP_U.h whenever the fallback is shown. */
const OP_FALLBACK_H = Math.max(...SAILS.map(s => s[3]))
function OperaFallback() {
  shellMat ??= shellSkin(new THREE.MeshStandardMaterial({ color: '#f2efe6', roughness: .35, side: THREE.DoubleSide }))
  // OPERA-HEIGHT: bound at commit (before the frame draws), so a suspense fallback or a failed GLB load never keeps a stale measured height
  useLayoutEffect(() => { OP_U.h.value = OP_FALLBACK_H }, [])
  return <>{SAILS.map(([x, z, w, h, l], i) => <mesh key={i} geometry={G.shell} material={shellMat!} position={[x, 0, z]} scale={[w / 2, h, l]} castShadow receiveShadow />)}</>
}
const UNIT_AX = [new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1)]
/**
 * Rotation that brings the actual GLB into the slot contract, measured from its vertices (sampled, ≤ 40k, once per load):
 *   up    = the clearly shortest extent (the complex is long and low: 183 × 120 × 67 m), signed so the broad podium/foot slice is at the bottom;
 *   long  = the longer horizontal extent → Z, so the camera (east of Bennelong Point, looking west at t25–31) sees the shell rows broadside as
 *           overlapping fans instead of end-on, where each shell collapses into a pointed horn;
 *   sign  = the shell mass (upper 60 % of the height) sits north of the unroofed forecourt steps → +Z (steps toward -Z).
 * Ambiguous cases keep the model's own axes, so an already-conforming GLB gets the identity.
 */
function operaAxes(root: THREE.Object3D) {
  const R = new THREE.Matrix4(), meshes: THREE.Mesh[] = []
  root.traverse(o => { const m = o as THREE.Mesh; if (m.isMesh && m.geometry?.getAttribute('position')) meshes.push(m) })
  const total = meshes.reduce((n, m) => n + m.geometry.getAttribute('position').count, 0)
  if (total < 32) return R
  const stride = Math.max(1, Math.ceil(total / 40000)), P: number[] = [], v = new THREE.Vector3()
  for (const m of meshes) {
    const a = m.geometry.getAttribute('position')
    for (let i = 0; i < a.count; i += stride) { v.fromBufferAttribute(a, i).applyMatrix4(m.matrixWorld); P.push(v.x, v.y, v.z) }
  }
  const n = P.length / 3, lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity]
  for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) { const c = P[i * 3 + k]; if (c < lo[k]) lo[k] = c; if (c > hi[k]) hi[k] = c }
  const ext = [0, 1, 2].map(k => Math.max(hi[k] - lo[k], 1e-6))
  const mi = ext.indexOf(Math.min(...ext)), up = mi !== 1 && ext[mi] < ext[1] * .85 ? mi : 1
  const [h0, h1] = [0, 1, 2].filter(k => k !== up), pref = h0 === 2 || h1 === 2 ? 2 : h1, other = pref === h0 ? h1 : h0
  const long = ext[other] > ext[pref] * 1.08 ? other : pref, lat = 3 - up - long
  /** Horizontal footprint area of the 12 % slice at one end of the up axis. */
  const slice = (top: boolean) => {
    const cut = top ? hi[up] - ext[up] * .12 : lo[up] + ext[up] * .12
    let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity
    for (let i = 0; i < n; i++) {
      const c = P[i * 3 + up]
      if (top ? c < cut : c > cut) continue
      const a = P[i * 3 + long], b = P[i * 3 + lat]
      a0 = Math.min(a0, a); a1 = Math.max(a1, a); b0 = Math.min(b0, b); b1 = Math.max(b1, b)
    }
    return a1 > a0 ? (a1 - a0) * (b1 - b0) : 0
  }
  const us = slice(true) > slice(false) * 1.3 ? -1 : 1
  let sum = 0, cnt = 0
  for (let i = 0; i < n; i++) {
    const c = P[i * 3 + up], h = us > 0 ? c - lo[up] : hi[up] - c
    if (h > ext[up] * .4) { sum += P[i * 3 + long]; cnt++ }
  }
  const off = cnt ? sum / cnt - (lo[long] + hi[long]) * .5 : 0
  const ls = Math.abs(off) > ext[long] * .03 ? Math.sign(off) : 1
  const u = UNIT_AX[up].clone().multiplyScalar(us), l = UNIT_AX[long].clone().multiplyScalar(ls), a = new THREE.Vector3().crossVectors(u, l)
  return R.makeBasis(a, u, l).transpose() // rows a, u, l: maps the model's lateral / up / long axes onto X / Y / Z (proper rotation, never a mirror)
}
/**
 * OPERA-RELEASE: mounted-user count per owned shell clone (SHELL_SKIN values that differ from their source, i.e. opaque clones made
 * here). On the last release the clone's GPU program is freed with material.dispose() only: cached GLB source geometries, transparent
 * originals (mapped to themselves, never counted) and the maps shared with the cached GLB are left alone. The clone stays in SHELL_SKIN,
 * so re-entry reuses it and three re-initializes it on the next draw. Disposal waits a microtask, so an immediate remount (StrictMode,
 * remount in the same commit) re-acquires first and nothing is freed.
 */
const SHELL_REFS = new Map<THREE.Material, number>()
function shellRetain(owned: Set<THREE.Material>) {
  owned.forEach(m => SHELL_REFS.set(m, (SHELL_REFS.get(m) ?? 0) + 1))
  return () => {
    const free: THREE.Material[] = []
    owned.forEach(m => {
      const n = (SHELL_REFS.get(m) ?? 1) - 1
      if (n > 0) SHELL_REFS.set(m, n)
      else { SHELL_REFS.delete(m); free.push(m) }
    })
    if (free.length) queueMicrotask(() => free.forEach(m => { if (!SHELL_REFS.has(m)) m.dispose() }))
  }
}
/** GLB fitted into the OPERA footprint (contract: origin = ground centre, forward -Z, 1 unit = 1 m); `scale` tunes on top of the fit.
 *  The model's real axes are measured first (operaAxes), then it is fitted, centred and seated on the podium deck; the tuned scale is
 *  capped so the footprint never overhangs the podium (1 m margin each side, 5 m at the ends). */
function OperaGlb({ path, scale = 1 }: { path: string; scale?: number }) {
  const { scene } = useGLTF(import.meta.env.BASE_URL + path)
  const { obj, h, owned } = useMemo(() => {
    const owned = new Set<THREE.Material>()
    const skin = (src: THREE.Material) => { const m = shellSkin(src); if (m !== src) owned.add(m); return m }
    const inner = scene.clone(true)
    inner.updateMatrixWorld(true)
    const orient = new THREE.Group()
    orient.quaternion.setFromRotationMatrix(operaAxes(inner))
    orient.add(inner)
    orient.updateMatrixWorld(true)
    const b = new THREE.Box3().setFromObject(orient), s = b.getSize(new THREE.Vector3())
    const sx = Math.max(s.x, 1e-3), sz = Math.max(s.z, 1e-3)
    const k = Math.min(Math.min(OPERA.width / sx, OPERA.length / sz) * scale, (OPERA.width + 4) / sx, (OPERA.length + 10) / sz)
    inner.traverse(o => {
      const me = o as THREE.Mesh
      if (!me.isMesh) return
      me.castShadow = true; me.receiveShadow = true
      me.material = Array.isArray(me.material) ? me.material.map(skin) : skin(me.material) // clone's slots only; the cached GLB keeps its materials
    })
    const g = new THREE.Group()
    g.add(orient)
    g.scale.setScalar(k)
    // 2 cm into the deck: no hairline of sky between the shells' feet and the podium coping
    g.position.set(-(b.min.x + b.max.x) * .5 * k, -b.min.y * k - .02, -(b.min.z + b.max.z) * .5 * k)
    return { obj: g, h: s.y * k, owned }
  }, [scene, scale])
  // OPERA-RELEASE: GPU release of the opaque shell clones this primitive draws, once their last user unmounts (see shellRetain)
  useEffect(() => shellRetain(owned), [owned])
  // OPERA-HEIGHT: the measured height is bound at commit (never during render, which may be discarded), re-bound whenever the GLB is
  // (re)shown after a suspense hide; on unmount / hide the fallback height is restored so no stale value outlives the model
  useLayoutEffect(() => {
    OP_U.h.value = h
    return () => { OP_U.h.value = OP_FALLBACK_H }
  }, [h])
  return <primitive object={obj} />
}
/**
 * OPERA-SHELLS: the real roof geometry instead of a low-poly GLB. Every shell is two mirrored patches of a sphere that meet in a creased
 * ridge and fan out from one foot on each side (the ribs run foot -> ridge, as built). Per hall: one shell facing the forecourt (-Z),
 * back to back with the tallest, then two smaller ones stepping down toward the harbour (+Z); mouths closed with recessed bronze glass.
 */
const OPERA_SHELLS = (() => {
  // hall x, z, scale; shell rows: [foot z, facing, width, apex height, forward lean, ridge run back, ridge foot height]
  const ROWS: [number, number, number, number, number, number, number][] = [[-12, -1, 11, 19, 9, 7, 8], [-7, 1, 13, 29, 12, 8, 10], [0, 1, 12, 23, 12, 8, 6], [7, 1, 11, 17, 11, 8, 3]]
  const HALLS: [number, number, number, number, number][] = [[9, 0, 1, 4, .1], [-9, -2, .84, 4, -.1], [13.5, -24, .36, 2, 0]] // concert hall, theatre, restaurant (rows used)
  const sp: number[] = [], sn: number[] = [], su: number[] = [], gp: number[] = [], gu: number[] = [], rp: number[] = []
  const NU = 36, NV = 18, V3 = THREE.Vector3
  for (const [hx, hz, k, rows, yaw] of HALLS) for (const [zf, dir, w, h, lean, back, hb] of ROWS.slice(0, rows)) {
    // canonical frame: mouth toward +z, foot at z 0. Sphere through apex A, ridge foot B (both on x = 0) and side foot F, centre off-axis by cx (the crease)
    const A = new V3(0, h, lean), B = new V3(0, hb, -back), F = new V3(w / 2, 0, 0), cx = -w * .95
    const e1 = B.clone().sub(A), e2 = F.clone().sub(A), r1 = (B.lengthSq() - A.lengthSq()) / 2, r2 = (F.lengthSq() - A.lengthSq()) / 2 - e2.x * cx
    const det = e1.y * e2.z - e1.z * e2.y, C = new V3(cx, (r1 * e2.z - e1.z * r2) / det, (e1.y * r2 - r1 * e2.y) / det), R = C.distanceTo(A)
    const a0 = Math.atan2(B.z - C.z, B.y - C.y), a1 = Math.atan2(A.z - C.z, A.y - C.y), r0 = Math.hypot(A.y - C.y, A.z - C.z)
    const dF = F.clone().sub(C).normalize(), q = new THREE.Quaternion(), I = new THREE.Quaternion()
    const grid: THREE.Vector3[][] = []
    for (let i = 0; i <= NU; i++) {
      const a = a0 + (a1 - a0) * (i / NU), d = new V3(-cx, r0 * Math.cos(a), r0 * Math.sin(a)).normalize()
      q.setFromUnitVectors(d, dF)
      grid.push(Array.from({ length: NV + 1 }, (_, j) => d.clone().applyQuaternion(I.identity().slerp(q, j / NV))))
    }
    const cy_ = Math.cos(yaw), sy_ = Math.sin(yaw)
    const at = (lx: number, y: number, lz: number) => { const q = Math.max(0, 1 - Math.abs(lx) / (w * k * .5)); return [hx + lx * cy_ + lz * sy_, y * (1 + .13 * q), hz - lx * sy_ + lz * cy_] } // hall splay + pointed apex
    const put = (d: THREE.Vector3, m: number, u: number, v: number) => {
      sp.push(...at(m * (C.x + d.x * R) * k, (C.y + d.y * R) * k, (zf + dir * (C.z + d.z * R)) * k)); sn.push(m * d.x * cy_ + dir * d.z * sy_, d.y, -m * d.x * sy_ + dir * d.z * cy_); su.push(u, v)
    }
    // OPERA-REAL (owner 12/18): every face is wound outward (the mirrored half used to be inside-out, so it lit like the underside and
    // the soffit could not be told from the tiles); the mouth and rear edges get a 0.55 m concrete rim so the shells have thickness
    for (const m of [1, -1]) for (let i = 0; i < NU; i++) for (let j = 0; j < NV; j++)
      for (const [a, b] of (m * dir > 0 ? [[0, 0], [1, 0], [1, 1], [0, 0], [1, 1], [0, 1]] : [[0, 0], [1, 1], [1, 0], [0, 0], [0, 1], [1, 1]])) put(grid[i + a][j + b], m, (i + a) / NU, (j + b) / NV)
    const rim = (d: THREE.Vector3, m: number, s: number) => rp.push(...at(m * (C.x + d.x * R * s) * k, (C.y + d.y * R * s) * k, (zf + dir * (C.z + d.z * R * s)) * k))
    const RS = 1 - 1.1 / R
    for (const m of [1, -1]) for (const i of [0, NU]) for (let j = 0; j < NV; j++) {
      const a = grid[i][j], b = grid[i][j + 1]
      rim(a, m, 1); rim(b, m, 1); rim(b, m, RS); rim(a, m, 1); rim(b, m, RS); rim(a, m, RS)
    }
    // glass: spans the two mouth edges (ridge end of the fan), set back under the shell lip
    const gl = (j: number, m: number) => { const d = grid[NU][j]; gp.push(...at(m * (C.x + d.x * R) * k * .96, (C.y + d.y * R) * k * .97, (zf + dir * (C.z + d.z * R - .9)) * k)) }
    for (let j = 0; j < NV; j++) { gl(j, 1); gl(j, -1); gl(j + 1, -1); gl(j, 1); gl(j + 1, -1); gl(j + 1, 1); gu.push(0, j / NV, 1, j / NV, 1, (j + 1) / NV, 0, j / NV, 1, (j + 1) / NV, 0, (j + 1) / NV) }
  }
  const shell = new THREE.BufferGeometry()
  shell.setAttribute('position', new THREE.Float32BufferAttribute(sp, 3)); shell.setAttribute('normal', new THREE.Float32BufferAttribute(sn, 3)); shell.setAttribute('uv', new THREE.Float32BufferAttribute(su, 2))
  const glass = new THREE.BufferGeometry()
  glass.setAttribute('position', new THREE.Float32BufferAttribute(gp, 3)); glass.setAttribute('uv', new THREE.Float32BufferAttribute(gu, 2)); glass.computeVertexNormals()
  const rim = new THREE.BufferGeometry()
  rim.setAttribute('position', new THREE.Float32BufferAttribute(rp, 3)); rim.computeVertexNormals()
  // tile lids as built: precast ribs fanning foot -> ridge (u), each a chevron field of glossy white tiles edged with matte cream ones,
  // separated by a dark recessed joint; the same drawing in grey drives the bump so every rib reads as a raised lid
  // OPERA-REAL2: at viewing distance the real roof reads as one smooth cream skin - faint rib seams and a fine chevron tile grain
  const RIBS = 14, W = 1120, H = 512, RW = W / RIBS
  const mk = () => { const c = document.createElement('canvas'); c.width = W; c.height = H; return [c, c.getContext('2d')!] as const }
  const [cv, g] = mk(), [bv, bg] = mk()
  g.fillStyle = '#f7f1e2'; g.fillRect(0, 0, W, H)
  bg.fillStyle = '#fff'; bg.fillRect(0, 0, W, H)
  for (let r = 0; r < RIBS; r++) {
    const x0 = r * RW
    g.fillStyle = 'rgba(255,253,246,.7)'; g.fillRect(x0 + RW * .2, 0, RW * .6, H) // glossy field vs matte edge tiles
    g.strokeStyle = 'rgba(150,132,96,.16)'; g.lineWidth = 1
    for (let y = -RW; y < H + RW; y += 7) { g.beginPath(); g.moveTo(x0, y); g.lineTo(x0 + RW / 2, y + RW * .4); g.lineTo(x0 + RW, y); g.stroke() }
    g.fillStyle = 'rgba(150,134,100,.34)'; g.fillRect(x0, 0, 2, H)
    bg.fillStyle = '#c8c8c8'; bg.fillRect(x0, 0, 3, H)
  }
  const map = new THREE.CanvasTexture(cv), bump = new THREE.CanvasTexture(bv)
  map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = bump.anisotropy = 16
  const [gv, gg] = mk()
  gg.fillStyle = '#6b5236'; gg.fillRect(0, 0, W, H)
  const sky = gg.createLinearGradient(0, 0, 0, H); sky.addColorStop(0, 'rgba(150,170,190,.0)'); sky.addColorStop(1, 'rgba(150,170,190,.4)')
  gg.fillStyle = sky; gg.fillRect(0, 0, W, H)
  gg.fillStyle = '#d0ad78'
  for (let x = 0; x < W; x += W / 22) gg.fillRect(x, 0, 5, H) // bronze mullions
  for (let y = 0; y < H; y += H / 7) gg.fillRect(0, y, W, 4)
  const gmap = new THREE.CanvasTexture(gv); gmap.colorSpace = THREE.SRGBColorSpace; gmap.anisotropy = 8
  const shellMat = new THREE.MeshStandardMaterial({ map, bumpMap: bump, bumpScale: .6, color: '#fbf5e6', roughness: .26, side: THREE.DoubleSide, emissive: '#fff3da', emissiveMap: map, emissiveIntensity: .24 })
  shellMat.onBeforeCompile = (sh) => { // underside = ribbed raw concrete, not tiles
    sh.fragmentShader = sh.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\n if (!gl_FrontFacing) diffuseColor.rgb *= vec3(.66, .61, .52);')
  }
  shellMat.customProgramCacheKey = () => 'opera-shell-real'
  const posts: THREE.BufferGeometry[] = [], heads: THREE.BufferGeometry[] = []
  const box = (list: THREE.BufferGeometry[], sx: number, sy: number, sz: number, x: number, y: number, z: number, ry = 0) => list.push(new THREE.BoxGeometry(sx, sy, sz).rotateY(ry).translate(x, y, z))
  for (const [hx, hz, k, yaw] of [[9, 0, 1, .1], [-9, -2, .84, -.1]]) for (const [y0, h, inset] of [[1.28, .72, -.4], [2.88, .72, -.9]]) for (let i = 1; i < 24; i++) {
    const a = -Math.PI / 2 + Math.PI * i / 24, lx = Math.sin(a) * (6.6 + inset) * k * 1.01, lz = 8 * k + Math.cos(a) * (9.5 + inset) * k * 1.01
    box(posts, .14, h, .14, hx + lx * Math.cos(yaw) + lz * Math.sin(yaw), y0 + h / 2, hz - lx * Math.sin(yaw) + lz * Math.cos(yaw), a + yaw)
  }
  for (const [hx, hz, k, yaw] of [[9, 0, 1, .1], [-9, -2, .84, -.1]]) for (const [y0, h, inset] of [[1.28, .72, -.4], [2.88, .72, -.9]]) {
    const put = (lx: number, lz: number, ry: number) => box(posts, .14, h, .14, hx + lx * Math.cos(yaw) + lz * Math.sin(yaw), y0 + h / 2, hz - lx * Math.sin(yaw) + lz * Math.cos(yaw), ry + yaw)
    for (let z = -17; z <= 7; z += 1.5) for (const side of [-1, 1]) put(side * (6.6 + inset) * k * 1.01, z * k, 0)
    for (let i = 1; i < 16; i++) { const a = -Math.PI / 2 + Math.PI * i / 16; put(-Math.sin(a) * (6.6 + inset) * k * 1.01, -18 * k - Math.cos(a) * (5 + inset) * k * 1.01, a) }
  }
  // promenade lamps along the deck edge (group scale 1.2: deck half size 21 x 35; the -x water-stair stretch stays clear)
  const lamp = (x: number, z: number) => { box(posts, .14, 2, .14, x / 1.2, 1, z / 1.2); box(heads, .4, .3, .4, x / 1.2, 2.15, z / 1.2) }
  for (let z = -33; z <= 33; z += 6) { lamp(20, z); if (z < 5 || z > 30) lamp(-20, z) }
  for (let x = -14; x <= 14; x += 7) lamp(x, -34)
  for (let i = 1; i < 8; i++) { const a = -Math.PI / 2 + Math.PI * i / 8; lamp(Math.sin(a) * 20, 35 + Math.cos(a) * 7) }
  shell.translate(0, 3.5, 0); rim.translate(0, 3.5, 0); glass.translate(0, 3.5, 0)
  return {
    posts: mergeGeometries(posts), heads: mergeGeometries(heads),
    postMat: new THREE.MeshStandardMaterial({ color: '#4a3c2e', roughness: .5, metalness: .4 }),
    headMat: new THREE.MeshStandardMaterial({ color: '#fff0cf', emissive: '#ffdca0', emissiveIntensity: 1.1 }),
    shell, glass, rim, shellMat,
    rimMat: new THREE.MeshStandardMaterial({ color: '#efe2c4', emissive: '#8f7f60', emissiveIntensity: .5, roughness: .8, side: THREE.DoubleSide }),
    halfDrum: new THREE.CylinderGeometry(1, 1, 1, 40, 1, false, -Math.PI / 2, Math.PI), // half toward +Z (harbour tip)
    tierMat: new THREE.MeshStandardMaterial({ color: '#d9ab86', emissive: '#5a3f2e', emissiveIntensity: .45, roughness: .75 }),
    bandMat: new THREE.MeshStandardMaterial({ color: '#2a2018', emissive: '#c98f4e', emissiveIntensity: .3, roughness: .25, metalness: .3 }),
    glassMat: new THREE.MeshStandardMaterial({ map: gmap, color: '#ffffff', roughness: .12, metalness: .25, emissive: '#c99a5c', emissiveMap: gmap, emissiveIntensity: .55, side: THREE.DoubleSide }),
  }
})()
function OperaShells() {
  return <group scale={1.2}>
    <mesh geometry={OPERA_SHELLS.shell} material={OPERA_SHELLS.shellMat} castShadow receiveShadow />
    <mesh geometry={OPERA_SHELLS.rim} material={OPERA_SHELLS.rimMat} castShadow />
    <mesh geometry={OPERA_SHELLS.glass} material={OPERA_SHELLS.glassMat} />
    <mesh geometry={OPERA_SHELLS.posts} material={OPERA_SHELLS.postMat} />
    <group position={[13.5, 0, -24]}>{([[0, 2, 0, false], [2, 1, -.3, true], [3, .7, .1, false]] as const).map(([y, h, inset, glass]) =>
      <mesh key={y} geometry={G.box} material={glass ? OPERA_SHELLS.bandMat : OPERA_SHELLS.tierMat} position={[0, y + h / 2, -.5]} scale={[5.6 + inset * 2, h, 9 + inset * 2]} castShadow receiveShadow />)}</group>
    <mesh geometry={OPERA_SHELLS.heads} material={OPERA_SHELLS.headMat} />
    {/* curved foyer terraces under the harbour-facing glass: stone, window band, stone, window band, stone */}
    {([[9, 0, 1, .1], [-9, -2, .84, -.1]] as const).map(([hx, hz, k, yaw]) => <group key={hx} position={[hx, 0, hz]} rotation={[0, yaw, 0]}>
      {([[0, 1.6, 0, false], [1.6, .9, -.4, true], [2.5, 1.1, 0, false], [3.6, .9, -.9, true], [4.5, .7, -.4, false]] as const).map(([y, h, inset, glass]) =>
        <mesh key={y} geometry={OPERA_SHELLS.halfDrum} material={glass ? OPERA_SHELLS.bandMat : OPERA_SHELLS.tierMat} position={[0, y * .8 + h * .4, 8 * k]} scale={[(6.6 + inset) * k, h * .8, (9.5 + inset) * k]} castShadow receiveShadow />)}
      {([[0, 1.6, 0, false], [1.6, .9, -.4, true], [2.5, 1.1, 0, false], [3.6, .9, -.9, true], [4.5, .7, -.4, false]] as const).map(([y, h, inset, glass]) => <group key={y}>
        <mesh geometry={G.box} material={glass ? OPERA_SHELLS.bandMat : OPERA_SHELLS.tierMat} position={[0, y * .8 + h * .4, -5 * k]} scale={[(6.6 + inset) * 2 * k, h * .8, 26 * k]} castShadow receiveShadow />
        <mesh geometry={OPERA_SHELLS.halfDrum} material={glass ? OPERA_SHELLS.bandMat : OPERA_SHELLS.tierMat} position={[0, y * .8 + h * .4, -18 * k]} rotation={[0, Math.PI, 0]} scale={[(6.6 + inset) * k, h * .8, (5 + inset) * k]} castShadow receiveShadow />
      </group>)}
    </group>)}
  </group>
}
function OperaHouse() {
  const fb = <OperaShells />, ref = useRef<THREE.Group>(null)
  // OPERA-FIRST-FRAME: useFrame runs before the renderer's own matrixWorld pass, so on mount, direct seek or re-entry (parent origin /
  // visibility just changed) the group's matrixWorld could still be stale (identity on the first frame). The world matrix is refreshed
  // through all parents first; the inverse is recomputed only when that matrix actually changed (static frames skip the inversion).
  // `last` is per mount, so a remount always re-derives the shared OP_U from its own fresh transform.
  const last = useMemo(() => ({ m: new THREE.Matrix4(), ok: false }), [])
  const sync = () => {
    const g = ref.current
    if (!g) return
    g.updateWorldMatrix(true, false)
    if (last.ok && last.m.equals(g.matrixWorld)) return
    last.m.copy(g.matrixWorld); last.ok = true
    OP_U.inv.value.copy(g.matrixWorld).invert()
  }
  useLayoutEffect(() => { last.ok = false; sync() })
  useFrame(sync)
  return (
    <group ref={ref} position={[OPERA.x, OPERA.base, OPERA.z]} rotation={[0, OPERA.yaw, 0]}>
      {fb}
      {/* rounded promenade nose at the harbour tip of the podium */}
      <mesh geometry={OPERA_SHELLS.halfDrum} material={OPERA_SHELLS.tierMat} position={[0, -3.51, OPERA.length / 2 + 6]} scale={[OPERA.width / 2 + 3, 7, 8]} receiveShadow />
    </group>
  )
}

/* ------------------------------------------------------------------ scene */
/**
 * Bark / crown for this film's tree draws with the terrain's north-shore aerial perspective (same curve, distance, group-local gate and
 * sky colour as terrainMaterial). Without it the hazed knolls / ridge behind the bridge (t25–28) faded toward the horizon sky while the
 * eucalypt stands seated on them stayed fully dark, so the trees read as cut-outs hanging over pale fog instead of growing out of the
 * hills. nh_ is 0 south of z -530, so every other tree in these draws is unchanged; same draws, the shared material's own hook runs first.
 */
const NORTH_HAZE = new WeakMap<THREE.Material, THREE.Material>()
function northHazed<T extends THREE.Material>(src: T, name?: string): T {
  const hit = NORTH_HAZE.get(src)
  if (hit) return hit as T
  const m = src.clone()
  if (name) m.name = name // the scene-local clone only; the shared source keeps its own name
  const key = src.customProgramCacheKey()
  m.customProgramCacheKey = () => key + '|syd-north-haze'
  m.onBeforeCompile = (sh, r) => {
    src.onBeforeCompile(sh, r)
    sh.uniforms.uNhTop = skyUniforms.uTop
    sh.uniforms.uNhHorizon = skyUniforms.uHorizon
    sh.vertexShader = 'varying vec3 vNhP; varying float vNhD;\n' + sh.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
      vec4 nhp_ = vec4(transformed, 1.);
      #ifdef USE_INSTANCING
        nhp_ = instanceMatrix * nhp_;
      #endif
      vNhP = nhp_.xyz; vNhD = length(mvPosition.xyz);`)
    sh.fragmentShader = 'varying vec3 vNhP; varying float vNhD; uniform vec3 uNhTop, uNhHorizon;\n' + sh.fragmentShader.replace('#include <tonemapping_fragment>', /* glsl */ `
      {
        float nh_ = (1. - smoothstep(-640., -530., vNhP.z));
        float hz_ = nh_ * clamp(smoothstep(160., 1250., vNhD) * (.55 + .15 * (1. - smoothstep(2., 45., vNhP.y))) + .12 * smoothstep(900., 1500., vNhD), 0., .74);
        vec3 hc_ = mix(uNhHorizon, uNhTop, .12);
        float hl_ = dot(gl_FragColor.rgb, vec3(.2126, .7152, .0722));
        gl_FragColor.rgb = mix(mix(gl_FragColor.rgb, vec3(hl_), .4 * hz_), hc_, hz_);
      }
      #include <tonemapping_fragment>`)
  }
  NORTH_HAZE.set(src, m)
  return m
}

/**
 * Road surface for this film's street draw (same draw, one program). The shared pavement shading read as long smeared bands along
 * each strip (streaming-water look at t21). On top of it, from group-local position in metres (isotropic on both axes, no UV stretch,
 * no swim if the origin moves): aged grey asphalt with fine aggregate (~3–4 cm stones + lighter chips, pixel-filtered before they can
 * alias), ~15 cm and ~1 m mottling, and gentle isotropic wear / oxidised patches tens of metres across on a rotated lattice, so no
 * straight bands. Roughness is evened out and the shading normal returns to the surface normal. Painted markings (bright source
 * albedo) keep the shared look untouched.
 */
const ROAD_AGG = new WeakMap<THREE.Material, THREE.Material>()
function roadAggregate<T extends THREE.Material>(src: T): T {
  const hit = ROAD_AGG.get(src)
  if (hit) return hit as T
  const m = src.clone()
  const key = src.customProgramCacheKey()
  m.customProgramCacheKey = () => key + '|syd-road-agg'
  m.onBeforeCompile = (sh, r) => {
    src.onBeforeCompile(sh, r)
    sh.vertexShader = 'varying vec3 vRdP;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvRdP = position;')
    // own-named noise (the shared pavement program may already define h21 / n21)
    sh.fragmentShader = 'varying vec3 vRdP;\n' + NOISE.replace(/\bh21\b/g, 'rdH21').replace(/\bn21\b/g, 'rdN21').replace(/\bsfRect\b/g, 'rdRect') + sh.fragmentShader.replace('#include <lights_physical_fragment>', /* glsl */ `
      {
        vec2 rq_ = vRdP.xz;
        const mat2 RR_ = mat2(.8, -.6, .6, .8);
        vec2 rr_ = RR_ * rq_;
        float rpx_ = max(fwidth(rq_.x), fwidth(rq_.y)) + 1e-4;
        float rf1_ = 1. - smoothstep(.015, .06, rpx_);
        float rf2_ = 1. - smoothstep(.06, .25, rpx_);
        float rf3_ = 1. - smoothstep(.35, 1.4, rpx_);
        vec3 rOrig_ = diffuseColor.rgb;
        float rPaint_ = smoothstep(.16, .3, dot(rOrig_, vec3(.2126, .7152, .0722)));
        vec3 ra_ = vec3(.064, .063, .061);
        float rw_ = .6 * rdN21(rr_ * .045 + 3.) + .4 * rdN21(rr_ * .13 + 9.);
        ra_ *= .88 + .26 * rw_;
        ra_ = mix(ra_, ra_ * vec3(1.12, 1.09, 1.04) + .006, smoothstep(.58, .85, rdN21(rr_ * .07 + 21.)) * .45);
        ra_ *= 1. - .12 * smoothstep(.62, .8, rdN21(rr_ * .21 + 37.));
        ra_ *= 1. + .14 * (rdN21(rr_ * 1.1 + 5.) - .5) * rf3_ + .12 * (rdN21(rr_ * 6.7 + 4.) - .5) * rf2_;
        ra_ *= 1. + (.24 * (rdN21(rr_ * 27. + 1.) - .5) + .32 * (step(.88, rdH21(floor(rr_ * 19.) + 7.)) - .12)) * rf1_;
        diffuseColor.rgb = mix(ra_, rOrig_, rPaint_);
        roughnessFactor = mix(.88 + .08 * (rw_ - .5), roughnessFactor, rPaint_);
        // BONDI-CROSSING: faded zebra across the camera street south of the Campbell Pde T (.5 m bars on a 1 m pitch, along the
        // travel) and a stop bar on the north-bound lane (XING). Painted in this pass only (no decal geometry, no z-fight); edges are
        // filtered by the pixel footprint and the bars fade to their 50 % mean before they can alias. Worn: patchy, thinner in the
        // wheel paths. Gated by group-local position, so every other road keeps its exact look.
        {
          vec2 xa_ = vec2(fwidth(rq_.x), fwidth(rq_.y)) * .75 + 1e-4;
          float xs_ = 1. - smoothstep(.25 - xa_.x, .25 + xa_.x, abs(rq_.x - floor(rq_.x + .5)));
          xs_ = mix(xs_, .5, smoothstep(.2, .5, xa_.x));
          float xb_ = rdRect(rq_, vec2(-3.6, ${(XING.z1 + .15).toFixed(2)}), vec2(3.6, ${(XING.z0 - .15).toFixed(2)}), xa_);
          float xt_ = rdRect(rq_, vec2(.15, ${XING.stop[1].toFixed(2)}), vec2(3.75, ${XING.stop[0].toFixed(2)}), xa_);
          float xm_ = max(xb_ * xs_, xt_);
          float xwp_ = 1. - .35 * (1. - smoothstep(.2, .5, abs(abs(abs(rq_.x) - 2.) - .85)));
          float xw_ = (.5 + .3 * rdN21(rq_ * .8 + 41.)) * mix(.8, .4 + .6 * smoothstep(.2, .65, rdN21(rq_ * vec2(5.3, 2.1) + 17.)), rf2_) * xwp_;
          xm_ *= xw_;
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.58, .57, .53), xm_);
          roughnessFactor = mix(roughnessFactor, .74, xm_);
        }
        #ifndef FLAT_SHADED
        normal = normalize(mix(normal, normalize(vNormal) * faceDirection, 1. - rPaint_));
        #endif
      }
      #include <lights_physical_fragment>`)
  }
  ROAD_AGG.set(src, m)
  return m
}

function makeMaterials() {
  const body = { funcs: WINDOW_FUNCS, emissive: BODY_EMISSIVE, rough: BODY_ROUGH }
  const road = roadAggregate(pavement(false)), walk = pavement(true)
  for (const m of [road, walk]) { m.polygonOffset = true; m.polygonOffsetFactor = -2; m.polygonOffsetUnits = -2 }
  const out = {
    body: instMat('body', { roughness: .88 }, BODY_FRAG, body),
    shop: instMat('shop', { roughness: .85 }, BODY_FRAG, { ...body, defines: { SHOP: '', SHOPFRONT: '' } }),
    flat: instMat('flat', { roughness: .85 }, BODY_FRAG, { ...body, defines: { SHOP: '' } }),
    roof: instMat('roof', { roughness: .8 }, ROOF_FRAG, { rough: 'roughnessFactor = rgh_; metalnessFactor = met_;', normal: ROOF_NORMAL }),
    ver: instMat('ver', { roughness: .45, metalness: .35 }, VER_FRAG, { rough: VER_ROUGH, normal: VER_NORMAL }),
    solar: instMat('solar', { roughness: .22, metalness: .3 }, SOLAR_FRAG, { emissive: SOLAR_EMISSIVE, rough: SOLAR_ROUGH }),
    lace0: laceMaterial(0), lace1: laceMaterial(1),
    plain: new THREE.MeshStandardMaterial({ roughness: .75 }),
    ...frondMaterials(),
    steel: steelMaterial(),
    stone: ashlarMaterial(),
    skyline: skylineMaterial(),
    road, walk,
  }
  // SYD-DRAW-ID: label the town Inst draws through their scene-local materials (created above, never shared outside this film)
  const ids: [THREE.Material, string][] = [
    [out.body, 'SydTownBody'], [out.shop, 'SydTownShop'], [out.flat, 'SydTownFlat'], [out.roof, 'SydTownRoof'], [out.ver, 'SydTownVerandah'],
    [out.solar, 'SydTownSolar'], [out.lace0, 'SydTownLaceBalustrade'], [out.lace1, 'SydTownLaceFrieze'], [out.plain, 'SydTownPlain'], [out.frond, 'SydTownFrond'],
  ]
  for (const [m, n] of ids) if (!m.name) m.name = n
  return out
}

/** Everything here is deterministic (fixed seeds, TIER fixed at load), so it is built once per session instead of on every
 *  re-entry (the height field, terrain, town and bridge builds are the bulk of the entry stall). Unmount still releases the
 *  GPU copies: dispose() keeps the CPU arrays / canvases / shader hooks, and three re-uploads them on the next draw. */
let sydCache: ReturnType<typeof buildSydney> | null = null
function buildSydney() {
  const s = {
    tex: heightTexture(),
    // pre: depth-only copy of the ground drawn first (renderOrder -1), nudged back by a polygon offset so the real terrain pass still
    // passes LessEqual. Everything hidden behind land (ridges, the headland under the ocean plane, land under the harbour plane) is
    // rejected before its fragment shader runs, in the main and the reflection pass. Final colour and depth are unchanged.
    ground: { terrain: groundGeometry(), mat: terrainMaterial(), pre: new THREE.MeshBasicMaterial({ colorWrite: false, fog: false, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 2 }) },
    mats: makeMaterials(),
    roads: buildRoads(),
    town: buildTown(),
    built: buildStructures(),
    skyline: buildSkyline(),
    crowns: { round: crownGeometry(), pine: crownGeometry(true) },
    // lawn pulled toward the camera less than the walks (-1 vs -2) and lifted less (.1 vs .16 m): the garden paths always win the depth test
    garden: { geo: gardenLawn(), mat: (() => { const m = lawnMaterial('#587640'); m.polygonOffset = true; m.polygonOffsetFactor = m.polygonOffsetUnits = -1; return m })() },
  }
  s.town.plain.push(...s.built.kerb, ...s.built.timber, ...s.built.ferry) // plain (untextured) kerbstones + bench slats + the FX52-WAKE ferry ride in the existing plain-box draw
  return s
}

/**
 * FILM-WARMUP: entering the film stalled one frame (~605 ms at film time 0) on first-draw shader compile + texture upload. While the
 * ride is still on (film not active, the parent keeps this group hidden) the film's programs are precompiled and its textures uploaded,
 * so the switch frame only draws. Runs from the main scene's onAfterRender, so the programs are keyed with the exact render target /
 * tone-mapping / lights / fog of the real pass (composer or screen). Re-runs if the mesh count or material set changes (GLBs resolving
 * later, material swaps); polling backs off while the set is unchanged.
 * Visibility, look and timing are untouched.
 */
type CompileAsync = (o: THREE.Object3D, c: THREE.Camera, s?: THREE.Object3D | null) => Promise<unknown>
/** WARMUP-COST: steady-state re-check spacing per render target (renders), doubling from MIN to MAX while nothing changes. */
const WARM_GAP_MIN = 4, WARM_GAP_MAX = 64
const warmMix = (id: number) => { let h = Math.imul(id ^ (id >>> 16), 0x45d9f3b); h = Math.imul(h ^ (h >>> 16), 0x45d9f3b); return (h ^ (h >>> 16)) | 0 }
function useFilmWarmup(root: RefObject<THREE.Group | null>) {
  const { gl, scene } = useThree()
  useEffect(() => {
    // per target: signature of the last warmed material set + bounded polling (skip renders, backoff gap)
    // WARM-TARGET-LIFE: weakly keyed by target (the screen / null target maps to a stable sentinel), so postprocessing targets
    // disposed and replaced on resize are not retained by the warmup bookkeeping
    const SCREEN = {}
    // WARM-TEXTURE-SWAP: `ver` hashes material versions alongside the identity signature, `seen` keeps each material's last warmed
    // version + texture-slot layout for this target. A version-only change (e.g. cinema brick maps swapped on the same material after
    // load) preuploads the fresh maps on the next poll; it only recompiles when the texture-slot layout changed (map added / removed,
    // which changes the program defines). Same polling cadence: no per-frame traversal.
    type WarmSeen = { v: number; slots: string }
    type WarmEntry = { sig: string; ver: number; skip: number; gap: number; seen: WeakMap<THREE.Material, WarmSeen> }
    let done = new WeakMap<object, WarmEntry>()
    // uploaded texture versions (renderer-wide): a texture whose image was replaced (version bump) is uploaded again.
    // WARM-CONTEXT: only successful uploads are marked; a failed initTexture records its version in texFail so the same version is
    // not retried on every poll (a new version gets one fresh attempt)
    let texVer = new WeakMap<THREE.Texture, number>()
    let texFail = new WeakMap<THREE.Texture, number>()
    const slotsOf = (mm: THREE.Material) => {
      let s = ''
      for (const k in mm) { const t = (mm as unknown as Record<string, unknown>)[k] as THREE.Texture | null; if (t && t.isTexture) s += k + ',' }
      return s
    }
    let retried = new WeakSet<object>()
    const mats: THREE.Material[] = []
    let alive = true
    let wait = 2 // let the mount frame settle first
    // WARM-CONTEXT: after a WebGL context loss every program / texture is invalid, so the warmup tracking (and only it) is reset on
    // restore; `gen` invalidates compile promises still pending from the old context, and nothing warms while the context is lost
    let gen = 0, lost = false
    const canvas = gl.domElement
    const onLost = () => { lost = true; gen++ }
    const onRestored = () => {
      gen++
      lost = false
      done = new WeakMap(); texVer = new WeakMap(); texFail = new WeakMap(); retried = new WeakSet()
      mats.length = 0
      wait = 2
    }
    canvas.addEventListener('webglcontextlost', onLost)
    canvas.addEventListener('webglcontextrestored', onRestored)
    const prev = scene.onAfterRender
    const hook: typeof scene.onAfterRender = (r, s, cam, geo, mat, grp) => {
      prev.call(scene, r, s, cam, geo, mat, grp)
      const g = root.current
      if (lost || film.active || !g || s !== scene || scene.overrideMaterial) return
      if (wait > 0) { wait--; return }
      const target: object = r.getRenderTarget() ?? SCREEN
      let e = done.get(target)
      if (e && e.skip > 0) { e.skip--; return }
      // WARMUP-COST: order-independent signature of mesh count + material identities, so a late Opera GLB or a material swap with an
      // unchanged mesh count still re-warms, while an identical material set never triggers another compile pass
      let n = 0, sum = 0, xor = 0, ver = 0
      mats.length = 0
      g.traverse(o => {
        const m = (o as THREE.Mesh).material
        if (!m) return
        n++
        for (const mm of Array.isArray(m) ? m : [m]) {
          const h = warmMix(mm.id)
          sum = (sum + h) | 0; xor ^= h
          ver = (ver + warmMix(h ^ Math.imul(mm.version, 0x9e3779b1))) | 0
          mats.push(mm)
        }
      })
      const sig = n + ':' + mats.length + ':' + sum + ':' + xor
      const up = (t: unknown) => {
        const x = t as THREE.Texture | null
        if (!x || !x.isTexture || (x as THREE.Texture & { isRenderTargetTexture?: boolean }).isRenderTargetTexture || !x.image) return
        if (texVer.get(x) === x.version || texFail.get(x) === x.version) return
        try { r.initTexture(x); texVer.set(x, x.version) } catch { texFail.set(x, x.version) /* best-effort; no retry for this version */ }
      }
      const upMat = (mm: THREE.Material) => {
        Object.values(mm).forEach(up)
        const u = (mm as THREE.ShaderMaterial).uniforms
        if (u) for (const k in u) up(u[k]?.value)
      }
      if (e && e.sig === sig) {
        if (e.ver === ver) {
          e.gap = Math.min(e.gap * 2, WARM_GAP_MAX); e.skip = e.gap
          mats.length = 0
          return
        }
        // same material set, new versions: preupload the changed materials' maps; recompile only if a texture slot appeared / vanished
        let relayout = false
        for (const mm of mats) {
          const s = e.seen.get(mm)
          if (s && s.v === mm.version) continue
          const slots = slotsOf(mm)
          if (s && s.slots !== slots) relayout = true
          e.seen.set(mm, { v: mm.version, slots })
        }
        if (!relayout) {
          for (const mm of mats) upMat(mm) // unchanged textures are skipped by version
          e.ver = ver; e.gap = WARM_GAP_MIN; e.skip = WARM_GAP_MIN
          mats.length = 0
          return
        }
      }
      if (!e) { e = { sig, ver, skip: WARM_GAP_MIN, gap: WARM_GAP_MIN, seen: new WeakMap() }; done.set(target, e) }
      else { e.sig = sig; e.ver = ver; e.gap = WARM_GAP_MIN; e.skip = WARM_GAP_MIN }
      for (const mm of mats) { const s = e.seen.get(mm); if (!s || s.v !== mm.version) e.seen.set(mm, { v: mm.version, slots: slotsOf(mm) }) }
      const entry = e, myGen = gen, myDone = done, myRetried = retried
      // WARMUP-RETRY: a failed compile un-marks this target once, so the next render (deferred, never inline) re-runs the warmup;
      // a second failure stays marked (no loop), and nothing fires after cleanup or from a previous WebGL context
      const fail = () => {
        if (!alive || myGen !== gen || myRetried.has(target)) return
        myRetried.add(target)
        if (myDone.get(target) === entry && entry.sig === sig) { entry.sig = ''; entry.skip = 0; entry.gap = WARM_GAP_MIN }
      }
      try {
        const ca = (r as unknown as { compileAsync?: CompileAsync }).compileAsync
        if (ca) ca.call(r, g, cam, scene).catch(fail)
        else r.compile(g, cam, scene)
      } catch { fail() /* warmup is best-effort */ }
      for (const mm of mats) upMat(mm)
      mats.length = 0
    }
    scene.onAfterRender = hook
    return () => {
      alive = false; gen++
      canvas.removeEventListener('webglcontextlost', onLost)
      canvas.removeEventListener('webglcontextrestored', onRestored)
      if (scene.onAfterRender === hook) scene.onAfterRender = prev
    }
  }, [gl, scene, root])
}

export default function SydneyFilm() {
  const root = useRef<THREE.Group>(null)
  useFilmWarmup(root)
  const { tex, ground, mats, roads, town, built, skyline, crowns, garden } = useMemo(() => (sydCache ??= buildSydney()), [])
  useEffect(() => () => {
    tex.dispose()
    ;[ground.terrain, roads.road, roads.walk, crowns.round, crowns.pine].forEach(g => g.dispose())
    ground.mat.dispose(); ground.pre.dispose(); garden.geo.dispose(); garden.mat.dispose()
    Object.values(mats).forEach(m => { (m as THREE.MeshStandardMaterial).map?.dispose(); m.dispose() })
  }, [tex, ground, roads, crowns, mats, garden])
  // frond close-range fade follows the main camera in both passes; the frond draw casts through the matching leaflet-gap casters
  const frondRef = useRef<THREE.Group>(null)
  const laceRef = useRef<THREE.Group>(null)
  useNoMirror(laceRef)
  // FROND-REATTACH: caster hookup tracks the actual frond meshes (identity, not count), so a remounted Inst with the same child count
  // is still hooked; meshes that leave the group get their previous depth / distance materials back. Steady state: identity compares
  // and a short parent walk per hooked mesh, no traversal or allocation; the traversal runs only when something changed.
  const frondHook = useMemo(() => ({
    kids: [] as THREE.Object3D[], meshes: [] as THREE.Object3D[],
    depth: [] as (THREE.Material | undefined)[], dist: [] as (THREE.Material | undefined)[],
  }), [])
  useEffect(() => () => {
    const h = frondHook
    for (let i = 0; i < h.meshes.length; i++) {
      const o = h.meshes[i]
      if (o.customDepthMaterial === mats.frondDepth) o.customDepthMaterial = h.depth[i]
      if (o.customDistanceMaterial === mats.frondDist) o.customDistanceMaterial = h.dist[i]
    }
    h.kids.length = h.meshes.length = h.depth.length = h.dist.length = 0
  }, [frondHook, mats])
  useFrame(({ camera }) => {
    camera.getWorldPosition(FROND_EYE.value)
    const fg = frondRef.current, h = frondHook
    if (!fg && !h.meshes.length && !h.kids.length) return
    let same = !!fg && fg.children.length === h.kids.length
    for (let i = 0; same && i < h.kids.length; i++) same = fg!.children[i] === h.kids[i]
    for (let i = 0; same && i < h.meshes.length; i++) { let p = h.meshes[i].parent; while (p && p !== fg) p = p.parent; same = p === fg }
    if (same) return
    const live = new Set<THREE.Object3D>()
    if (fg) fg.traverse(o => { if ((o as THREE.Mesh).isMesh) live.add(o) })
    const meshes: THREE.Object3D[] = [], depth: (THREE.Material | undefined)[] = [], dist: (THREE.Material | undefined)[] = []
    for (let i = 0; i < h.meshes.length; i++) {
      const o = h.meshes[i]
      if (live.delete(o)) { meshes.push(o); depth.push(h.depth[i]); dist.push(h.dist[i]); continue }
      if (o.customDepthMaterial === mats.frondDepth) o.customDepthMaterial = h.depth[i]
      if (o.customDistanceMaterial === mats.frondDist) o.customDistanceMaterial = h.dist[i]
    }
    live.forEach(o => {
      meshes.push(o); depth.push(o.customDepthMaterial); dist.push(o.customDistanceMaterial)
      o.customDepthMaterial = mats.frondDepth; o.customDistanceMaterial = mats.frondDist
    })
    h.meshes = meshes; h.depth = depth; h.dist = dist
    h.kids.length = 0
    if (fg) for (let i = 0; i < fg.children.length; i++) h.kids.push(fg.children[i])
  })
  return (
    <group ref={root}>
      <mesh name="SydTerrainDepth" geometry={ground.terrain} material={ground.pre} renderOrder={-1} />
      <mesh name="SydTerrain" geometry={ground.terrain} material={ground.mat} receiveShadow />
      <Ocean tex={tex} />
      <Harbour tex={tex} root={root} />
      <mesh name="SydRoad" geometry={roads.road} material={mats.road} receiveShadow />
      <mesh name="SydWalk" geometry={roads.walk} material={mats.walk} receiveShadow />
      <mesh name="SydGardenLawn" geometry={garden.geo} material={garden.mat} receiveShadow />
      <Inst list={town.body} geometry={G.body} material={mats.body} />
      <Inst list={town.shop} geometry={G.body} material={mats.shop} />
      <Inst list={town.flat} geometry={G.body} material={mats.flat} />
      <Inst list={town.roof} geometry={G.roof} material={mats.roof} />
      <Inst list={town.ver} geometry={G.slab} material={mats.ver} />
      <Inst list={town.solar} geometry={G.box} material={mats.solar} cast={false} />
      <group ref={laceRef}>
        <Inst list={town.lace0} geometry={G.lace} material={mats.lace0} receive={false} />
        <Inst list={town.lace1} geometry={G.lace} material={mats.lace1} receive={false} />
      </group>
      <Inst list={town.plain} geometry={G.box} material={mats.plain} />
      <Inst cast={false} list={town.trunk} geometry={treeGeometry} material={northHazed(bark, 'SydTownTrunk')} />
      <Inst cast={false} list={town.leaf} geometry={crowns.round} material={northHazed(foliage, 'SydTownLeaf')} receive={false} />
      <Inst cast={false} list={town.pine} geometry={crowns.pine} material={foliage} receive={false} />
      <group ref={frondRef}><Inst list={town.frond} geometry={G.frond} material={mats.frond} receive={false} /></group>
      <Inst list={built.steel} geometry={G.box} material={mats.steel} />
      <Inst list={built.stone} geometry={G.box} material={mats.stone} />
      <Inst list={skyline} geometry={G.body} material={mats.skyline} cast={false} receive={false} />
      <OperaHouse />
      {/* old local (x, z) -> (430 + z, -550 - x): the old z -510 front lands at x -80, facing the river across the turn */}
      <group position={[GLEBE.x, 0, GLEBE.z]} rotation={[0, Math.PI / 2, 0]}>
        <GlebeHome />
      </group>
    </group>
  )
}
