import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { releaseTree, LOD_HYSTERESIS } from './release'

/**
 * Australian surf-beach lifesaving kit: red-over-yellow patrol flags and an elevated lifeguard tower, with a sea-breeze
 * flutter on the flags (vertex shader, one shared time uniform). Generic design — no logos, no text, no real club marks.
 * Pure three.js builder (no React, no DOM, no textures) so it can be unit-tested in Node.
 *
 * Local frames: tower origin = ground centre, the lookout windows face +Z (the sea). Flags: pole base at the given point.
 * Wind blows along `windDir` (xz, normalised internally); flags stream downwind and are re-oriented per pole.
 *
 * LOD (camera distance from each object):
 *   flags  high: 12×6-segment cloth with flutter        low (≥ flagLod): 1×1 static cloth           poles always shown
 *   tower  high: legs, braces, stair, rail, cabin, bands, glass (3 draw calls)   low (≥ towerLod): 1 merged mesh
 * Draw calls: flags 2 (poles + cloth level), tower ≤ 3 / 1.
 */

export interface LifesavingOptions {
  flags?: [number, number][]        // pole base positions (x, z); default: a pair 40 m apart
  tower?: { x: number; z: number; yaw?: number } | null // default (0, 0, 0)
  windDir?: [number, number]        // default onshore-ish (1, -0.4)
  flagLod?: number                  // default 150 m (rippled → flat cloth; flags are ~8 px there, the shading change is not visible)
  towerLod?: number                 // default 200 m (cabin detail is sub-pixel there)
  castShadow?: boolean
}

export const LIFESAVING_BUDGET = {
  flags: { drawCalls: 2 },
  towerHigh: { drawCalls: 3, triangles: 3000 },
  towerLow: { drawCalls: 1, triangles: 200 },
}
export const FLAG = { w: 1.5, h: 0.95, pole: 4.2 }
const COL = { red: '#d33a2c', yellow: '#f2c12e', white: '#f3efe6', steel: '#8e969c', timber: '#9c7b5b', glass: '#2c4452' }

// ---------- flags ----------
/** cloth in local space: x ∈ [0, w] away from the pole, y ∈ [-h, 0] below the pole top; red upper half, yellow lower */
function clothGeometry(segX: number, segY: number) {
  // two halves merged so the red/yellow edge is sharp (no colour interpolation across a shared row)
  const half = (hex: string, y0: number) => {
    const g = new THREE.PlaneGeometry(FLAG.w, FLAG.h / 2, segX, Math.max(1, segY / 2)).translate(FLAG.w / 2, y0 - FLAG.h / 4, 0)
    const c = new THREE.Color(hex), a = new Float32Array(g.attributes.position.count * 3)
    for (let i = 0; i < a.length; i += 3) c.toArray(a, i)
    g.setAttribute('color', new THREE.BufferAttribute(a, 3))
    return g
  }
  return mergeGeometries([half(COL.red, 0), half(COL.yellow, -FLAG.h / 2)])!
}

/** flutter material: travelling wave along the cloth, amplitude grows away from the pole; phase from the instance position */
export function flagMaterial(animated: boolean) {
  const uniforms = { uTime: { value: 0 }, uWind: { value: 1 } }
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, side: THREE.DoubleSide })
  if (animated) {
    m.onBeforeCompile = (sh) => {
      sh.uniforms.uTime = uniforms.uTime; sh.uniforms.uWind = uniforms.uWind
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nuniform float uTime; uniform float uWind;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
{
  float ph = instanceMatrix[3].x * 0.37 + instanceMatrix[3].z * 0.23;   // per-pole phase
  float u = clamp(transformed.x / ${FLAG.w.toFixed(3)}, 0.0, 1.0);      // 0 at the pole, 1 at the fly end
  float amp = (0.06 + 0.27 * u) * uWind;
  float w1 = sin(transformed.x * 3.2 - uTime * 6.0 + ph);
  float w2 = sin(transformed.x * 5.1 + transformed.y * 2.0 - uTime * 9.0 + ph * 1.7) * 0.35;
  transformed.z += (w1 + w2) * amp * u;
  transformed.y -= (1.0 - cos(w1 * 0.5)) * 0.06 * u * uWind;            // slight droop on the trough
  transformed.x -= abs(w1) * 0.03 * u;                                   // cloth shortens as it ripples
}`)
        // approximate normal tilt so the light catches the ripples
        .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
{
  float ph = instanceMatrix[3].x * 0.37 + instanceMatrix[3].z * 0.23;
  float u = clamp(position.x / ${FLAG.w.toFixed(3)}, 0.0, 1.0);
  float d = cos(position.x * 3.2 - uTime * 6.0 + ph) * 3.2 * (0.06 + 0.27 * u) * u * uWind;
  objectNormal = normalize(objectNormal + vec3(-d, 0.0, 0.0) * sign(objectNormal.z));
}`)
    }
    m.customProgramCacheKey = () => 'lifesaving-flag-anim'
  }
  return { material: m, uniforms }
}

// ---------- tower geometry helpers ----------
const UP = new THREE.Vector3(0, 1, 0)
const M = (x: number, y: number, z: number, sx: number, sy: number, sz: number, ry = 0, rx = 0) =>
  new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, 0, 'YXZ')), new THREE.Vector3(sx, sy, sz))
/** box between two points (thickness t) */
function strut(a: THREE.Vector3, b: THREE.Vector3, t: number) {
  const d = new THREE.Vector3().subVectors(b, a), len = d.length()
  const q = new THREE.Quaternion().setFromUnitVectors(UP, d.normalize())
  return new THREE.Matrix4().compose(a.clone().add(b).multiplyScalar(0.5), q, new THREE.Vector3(t, len, t))
}

export const TOWER = { deck: 3.0, cabW: 3.2, cabD: 2.6, cabH: 2.3, legSpread: 1.5 }

interface Part { m: THREE.Matrix4; c: string }
function towerParts() {
  const { deck, cabW, cabD, cabH, legSpread } = TOWER
  const steel: THREE.Matrix4[] = [], body: Part[] = [], glass: THREE.Matrix4[] = []
  // legs (slightly splayed) + cross braces on each face
  const top = (sx: number, sz: number) => new THREE.Vector3(sx * (cabW / 2 - 0.2), deck, sz * (cabD / 2 - 0.2))
  const foot = (sx: number, sz: number) => new THREE.Vector3(sx * legSpread * 1.15, 0.2, sz * legSpread) // leg starts on its footing pad
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) steel.push(strut(foot(sx, sz), top(sx, sz), 0.16))
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) body.push({ m: M(sx * legSpread * 1.15, 0.13, sz * legSpread, 0.5, 0.26, 0.5), c: '#bdb8ad' }) // concrete footing pads
  const lerp = (a: THREE.Vector3, b: THREE.Vector3, f: number) => a.clone().lerp(b, f)
  for (const [a, b] of [[[-1, -1], [1, -1]], [[-1, 1], [1, 1]], [[-1, -1], [-1, 1]], [[1, -1], [1, 1]]] as const) {
    const A0 = lerp(foot(a[0], a[1]), top(a[0], a[1]), 0.12), B1 = lerp(foot(b[0], b[1]), top(b[0], b[1]), 0.85)
    const B0 = lerp(foot(b[0], b[1]), top(b[0], b[1]), 0.12), A1 = lerp(foot(a[0], a[1]), top(a[0], a[1]), 0.85)
    steel.push(strut(A0, B1, 0.07), strut(B0, A1, 0.07))
  }
  // deck slab (timber) with balcony overhang toward the sea
  body.push({ m: M(0, deck + 0.09, 0.35, cabW + 0.6, 0.18, cabD + 1.3), c: COL.timber })
  // stair at the back (landward side, -Z): two stringers + treads
  const s0 = new THREE.Vector3(0.6, 0.06, -cabD / 2 - 3.1), s1 = new THREE.Vector3(0.6, deck, -cabD / 2 - 0.25)
  for (const dx of [-0.42, 0.42]) steel.push(strut(s0.clone().setX(s0.x + dx), s1.clone().setX(s1.x + dx), 0.07))
  for (let i = 1; i < 10; i++) { const p = s0.clone().lerp(s1, i / 10); body.push({ m: M(p.x, p.y, p.z, 0.84, 0.05, 0.26), c: COL.timber }) }
  // balcony rail (front and sides of the overhang)
  const ry = deck + 0.18 + 0.5, fz = cabD / 2 + 0.35 + 0.6
  steel.push(M(0, ry + 0.45, fz, cabW + 0.6, 0.05, 0.05), M(0, ry, fz, cabW + 0.6, 0.04, 0.04))
  for (const sx of [-1, 1]) {
    steel.push(M(sx * (cabW / 2 + 0.3), ry + 0.45, cabD / 2 + 0.2, 0.05, 0.05, 0.9))                       // side top rail
    for (const z of [cabD / 2 - 0.25, fz]) steel.push(M(sx * (cabW / 2 + 0.3), ry, z, 0.05, 0.95, 0.05))   // side posts
  }
  for (let i = -2; i <= 2; i++) steel.push(M(i * (cabW + 0.6) / 4.6, deck + 0.18 + 0.47, fz, 0.05, 0.95, 0.05))
  // cabin: walls (white) with a sea-facing glazed band, red/yellow bands, overhanging roof
  const y0 = deck + 0.18
  body.push({ m: M(0, y0 + 0.45, cabD / 2 - 0.05, cabW, 0.9, 0.1), c: COL.white })              // front sill wall
  body.push({ m: M(0, y0 + cabH - 0.2, cabD / 2 - 0.05, cabW, 0.4, 0.1), c: COL.white })         // front head
  body.push({ m: M(0, y0 + cabH / 2, -cabD / 2 + 0.05, cabW, cabH, 0.1), c: COL.white })          // back wall
  for (const sx of [-1, 1]) {
    body.push({ m: M(sx * (cabW / 2 - 0.05), y0 + 0.45, 0, 0.1, 0.9, cabD), c: COL.white })      // side sill
    body.push({ m: M(sx * (cabW / 2 - 0.05), y0 + cabH - 0.2, 0, 0.1, 0.4, cabD), c: COL.white })
    body.push({ m: M(sx * (cabW / 2 - 0.05), y0 + 0.9 + (cabH - 1.3) / 2, -cabD / 2 + 0.45, 0.1, cabH - 1.3, 0.9), c: COL.white }) // rear side panel
    glass.push(M(sx * (cabW / 2 - 0.05), y0 + 0.9 + (cabH - 1.3) / 2, 0.45, 0.06, cabH - 1.3, cabD - 0.9))
  }
  for (const x of [-cabW / 2 + 0.06, -cabW / 6, cabW / 6, cabW / 2 - 0.06]) body.push({ m: M(x, y0 + 0.9 + (cabH - 1.3) / 2, cabD / 2 - 0.05, 0.1, cabH - 1.3, 0.12), c: COL.white }) // mullions
  glass.push(M(0, y0 + 0.9 + (cabH - 1.3) / 2, cabD / 2 - 0.05, cabW - 0.1, cabH - 1.3, 0.05))
  body.push({ m: M(0, y0 + 0.3, cabD / 2 + 0.01, cabW + 0.02, 0.22, 0.04), c: COL.red })          // red band
  body.push({ m: M(0, y0 + 0.08, cabD / 2 + 0.01, cabW + 0.02, 0.22, 0.04), c: COL.yellow })      // yellow band
  for (const sx of [-1, 1]) {
    body.push({ m: M(sx * (cabW / 2 + 0.01), y0 + 0.3, 0, 0.04, 0.22, cabD + 0.02), c: COL.red })
    body.push({ m: M(sx * (cabW / 2 + 0.01), y0 + 0.08, 0, 0.04, 0.22, cabD + 0.02), c: COL.yellow })
  }
  body.push({ m: M(0, y0 + cabH + 0.08, 0.3, cabW + 1.0, 0.16, cabD + 1.4, 0, -0.05), c: COL.white }) // roof (slight fall to the back)
  // small mast on the roof (lookout flag mast)
  steel.push(M(cabW / 2 - 0.3, y0 + cabH + 0.9, -cabD / 2 + 0.3, 0.05, 1.6, 0.05))
  return { steel, body, glass }
}

function instanced(geo: THREE.BufferGeometry, mat: THREE.Material, mats: THREE.Matrix4[], name: string, cast: boolean, colors?: string[]) {
  const im = new THREE.InstancedMesh(geo, mat, mats.length)
  mats.forEach((m, i) => im.setMatrixAt(i, m))
  if (colors) { const c = new THREE.Color(); colors.forEach((h, i) => im.setColorAt(i, c.set(h))); im.instanceColor!.needsUpdate = true }
  im.instanceMatrix.needsUpdate = true; im.computeBoundingSphere()
  im.castShadow = cast; im.receiveShadow = true; im.name = name
  return im
}

export function lifesavingMaterials(animated = true) {
  const flag = flagMaterial(animated)
  return {
    flagAnim: flag.material, flagStatic: flagMaterial(false).material, uniforms: flag.uniforms,
    steel: new THREE.MeshStandardMaterial({ color: COL.steel, metalness: 0.55, roughness: 0.45 }),
    body: new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.8 }),
    glass: new THREE.MeshStandardMaterial({ color: COL.glass, roughness: 0.15, metalness: 0.2 }),
    low: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 }),
    pole: new THREE.MeshStandardMaterial({ color: '#d8d6cf', roughness: 0.6, metalness: 0.2 }),
  }
}
export type LifesavingMaterials = ReturnType<typeof lifesavingMaterials>

function towerLow() {
  const { deck, cabW, cabD, cabH } = TOWER
  const col = (g: THREE.BufferGeometry, hex: string) => {
    const n = g.toNonIndexed(), c = new THREE.Color(hex), a = new Float32Array(n.attributes.position.count * 3)
    for (let i = 0; i < a.length; i += 3) c.toArray(a, i)
    n.setAttribute('color', new THREE.BufferAttribute(a, 3)); n.deleteAttribute('uv'); return n
  }
  const parts = [
    col(new THREE.BoxGeometry(cabW, cabH, cabD).translate(0, deck + 0.18 + cabH / 2, 0), COL.white),
    col(new THREE.BoxGeometry(cabW + 0.04, 0.22, cabD + 0.04).translate(0, deck + 0.18 + 0.3, 0), COL.red),      // red / yellow bands as on the near level
    col(new THREE.BoxGeometry(cabW + 0.04, 0.22, cabD + 0.04).translate(0, deck + 0.18 + 0.08, 0), COL.yellow),
    // rear stair (one sloped slab) and roof mast, so the silhouette matches the near level at the switch
    col(new THREE.BoxGeometry(0.9, 0.12, Math.hypot(2.85, deck - 0.06)).rotateX(Math.atan2(deck - 0.06, 2.85)).translate(0.6, (deck + 0.06) / 2, -cabD / 2 - 1.675), COL.timber),
    col(new THREE.BoxGeometry(0.06, 1.6, 0.06).translate(cabW / 2 - 0.3, deck + 0.18 + cabH + 0.9, -cabD / 2 + 0.3), COL.steel),
    col(new THREE.BoxGeometry(cabW - 0.2, cabH - 1.3, 0.05).translate(0, deck + 0.18 + 0.9 + (cabH - 1.3) / 2, cabD / 2 + 0.03), COL.glass),
    col(new THREE.BoxGeometry(cabW + 1.0, 0.16, cabD + 1.4).translate(0, deck + 0.18 + cabH + 0.08, 0.3), COL.white),
    col(new THREE.BoxGeometry(cabW + 0.6, 0.18, cabD + 1.3).translate(0, deck + 0.09, 0.35), COL.timber),
    // the near level's splayed legs + X braces (first 12 steel struts), as 4-sided prisms: same silhouette, few tris
    ...towerParts().steel.slice(0, 12).map((m) => col(new THREE.CylinderGeometry(0.5, 0.5, 1, 4, 1, true).rotateY(Math.PI / 4).applyMatrix4(m), COL.steel)),
  ]
  return mergeGeometries(parts)!
}

/** Build the kit. Returns the group, the shared time uniform (advance with `update(t)`), and sub-objects for tests. */
export function buildLifesaving(o: LifesavingOptions = {}, mats: LifesavingMaterials = lifesavingMaterials()) {
  const cast = o.castShadow ?? true
  const group = new THREE.Group(); group.name = 'lifesaving'
  const wd = new THREE.Vector2(...(o.windDir ?? [1, -0.4])).normalize()
  const flagYaw = Math.atan2(-wd.y, wd.x) // R_y(θ)·(+X) = (cos θ, 0, -sin θ) = (wd.x, 0, wd.y) → cloth streams downwind
  const flags = o.flags ?? [[-20, 0], [20, 0]]

  // ---- flags: poles + cloth LOD (centre = mean pole position) ----
  const poleGeo = mergeGeometries([
    new THREE.CylinderGeometry(0.035, 0.045, FLAG.pole, 8).translate(0, FLAG.pole / 2, 0),
    new THREE.SphereGeometry(0.06, 8, 6).translate(0, FLAG.pole + 0.04, 0),
  ])!
  const poles = instanced(poleGeo, mats.pole, flags.map(([x, z]) => M(x, 0, z, 1, 1, 1)), 'flag-poles', cast)
  group.add(poles)
  const clothM = flags.map(([x, z]) => M(x, FLAG.pole - 0.08, z, 1, 1, 1, flagYaw))
  const clothHi = instanced(clothGeometry(12, 6), mats.flagAnim, clothM, 'flag-cloth-high', false)
  const clothLo = instanced(clothGeometry(1, 2), mats.flagStatic, clothM, 'flag-cloth-low', false)
  // animated vertices leave the static bounds; keep the cloth from being frustum-culled at the edges
  clothHi.frustumCulled = false
  const flagLod = new THREE.LOD(); flagLod.name = 'flags-lod'
  const centre = flags.reduce((a, [x, z]) => a.add(new THREE.Vector3(x, 0, z)), new THREE.Vector3()).multiplyScalar(1 / Math.max(1, flags.length))
  flagLod.position.copy(centre)
  clothHi.position.sub(centre); clothLo.position.sub(centre) // instance matrices are absolute; offset back
  flagLod.addLevel(clothHi, 0); flagLod.addLevel(clothLo, o.flagLod ?? 150, LOD_HYSTERESIS)
  group.add(flagLod)

  // ---- tower ----
  let towerLod: THREE.LOD | null = null
  if (o.tower !== null) {
    const t = o.tower ?? { x: 0, z: 0 }
    const parts = towerParts()
    const unit = new THREE.BoxGeometry(1, 1, 1)
    const hi = new THREE.Group(); hi.name = 'tower-high'
    hi.add(instanced(unit, mats.steel, parts.steel, 'tower-steel', cast))
    hi.add(instanced(unit, mats.body, parts.body.map((p) => p.m), 'tower-body', cast, parts.body.map((p) => p.c)))
    hi.add(instanced(unit, mats.glass, parts.glass, 'tower-glass', false))
    const lo = new THREE.Mesh(towerLow(), mats.low); lo.name = 'tower-low'; lo.castShadow = cast; lo.receiveShadow = true
    towerLod = new THREE.LOD(); towerLod.name = 'tower-lod'
    towerLod.position.set(t.x, 0, t.z); towerLod.rotation.y = t.yaw ?? 0
    towerLod.addLevel(hi, 0); towerLod.addLevel(lo, o.towerLod ?? 200, LOD_HYSTERESIS)
    group.add(towerLod)
  }

  const update = (time: number, wind = 1) => { mats.uniforms.uTime.value = time; mats.uniforms.uWind.value = wind }
  return { group, poles, flagLod, towerLod, update, flagYaw, flags }
}

export function objStats(o: THREE.Object3D) {
  let drawCalls = 0, triangles = 0
  o.traverse((x) => {
    const m = x as THREE.Mesh
    if (!m.isMesh) return
    drawCalls++
    const g = m.geometry, tris = (g.index ? g.index.count : g.attributes.position.count) / 3
    triangles += tris * ((x as THREE.InstancedMesh).isInstancedMesh ? (x as THREE.InstancedMesh).count : 1)
  })
  return { drawCalls, triangles }
}

export function disposeLifesaving(g: THREE.Object3D, mats?: LifesavingMaterials) { return releaseTree(g, mats ? Object.values(mats) : []) }

/** Build with its own materials; `dispose()` frees everything (used by the component and the lifecycle test). */
export function createLifesaving(o: LifesavingOptions = {}, animated = true) {
  const mats = lifesavingMaterials(animated), kit = buildLifesaving(o, mats)
  return { ...kit, object: kit.group, mats, dispose: () => disposeLifesaving(kit.group, mats) }
}
