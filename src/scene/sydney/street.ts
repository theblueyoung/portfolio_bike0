import * as THREE from 'three'
import { PBR_COMMON } from './pbr'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { releaseTree, LOD_HYSTERESIS } from './release'

/**
 * Australian street kit: road markings + street lights along any centre-line curve (left-hand traffic).
 * Pure three.js builder (no React, no DOM, no textures) so it can be unit-tested in Node.
 *
 * Markings (generic AU urban practice, simplified):
 *   - centre: double continuous white lines (no overtaking)
 *   - lane lines: white dashes, 3 m line / 9 m gap
 *   - edge lines: continuous white between the traffic lanes and the kerbside bicycle lane
 *   - bicycle lanes: green surface at conflict zones (around crossings and the start), white cycle pictogram every N m
 *   - pedestrian (zebra) crossings: white bars + solid holding lines; yellow no-stopping kerb lines either side
 * Lights: galvanised tapered pole, single outreach arm with a flat LED luminaire (warm emissive lens), staggered both sides.
 *
 * Draw calls: markings ≤ 3 (merged vertex-coloured lines/surfaces, instanced white quads, instanced pictogram rings),
 *             lights ≤ 3 (instanced poles, instanced arm+head, instanced lens). Independent of street length.
 */

export interface StreetOptions {
  curve?: THREE.Curve<THREE.Vector3>  // centre line (y ignored, markings sit at y=MARK_Y); default: straight 240 m along -Z
  lanesPerDirection?: number          // default 2
  laneWidth?: number                  // default 3.3 m
  bikeLane?: boolean                  // kerbside bicycle lane each side (default true)
  bikeLaneWidth?: number              // default 1.5 m
  crossings?: number[]                // zebra crossing positions as arc-length fraction 0..1 (default [0.5])
  lightSpacing?: number               // m between lights on one side (default 32)
  lightSetback?: number               // m from the kerb line to the pole (default 0.7)
  pictogramEvery?: number             // m between cycle pictograms (default 40)
}

export const STREET_BUDGET = { markings: { drawCalls: 3 }, lights: { drawCalls: 3 } }
export const MARK_Y = 0.012
export const DASH = { line: 3, gap: 9 }

const COL = { white: '#f2efe6', yellow: '#e8b923', green: '#3f8f5a' }

export function streetLayout(o: StreetOptions = {}) {
  const curve = o.curve ?? new THREE.LineCurve3(new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0, -240))
  const lanes = o.lanesPerDirection ?? 2
  const laneW = o.laneWidth ?? 3.3
  const bike = o.bikeLane ?? true
  const bikeW = bike ? (o.bikeLaneWidth ?? 1.5) : 0
  const half = lanes * laneW + bikeW      // centre line → kerb
  const length = curve.getLength()
  return { curve, lanes, laneW, bike, bikeW, half, length, crossings: o.crossings ?? [0.5], lightSpacing: o.lightSpacing ?? 32, lightSetback: o.lightSetback ?? 0.7, pictogramEvery: o.pictogramEvery ?? 40 }
}
type Layout = ReturnType<typeof streetLayout>

// ---------- frame along the curve (arc-length parameter s in metres) ----------
const _p = new THREE.Vector3(), _t = new THREE.Vector3()
function frame(L: Layout, s: number) {
  const u = THREE.MathUtils.clamp(s / L.length, 0, 1)
  L.curve.getPointAt(u, _p); L.curve.getTangentAt(u, _t); _t.y = 0; _t.normalize()
  const right = new THREE.Vector3(-_t.z, 0, _t.x)
  return { p: _p.clone().setY(0), t: _t.clone(), right, yaw: Math.atan2(_t.x, _t.z) }
}

/** flat strip between lateral offsets a..b (metres, + = right of travel direction) from s0..s1, vertex-coloured */
function strip(L: Layout, a: number, b: number, s0: number, s1: number, hex: string, y = MARK_Y) {
  const n = Math.max(1, Math.ceil((s1 - s0) / 2))
  const pos: number[] = [], col: number[] = [], c = new THREE.Color(hex)
  for (let i = 0; i < n; i++) {
    const f0 = frame(L, s0 + ((s1 - s0) * i) / n), f1 = frame(L, s0 + ((s1 - s0) * (i + 1)) / n)
    const A = f0.p.clone().addScaledVector(f0.right, a), B = f0.p.clone().addScaledVector(f0.right, b)
    const C2 = f1.p.clone().addScaledVector(f1.right, a), D2 = f1.p.clone().addScaledVector(f1.right, b)
    for (const v of [A, B, C2, B, D2, C2]) { pos.push(v.x, y, v.z); col.push(c.r, c.g, c.b) }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3))
  g.computeVertexNormals()
  return g
}

/** zones (in metres along the street) occupied by crossings: bars ±2 m, holding lines at ±6 m */
function crossingZones(L: Layout) {
  return L.crossings.map((f) => f * L.length).filter((s) => s > 10 && s < L.length - 10)
}

export function markingsData(L: Layout) {
  const lines: THREE.BufferGeometry[] = []
  const quads: THREE.Matrix4[] = []          // instanced unit plane (1 × 1, lying flat)
  const rings: THREE.Matrix4[] = []
  const cross = crossingZones(L)
  const inCross = (s: number, pad: number) => cross.some((c) => Math.abs(s - c) < pad)
  // continuous lines are interrupted at crossings (bars area)
  const runs: [number, number][] = []
  let s = 0
  for (const c of [...cross].sort((x, y) => x - y)) { runs.push([s, c - 2.4]); s = c + 2.4 }
  runs.push([s, L.length])

  const W = 0.1, E = 0.15
  for (const [a, b] of runs) {
    if (b - a < 0.5) continue
    lines.push(strip(L, -0.17, -0.07, a, b, COL.white), strip(L, 0.07, 0.17, a, b, COL.white)) // double centre line
    for (const side of [-1, 1]) {
      const edge = side * (L.lanes * L.laneW)
      lines.push(strip(L, edge - (side > 0 ? E : 0), edge + (side < 0 ? E : 0), a, b, COL.white)) // edge line
    }
  }
  // bicycle lane green zones: first 20 m and ±15 m around crossings (outside the bars)
  if (L.bike) {
    const zones: [number, number][] = [[0, 20]]
    for (const c of cross) zones.push([c - 17, c - 2.4], [c + 2.4, c + 17])
    for (const [a, b] of zones) for (const side of [-1, 1]) {
      const inner = side * (L.lanes * L.laneW + E * 0.5), outer = side * L.half
      lines.push(strip(L, Math.min(inner, outer), Math.max(inner, outer), Math.max(0, a), Math.min(L.length, b), COL.green, MARK_Y - 0.004))
    }
  }
  // yellow no-stopping kerb lines ±20 m around crossings
  for (const c of cross) for (const side of [-1, 1]) {
    const k = side * (L.half - 0.15)
    lines.push(strip(L, k - 0.05, k + 0.05, Math.max(0, c - 20), c - 2.4, COL.yellow), strip(L, k - 0.05, k + 0.05, c + 2.4, Math.min(L.length, c + 20), COL.yellow))
  }

  const quad = (f: ReturnType<typeof frame>, lat: number, sx: number, sz: number) => {
    const p = f.p.clone().addScaledVector(f.right, lat).setY(MARK_Y + 0.001)
    quads.push(new THREE.Matrix4().compose(p, new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, f.yaw, 0, 'YXZ')), new THREE.Vector3(sx, sz, 1)))
  }
  // lane dashes (3 m / 9 m) between lanes of the same direction
  for (let s0 = 0; s0 + DASH.line <= L.length; s0 += DASH.line + DASH.gap) {
    const mid = s0 + DASH.line / 2
    if (inCross(mid, 7.5)) continue // keep dashes clear of the holding lines (±6 m)
    const f = frame(L, mid)
    for (let k = 1; k < L.lanes; k++) for (const side of [-1, 1]) quad(f, side * k * L.laneW, W, DASH.line)
  }
  // zebra bars (parallel to the road, 0.6 m wide, 0.6 m apart, across the carriageway) + holding lines
  for (const c of cross) {
    const f = frame(L, c)
    for (let x = -L.half + 0.5; x <= L.half - 0.5; x += 1.2) quad(f, x, 0.6, 4)
    for (const d of [-6, 6]) {
      const g = frame(L, c + d)
      // a holding line spans only the approach lanes (left-hand traffic: travel direction +s uses the LEFT half)
      const lat = d < 0 ? -(L.lanes * L.laneW) / 2 : (L.lanes * L.laneW) / 2
      quad(g, lat, L.lanes * L.laneW, 0.3)
    }
  }
  // cycle pictograms in bike lanes (two rings + frame bar + chevron), skipping green/crossing zones
  if (L.bike) {
    for (let s1 = 30; s1 < L.length - 10; s1 += L.pictogramEvery) {
      if (inCross(s1, 20)) continue
      const f = frame(L, s1)
      for (const side of [-1, 1]) {
        const lat = side * (L.lanes * L.laneW + L.bikeW / 2)
        const dir = side < 0 ? 1 : -1 // left lane rides +s, right lane rides -s
        for (const off of [-0.55, 0.55]) {
          const p = f.p.clone().addScaledVector(f.right, lat).addScaledVector(f.t, off).setY(MARK_Y + 0.001)
          rings.push(new THREE.Matrix4().compose(p, new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0)), new THREE.Vector3(1, 1, 1)))
        }
        quad(f, lat, 0.08, 1.1)                                           // frame bar between the wheels
        const ch = frame(L, s1 + dir * 1.6)
        quad(ch, lat - 0.18, 0.08, 0.5); quad(ch, lat + 0.18, 0.08, 0.5)  // simple direction arrow tails
      }
    }
  }
  return { lines: mergeGeometries(lines)!, quads, rings }
}

export function lightsData(L: Layout) {
  const poles: THREE.Matrix4[] = []
  const cross = crossingZones(L)
  const offset = L.half + L.lightSetback
  for (const side of [-1, 1]) {
    for (let s = (side < 0 ? 6 : 6 + L.lightSpacing / 2); s < L.length - 2; s += L.lightSpacing) {
      if (cross.some((c) => Math.abs(s - c) < 5)) continue
      const f = frame(L, s)
      const p = f.p.clone().addScaledVector(f.right, side * offset)
      // local +X of the fixture points over the road
      const yaw = Math.atan2(f.right.z * side, -f.right.x * side) // R_y(θ)·(+X) = (cos θ, 0, -sin θ) = -side·right
      poles.push(new THREE.Matrix4().compose(p, new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw), new THREE.Vector3(1, 1, 1)))
    }
  }
  return { poles, offset }
}

// ---------- geometry (local: pole at origin, arm along +X) ----------
export const LIGHT = { height: 8, arm: 1.7 }
function poleGeometry() {
  const shaft = new THREE.CylinderGeometry(0.065, 0.11, LIGHT.height, 8, 1).translate(0, LIGHT.height / 2, 0)
  const base = new THREE.CylinderGeometry(0.2, 0.22, 0.45, 8, 1).translate(0, 0.225, 0)
  const cap = new THREE.CylinderGeometry(0.075, 0.065, 0.12, 8, 1).translate(0, LIGHT.height + 0.06, 0)
  return mergeGeometries([shaft, base, cap])!
}
function fixtureGeometry() {
  const tilt = THREE.MathUtils.degToRad(6)
  const arm = new THREE.CylinderGeometry(0.035, 0.045, LIGHT.arm, 6, 1).rotateZ(Math.PI / 2 - tilt).translate(LIGHT.arm / 2, LIGHT.height - 0.25 + Math.sin(tilt) * LIGHT.arm / 2, 0)
  const head = new THREE.BoxGeometry(0.72, 0.11, 0.3).translate(LIGHT.arm + 0.3, LIGHT.height - 0.25 + Math.sin(tilt) * LIGHT.arm, 0)
  return mergeGeometries([arm.toNonIndexed(), head.toNonIndexed()])!
}
function lensGeometry() {
  return new THREE.BoxGeometry(0.6, 0.02, 0.22).translate(LIGHT.arm + 0.32, LIGHT.height - 0.25 + Math.sin(THREE.MathUtils.degToRad(6)) * LIGHT.arm - 0.065, 0)
}

/**
 * Worn road paint: tyre-scuffed gaps (discarded fragments, so the real road shows through), grime and roughness
 * variation, on up-facing faces only. Far away the gaps fade to an equivalent darkening, so no sparkle.
 */
function wearPaint(m: THREE.MeshStandardMaterial, key: string) {
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWP; varying float vWU;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
vec4 wLP = vec4(transformed, 1.0); vec3 wN = objectNormal;
#ifdef USE_INSTANCING
wLP = instanceMatrix * wLP; wN = mat3(instanceMatrix) * wN;
#endif
vWP = (modelMatrix * wLP).xyz; vWU = normalize(mat3(modelMatrix) * wN).y;`)
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWP; varying float vWU;\n' + PBR_COMMON)
      .replace('#include <color_fragment>', `#include <color_fragment>
float pR = -1.0;
if (vWU > 0.5) {
  float fw = fwidth(vWP.x + vWP.z);
  float nearS = 1.0 - smoothstep(0.05, 0.12, fw), nearP = 1.0 - smoothstep(0.01, 0.025, fw);   // scuffs ~0.4 m, pits ~3 cm
  float n = pbrFbm(vWP * vec3(2.2, 1.0, 2.2)), sp = nearP > 0.0 ? pbrNoise(vWP * 38.0) : 0.0;  // pits only sampled up close
  float gap = max(smoothstep(0.26, 0.2, n) * nearS, step(0.9, sp) * nearP);
  if (gap > 0.5) discard;
  diffuseColor.rgb *= (0.86 + 0.12 * n) * (1.0 - 0.12 * (1.0 - nearS));   // grime; far = mean coverage loss
  pR = 0.7 + 0.2 * n;
}`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nif (pR >= 0.0) roughnessFactor = pR;')
  }
  m.customProgramCacheKey = () => key
  return m
}

export function streetMaterials() {
  const mark = wearPaint(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }), 'street-mark-worn')
  const white = wearPaint(new THREE.MeshStandardMaterial({ color: COL.white, roughness: 0.85, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, side: THREE.DoubleSide }), 'street-white-worn')
  const steel = new THREE.MeshStandardMaterial({ color: '#9aa1a6', metalness: 0.6, roughness: 0.45 })
  const lens = new THREE.MeshStandardMaterial({ color: '#fff4de', emissive: new THREE.Color('#ffe7bf'), emissiveIntensity: 1.3, roughness: 0.3 })
  return { mark, white, steel, lens }
}
export type StreetMaterials = ReturnType<typeof streetMaterials>

function inst(geo: THREE.BufferGeometry, mat: THREE.Material, list: THREE.Matrix4[], name: string, cast: boolean) {
  const m = new THREE.InstancedMesh(geo, mat, Math.max(1, list.length))
  list.forEach((x, i) => m.setMatrixAt(i, x))
  m.count = list.length
  m.instanceMatrix.needsUpdate = true; m.computeBoundingSphere()
  m.castShadow = cast; m.receiveShadow = !cast; m.name = name
  return m
}

/** Build the whole kit. Returns { group, markings, lights } (subgroups exposed for budget checks / separate toggling). */
export function buildStreet(o: StreetOptions = {}, mats: StreetMaterials = streetMaterials()) {
  const L = streetLayout(o)
  const md = markingsData(L), ld = lightsData(L)
  const markings = new THREE.Group(); markings.name = 'au-markings'
  const lines = new THREE.Mesh(md.lines, mats.mark); lines.receiveShadow = true; lines.name = 'lines'
  markings.add(lines)
  if (md.quads.length) markings.add(inst(new THREE.PlaneGeometry(1, 1), mats.white, md.quads, 'quads', false))
  if (md.rings.length) markings.add(inst(new THREE.RingGeometry(0.26, 0.34, 16).rotateX(0), mats.white, md.rings, 'rings', false))
  const lights = new THREE.Group(); lights.name = 'au-lights'
  if (ld.poles.length) {
    lights.add(inst(poleGeometry(), mats.steel, ld.poles, 'poles', true))
    lights.add(inst(fixtureGeometry(), mats.steel, ld.poles, 'fixtures', true))
    lights.add(inst(lensGeometry(), mats.lens, ld.poles, 'lenses', false))
  }
  const group = new THREE.Group(); group.name = 'au-street'; group.add(markings, lights)
  group.userData.layout = { half: L.half, length: L.length, lightOffset: ld.offset, lights: ld.poles.length }
  return { group, markings, lights, layout: L, data: { markings: md, lights: ld } }
}

export function groupStats(g: THREE.Object3D) {
  let drawCalls = 0, triangles = 0
  g.traverse((o) => {
    const m = o as THREE.Mesh
    if (!m.isMesh) return
    drawCalls++
    const geo = m.geometry, tris = (geo.index ? geo.index.count : geo.attributes.position.count) / 3
    triangles += tris * ((o as THREE.InstancedMesh).isInstancedMesh ? (o as THREE.InstancedMesh).count : 1)
  })
  return { drawCalls, triangles }
}

export function disposeStreet(g: THREE.Object3D, mats?: StreetMaterials) { return releaseTree(g, mats ? Object.values(mats) : []) }

/** Build with its own materials; `dispose()` frees everything (used by the component and the lifecycle test). */
export function createStreet(o: StreetOptions = {}) {
  const mats = streetMaterials(), kit = buildStreet(o, mats)
  return { ...kit, object: kit.group, mats, dispose: () => disposeStreet(kit.group, mats) }
}
