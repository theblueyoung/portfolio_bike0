import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { releaseTree, LOD_HYSTERESIS } from './release'

/**
 * Australian coastal vegetation with per-instance distance LOD and a gentle wind sway.
 * Species (generic, stylised low-poly):
 *   gum      eucalyptus: pale mottled trunk forking into 2–3 limbs, sparse clumped blue-green canopy
 *   norfolk  Norfolk Island pine (Sydney beachfronts): tall straight trunk, flat tiered branch layers
 *   palm     Canary Island date palm: thick trunk, crown of arching fronds
 *   shrub    coastal heath / banksia shrub: low rounded mounds with a hint of flower colour
 * Pure three.js builder (no React, no DOM, no textures) so it can be unit-tested in Node.
 *
 * Each species has a NEAR geometry and a FAR geometry (few triangles). Two InstancedMeshes per species share the same
 * instance list; `updateLod(camera)` re-partitions instances by distance (with hysteresis) — CPU cost O(n), run it at
 * a few Hz. Draw calls ≤ 2 × species. Sway: vertex shader, amplitude grows with height; a frozen pose under Reduced Motion.
 */

export type Species = 'gum' | 'norfolk' | 'palm' | 'shrub'
export const SPECIES: Species[] = ['gum', 'norfolk', 'palm', 'shrub']
export interface Plant { x: number; z: number; species: Species; scale?: number; yaw?: number }
export interface VegOptions { plants: Plant[]; lodDistance?: number; hysteresis?: number; castShadow?: boolean }

export const VEG_BUDGET = { drawCallsPerSpecies: 2, nearTris: { gum: 700, norfolk: 900, palm: 700, shrub: 300 }, farTris: { gum: 40, norfolk: 40, palm: 40, shrub: 20 } }
export const HEIGHT: Record<Species, [number, number]> = { gum: [9, 16], norfolk: [16, 26], palm: [7, 12], shrub: [0.8, 1.8] } // m at scale 1 (min..max via scale)
const BASE_H: Record<Species, number> = { gum: 12.1, norfolk: 21.9, palm: 9.8, shrub: 1.2 } // measured near-geometry heights at scale 1

function rng(seed: number) { let a = seed >>> 0 || 1; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 } }

function paint(g: THREE.BufferGeometry, hex: string, jitter = 0, r?: () => number) {
  const n = g.index ? g.toNonIndexed() : g
  const c = new THREE.Color(hex), cnt = n.attributes.position.count, a = new Float32Array(cnt * 3)
  for (let i = 0; i < cnt; i += 3) {
    const k = 1 + (r ? (r() - 0.5) * 2 * jitter : 0)
    for (let v = 0; v < 3; v++) { a[(i + v) * 3] = c.r * k; a[(i + v) * 3 + 1] = c.g * k; a[(i + v) * 3 + 2] = c.b * k }
  }
  n.setAttribute('color', new THREE.BufferAttribute(a, 3))
  if (n.attributes.uv) n.deleteAttribute('uv')
  return n
}
const Y = new THREE.Vector3(0, 1, 0)
function limb(a: THREE.Vector3, b: THREE.Vector3, r0: number, r1: number, hex: string) {
  const d = new THREE.Vector3().subVectors(b, a), len = d.length()
  const g = new THREE.CylinderGeometry(r1, r0, len, 6, 1).translate(0, len / 2, 0)
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(Y, d.normalize())).translate(a.x, a.y, a.z)
  return paint(g, hex)
}
function blob(c: THREE.Vector3, r: number, sy: number, hex: string, rnd: () => number, detail = 0) {
  const g = new THREE.IcosahedronGeometry(r, detail).scale(1, sy, 1)
  const p = g.attributes.position
  for (let i = 0; i < p.count; i++) { const k = 0.85 + rnd() * 0.3; p.setXYZ(i, p.getX(i) * k, p.getY(i) * k, p.getZ(i) * k) } // lumpy
  return paint(g.translate(c.x, c.y, c.z), hex, 0.08, rnd)
}

// ---------- species geometry (unit = scale 1; origin at the trunk base) ----------
export function nearGeometry(s: Species) {
  const r = rng(SPECIES.indexOf(s) + 11)
  const parts: THREE.BufferGeometry[] = []
  if (s === 'gum') {
    const bark = '#d9d2c4', leaf = '#7f9a84'
    const fork = new THREE.Vector3(0.2, 4.2, 0)
    parts.push(limb(new THREE.Vector3(0, 0, 0), fork, 0.42, 0.3, bark))
    const tips = [new THREE.Vector3(-2.2, 8.6, 0.8), new THREE.Vector3(2.4, 9.4, -0.6), new THREE.Vector3(0.4, 10.6, 1.6)]
    for (const t of tips) { parts.push(limb(fork, t, 0.28, 0.12, bark)); const m = fork.clone().lerp(t, 0.55); parts.push(limb(m, m.clone().add(new THREE.Vector3(t.x * 0.4, 1.6, -t.z * 0.5)), 0.1, 0.05, bark)) }
    for (const t of tips) for (let k = 0; k < 2; k++) parts.push(blob(t.clone().add(new THREE.Vector3((r() - 0.5) * 2.2, (r() - 0.2) * 1.2, (r() - 0.5) * 2.2)), 1.5 + r() * 0.8, 0.62, leaf, r))
  } else if (s === 'norfolk') {
    const bark = '#6b5446', leaf = '#2f5a40'
    parts.push(limb(new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 20, 0), 0.38, 0.08, bark))
    for (let i = 0; i < 9; i++) {           // flat tiers, shrinking upward, rotated per tier
      const y = 5 + i * 1.7, rad = 3.4 - i * 0.33
      const tier = new THREE.CylinderGeometry(rad * 0.75, rad, 0.55, 7, 1).rotateY(i * 0.7).translate(0, y, 0)
      parts.push(paint(tier, leaf, 0.07, r))
    }
    parts.push(paint(new THREE.ConeGeometry(0.6, 2.2, 6).translate(0, 20.8, 0), leaf))
  } else if (s === 'palm') {
    const bark = '#8a7660', leaf = '#4c7a45'
    parts.push(limb(new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 8, 0), 0.55, 0.45, bark))
    parts.push(paint(new THREE.SphereGeometry(0.75, 6, 4).translate(0, 8.1, 0), '#7c6a4f'))
    for (let i = 0; i < 12; i++) {           // arching fronds: two-segment narrow blades
      const a = (i / 12) * Math.PI * 2 + r() * 0.2, lift = 0.6 - (i % 3) * 0.35
      const dir = new THREE.Vector3(Math.cos(a), 0, Math.sin(a))
      const p0 = new THREE.Vector3(0, 8.3, 0), p1 = p0.clone().addScaledVector(dir, 2.4).add(new THREE.Vector3(0, 0.9 + lift, 0)), p2 = p0.clone().addScaledVector(dir, 4.4).add(new THREE.Vector3(0, -0.6 + lift, 0))
      for (const [a0, a1, w] of [[p0, p1, 0.55], [p1, p2, 0.4]] as const) {
        const side = new THREE.Vector3().crossVectors(dir, Y).multiplyScalar(w)
        const pos = [a0.x - side.x, a0.y, a0.z - side.z, a0.x + side.x, a0.y, a0.z + side.z, a1.x + side.x * 0.7, a1.y, a1.z + side.z * 0.7,
          a0.x - side.x, a0.y, a0.z - side.z, a1.x + side.x * 0.7, a1.y, a1.z + side.z * 0.7, a1.x - side.x * 0.7, a1.y, a1.z - side.z * 0.7]
        const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.computeVertexNormals()
        parts.push(paint(g, leaf, 0.1, r))
      }
    }
  } else {
    const leaf = '#5f7b4e', bloom = '#c9a43a'
    for (let k = 0; k < 4; k++) parts.push(blob(new THREE.Vector3((r() - 0.5) * 1.4, 0.55 + r() * 0.2, (r() - 0.5) * 1.4), 0.55 + r() * 0.25, 0.8, k === 3 ? bloom : leaf, r))
  }
  const g = mergeGeometries(parts)!
  g.computeBoundingBox()
  return g
}

export function farGeometry(s: Species) {
  const r = rng(SPECIES.indexOf(s) + 101)
  const parts: THREE.BufferGeometry[] = []
  if (s === 'gum') { // trunk + three canopy clumps at the near model's branch tips, so the silhouette survives the LOD swap
    parts.push(paint(new THREE.CylinderGeometry(0.16, 0.38, 8.6, 4, 1, true).translate(0, 4.3, 0), '#d9d2c4'))
    for (const [x, y, z] of [[-2.2, 8.9, 0.8], [2.4, 9.7, -0.6], [0.4, 10.9, 1.6]]) parts.push(paint(new THREE.OctahedronGeometry(2.3, 0).scale(1, 0.62, 1).rotateY(x).translate(x, y, z), '#7f9a84', 0.06, r))
  }
  else if (s === 'norfolk') { parts.push(paint(new THREE.CylinderGeometry(0.1, 0.35, 6, 4).translate(0, 3, 0), '#6b5446')); parts.push(paint(new THREE.ConeGeometry(3.3, 16, 6, 1).translate(0, 13.5, 0), '#2f5a40', 0.05, r)) }
  else if (s === 'palm') { parts.push(paint(new THREE.CylinderGeometry(0.45, 0.55, 8, 4).translate(0, 4, 0), '#8a7660')); parts.push(paint(new THREE.ConeGeometry(4.2, 1.8, 6, 1).rotateX(Math.PI).translate(0, 8.6, 0), '#4c7a45')) }
  else parts.push(paint(new THREE.OctahedronGeometry(1.15, 0).scale(1, 0.55, 1).translate(0, 0.55, 0), '#7a8a4a'))   // leaf + bloom average, near-level footprint
  return mergeGeometries(parts)!
}

// ---------- material with sway ----------
export function vegMaterial(swayScale: number) {
  const uniforms = { uTime: { value: 0 }, uWind: { value: 1 } }
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, flatShading: true, side: THREE.DoubleSide })
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = uniforms.uTime; sh.uniforms.uWind = uniforms.uWind
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime; uniform float uWind;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
{
  float ph = instanceMatrix[3].x * 0.13 + instanceMatrix[3].z * 0.17;
  float h = max(transformed.y, 0.0);
  float k = h * h * ${(0.0016 * swayScale).toFixed(6)} * uWind;           // bends more toward the top
  transformed.x += sin(uTime * 1.3 + ph) * k + sin(uTime * 3.1 + ph * 2.0 + h * 0.4) * k * 0.25;
  transformed.z += cos(uTime * 1.1 + ph * 1.3) * k * 0.6;
}`)
  }
  m.customProgramCacheKey = () => 'au-veg-sway-' + swayScale
  return { material: m, uniforms }
}

const SWAY: Record<Species, number> = { gum: 1, norfolk: 0.35, palm: 1.4, shrub: 6 }

function matFor(p: Plant) {
  const s = p.scale ?? 1
  return new THREE.Matrix4().compose(new THREE.Vector3(p.x, 0, p.z), new THREE.Quaternion().setFromAxisAngle(Y, p.yaw ?? 0), new THREE.Vector3(s, s, s))
}

/** Build vegetation; returns the group, `updateLod(camera)`, `update(time, wind)` and per-species meshes for tests. */
export function buildVegetation(o: VegOptions) {
  const lodD = o.lodDistance ?? 70, hyst = o.hysteresis ?? 6
  const group = new THREE.Group(); group.name = 'vegetation'
  const cast = o.castShadow ?? true
  const species = SPECIES.map((sp) => {
    const list = o.plants.filter((p) => p.species === sp)
    if (!list.length) return null
    const mats = list.map(matFor)
    const { material, uniforms } = vegMaterial(SWAY[sp])
    const near = new THREE.InstancedMesh(nearGeometry(sp), material, list.length)
    const far = new THREE.InstancedMesh(farGeometry(sp), material, list.length) // same material: same sway, colours via vertex colours
    near.name = `veg-${sp}-near`; far.name = `veg-${sp}-far`
    near.castShadow = cast; far.castShadow = false; near.receiveShadow = far.receiveShadow = true
    // the sway moves vertices outside the static bounds a little; frustum test on the whole set is unreliable once
    // instances are re-partitioned, so disable it (instances are few hundred at most and distance LOD already culls cost)
    near.frustumCulled = far.frustumCulled = false
    const isNear = new Uint8Array(list.length)
    near.count = 0; far.count = 0
    group.add(near, far)
    return { sp, list, mats, near, far, isNear, uniforms }
  }).filter((x): x is NonNullable<typeof x> => !!x)

  const _c = new THREE.Vector3(), _w = new THREE.Vector3()
  /** re-partition instances (near / far) around the camera; returns counts */
  const updateLod = (camera: THREE.Camera) => {
    camera.getWorldPosition(_c)
    group.updateWorldMatrix(true, false)
    let nNear = 0, nFar = 0
    for (const s of species) {
      let a = 0, b = 0
      for (let i = 0; i < s.list.length; i++) {
        _w.set(s.list[i].x, 0, s.list[i].z).applyMatrix4(group.matrixWorld)
        const d = Math.hypot(_w.x - _c.x, _w.z - _c.z)
        const near = s.isNear[i] ? d < lodD + hyst : d < lodD - hyst
        s.isNear[i] = near ? 1 : 0
        if (near) s.near.setMatrixAt(a++, s.mats[i]); else s.far.setMatrixAt(b++, s.mats[i])
      }
      s.near.count = a; s.far.count = b
      s.near.instanceMatrix.needsUpdate = true; s.far.instanceMatrix.needsUpdate = true
      s.near.visible = a > 0; s.far.visible = b > 0
      nNear += a; nFar += b
    }
    return { near: nNear, far: nFar }
  }
  const update = (time: number, wind = 1) => { for (const s of species) { s.uniforms.uTime.value = time; s.uniforms.uWind.value = wind } }
  return { group, species, updateLod, update }
}

/**
 * Scatter plants inside a rectangle (local xz), Poisson-like (min spacing per species), skipping exclusion circles
 * (roads, buildings, paths). Deterministic by seed.
 */
export function scatter(o: { seed: number; area: { x0: number; x1: number; z0: number; z1: number }; counts: Partial<Record<Species, number>>; avoid?: { x: number; z: number; r: number }[]; minSpacing?: Partial<Record<Species, number>> }) {
  const r = rng(o.seed), out: Plant[] = []
  const sp: Record<Species, number> = { gum: 7, norfolk: 9, palm: 6, shrub: 1.8, ...o.minSpacing }
  for (const s of SPECIES) {
    const want = o.counts[s] ?? 0
    let tries = 0, got = 0
    while (got < want && tries < want * 60) {
      tries++
      const x = o.area.x0 + r() * (o.area.x1 - o.area.x0), z = o.area.z0 + r() * (o.area.z1 - o.area.z0)
      if (o.avoid?.some((a) => Math.hypot(a.x - x, a.z - z) < a.r)) continue
      if (out.some((p) => Math.hypot(p.x - x, p.z - z) < Math.max(sp[s], sp[p.species]) * (p.species === s ? 1 : 0.6))) continue
      const [h0, h1] = HEIGHT[s]
      out.push({ x, z, species: s, scale: (h0 + r() * (h1 - h0)) / BASE_H[s], yaw: r() * Math.PI * 2 }); got++
    }
  }
  return out
}

/**
 * Street trees along a curve (e.g. the nature strip between kerb and footpath): one plant every `spacing` m on each
 * requested side at `offset` m from the centre line, jittered, skipping exclusion circles (light poles, driveways).
 */
export function plantsAlong(curve: THREE.Curve<THREE.Vector3>, o: { offset: number; spacing: number; species: Species; sides?: (1 | -1)[]; seed?: number; jitter?: number; avoid?: { x: number; z: number; r: number }[]; margin?: number }) {
  const r = rng(o.seed ?? 1), out: Plant[] = [], L = curve.getLength(), j = o.jitter ?? 0.25
  const [h0, h1] = HEIGHT[o.species]
  for (const side of o.sides ?? [1, -1]) {
    for (let s = (o.margin ?? o.spacing / 2) + (side > 0 ? 0 : o.spacing / 2); s < L - (o.margin ?? o.spacing / 2); s += o.spacing) {
      const u = (s + (r() - 0.5) * 2 * j * o.spacing) / L
      const p = curve.getPointAt(THREE.MathUtils.clamp(u, 0, 1)), t = curve.getTangentAt(THREE.MathUtils.clamp(u, 0, 1)).setY(0).normalize()
      const x = p.x - t.z * side * o.offset, z = p.z + t.x * side * o.offset
      const scale = (h0 + r() * (h1 - h0)) / BASE_H[o.species], yaw = r() * Math.PI * 2
      if (o.avoid?.some((a) => Math.hypot(a.x - x, a.z - z) < a.r)) continue
      out.push({ x, z, species: o.species, scale, yaw })
    }
  }
  return out
}

export function disposeVegetation(g: THREE.Object3D) { return releaseTree(g) }

/** Build (owns its materials); `dispose()` frees everything (used by the component and the lifecycle test). */
export function createVegetation(o: VegOptions) {
  const veg = buildVegetation(o)
  return { ...veg, object: veg.group, dispose: () => disposeVegetation(veg.group) }
}
