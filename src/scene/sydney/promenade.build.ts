import * as THREE from 'three'
import { PBR_COMMON, PBR_ROUGHNESS, PBR_NORMAL } from './pbr'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { releaseTree, LOD_HYSTERESIS } from './release'

/**
 * Beach promenade kit: a raised concrete walk on a sandstone sea wall, a galvanised railing along the sea edge,
 * and flights of stairs down to the sand (with handrails and gaps in the railing). Generic Sydney-beach style.
 * Pure three.js builder (no React, no DOM, no textures) so it can be unit-tested in Node.
 *
 * Geometry follows any centre-line curve (y ignored). `seaSide` = +1 puts the sea on the right of the curve direction.
 * Draw calls: structure 1 (deck + wall + coping + stairs merged, vertex colours, paving seams in the shader),
 *             railing 1 (instanced posts/rails/handrails) — railing is dropped beyond `railLod` metres (LOD).
 */

export interface PromenadeOptions {
  curve?: THREE.Curve<THREE.Vector3>  // default: straight 120 m along +X
  width?: number                      // walk width (default 6)
  height?: number                     // deck height above the sand (default 1.6)
  seaSide?: 1 | -1                    // default +1
  stairs?: number[]                   // arc-length fractions where a flight goes down to the sand (default [0.25, 0.75])
  stairWidth?: number                 // default 3
  postSpacing?: number                // default 2
  railLod?: number                    // default 200 (beyond the curve's half length; the thin rail line is ~1 px there)
}

export const PROMENADE_BUDGET = { structure: { drawCalls: 1, triangles: 20000 }, railing: { drawCalls: 1 } }
export const STEP = { rise: 0.16, tread: 0.32 }
export const RAIL = { height: 1.05, post: 0.05 }
const COL = { deck: '#d6d1c6', wall: '#d6bd92', coping: '#e2dccf', step: '#cfc9bc' }

export function promenadeLayout(o: PromenadeOptions = {}) {
  const curve = o.curve ?? new THREE.LineCurve3(new THREE.Vector3(-60, 0, 0), new THREE.Vector3(60, 0, 0))
  const width = o.width ?? 6, height = o.height ?? 1.6, sea = o.seaSide ?? 1
  const length = curve.getLength()
  const sw = o.stairWidth ?? 3
  const stairs = (o.stairs ?? [0.25, 0.75]).map((f) => f * length).filter((s) => s > sw && s < length - sw)
  const nSteps = Math.ceil(height / STEP.rise)
  return { curve, width, height, sea, length, stairs, sw, nSteps, rise: height / nSteps, run: nSteps * STEP.tread, postSpacing: o.postSpacing ?? 2, railLod: o.railLod ?? 200 }
}
type Layout = ReturnType<typeof promenadeLayout>

const _p = new THREE.Vector3(), _t = new THREE.Vector3()
function frame(L: Layout, s: number) {
  const u = THREE.MathUtils.clamp(s / L.length, 0, 1)
  L.curve.getPointAt(u, _p); L.curve.getTangentAt(u, _t); _t.y = 0; _t.normalize()
  const right = new THREE.Vector3(-_t.z, 0, _t.x)
  return { p: _p.clone().setY(0), t: _t.clone(), right, out: right.clone().multiplyScalar(L.sea) } // out = toward the sea
}

function colored(g: THREE.BufferGeometry, hex: string) {
  const n = g.index ? g.toNonIndexed() : g
  const c = new THREE.Color(hex), a = new Float32Array(n.attributes.position.count * 3)
  for (let i = 0; i < a.length; i += 3) c.toArray(a, i)
  n.setAttribute('color', new THREE.BufferAttribute(a, 3))
  if (n.attributes.uv) n.deleteAttribute('uv')
  return n
}

/** quad strip sweeping a 2-point cross-section (lateral a→b at heights ya→yb) along s0..s1; facing chosen by `up` */
function sweep(L: Layout, a: number, ya: number, b: number, yb: number, s0: number, s1: number, hex: string) {
  const n = Math.max(1, Math.ceil((s1 - s0) / 2))
  const pos: number[] = []
  for (let i = 0; i < n; i++) {
    const f0 = frame(L, s0 + ((s1 - s0) * i) / n), f1 = frame(L, s0 + ((s1 - s0) * (i + 1)) / n)
    const A = f0.p.clone().addScaledVector(f0.out, a).setY(ya), B = f0.p.clone().addScaledVector(f0.out, b).setY(yb)
    const C = f1.p.clone().addScaledVector(f1.out, a).setY(ya), D = f1.p.clone().addScaledVector(f1.out, b).setY(yb)
    pos.push(...A.toArray(), ...B.toArray(), ...C.toArray(), ...B.toArray(), ...D.toArray(), ...C.toArray())
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  // fix winding so faces point to the intended side: deck → up, walls → outward
  g.computeVertexNormals()
  return colored(g, hex)
}
/** orient every triangle of g so its normal agrees with `want(centroid)` */
function orient(g: THREE.BufferGeometry, want: (c: THREE.Vector3) => THREE.Vector3) {
  const p = g.attributes.position.array as Float32Array
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3(), ctr = new THREE.Vector3()
  for (let i = 0; i < p.length; i += 9) {
    a.fromArray(p, i); b.fromArray(p, i + 3); c.fromArray(p, i + 6)
    n.subVectors(b, a).cross(c.clone().sub(a))
    ctr.copy(a).add(b).add(c).multiplyScalar(1 / 3)
    if (n.dot(want(ctr)) < 0) for (let k = 0; k < 3; k++) { const t = p[i + 3 + k]; p[i + 3 + k] = p[i + 6 + k]; p[i + 6 + k] = t }
  }
  g.attributes.position.needsUpdate = true; g.computeVertexNormals(); return g
}

export function structureGeometry(L: Layout) {
  const { width: W, height: H } = L
  const parts: THREE.BufferGeometry[] = []
  const up = () => new THREE.Vector3(0, 1, 0)
  // deck (walk) — lateral -W/2..W/2 around the centre line, at H
  parts.push(orient(sweep(L, -W / 2, H, W / 2, H, 0, L.length, COL.deck), up))
  // sea wall face (outer), slightly battered, with coping on top; land-side kerb face
  const out = (s: number) => frame(L, s).out
  const nearestS = (c: THREE.Vector3) => { // coarse arc-length lookup for orientation
    let best = 0, bd = 1e9
    for (let i = 0; i <= 60; i++) { const s = (L.length * i) / 60, f = frame(L, s), d = f.p.distanceToSquared(c.clone().setY(0)); if (d < bd) { bd = d; best = s } }
    return best
  }
  parts.push(orient(sweep(L, W / 2 + 0.25, 0, W / 2, H - 0.12, 0, L.length, COL.wall), (c) => out(nearestS(c))))
  // coping runs are cut at the stair openings (no lip across the top step)
  const runs: [number, number][] = []; let s0 = 0
  for (const c of [...L.stairs].sort((x, y) => x - y)) { runs.push([s0, c - L.sw / 2]); s0 = c + L.sw / 2 }
  runs.push([s0, L.length])
  for (const [a, b] of runs) {
    parts.push(orient(sweep(L, W / 2 - 0.05, H + 0.1, W / 2 + 0.2, H + 0.1, a, b, COL.coping), up))                         // coping top
    parts.push(orient(sweep(L, W / 2 + 0.2, H - 0.12, W / 2 + 0.2, H + 0.1, a, b, COL.coping), (c) => out(nearestS(c))))    // coping face
    parts.push(orient(sweep(L, W / 2 - 0.05, H, W / 2 - 0.05, H + 0.1, a, b, COL.coping), (c) => out(nearestS(c)).negate())) // inner lip
  }
  parts.push(orient(sweep(L, -W / 2, 0, -W / 2, H, 0, L.length, COL.wall), (c) => out(nearestS(c)).negate()))       // land-side face
  // stairs: flights perpendicular to the wall, going down toward the sea, cut through the coping (gap)
  for (const s of L.stairs) {
    const f = frame(L, s)
    const yaw = Math.atan2(f.out.x, f.out.z) // +Z of a step box → toward the sea
    for (let i = 0; i < L.nSteps; i++) {
      const topY = H - i * L.rise                     // tread surface height of step i (i=0 is the first step below the deck)
      const y1 = topY - L.rise, d = W / 2 + 0.2 + STEP.tread * (i + 0.5)
      const g = new THREE.BoxGeometry(L.sw, Math.max(0.02, y1 + L.rise), STEP.tread)
        .translate(0, (y1 + L.rise) / 2, 0)
        .applyMatrix4(new THREE.Matrix4().compose(f.p.clone().addScaledVector(f.out, d), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw), new THREE.Vector3(1, 1, 1)))
      parts.push(colored(g, COL.step))
    }
    // side cheek walls of the flight
    for (const side of [-1, 1]) {
      const lat = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), f.out).multiplyScalar(side * (L.sw / 2 + 0.12))
      const g = new THREE.BoxGeometry(0.24, H + 0.1, L.run + 0.1)
        .translate(0, (H + 0.1) / 2, 0)
        .applyMatrix4(new THREE.Matrix4().compose(f.p.clone().addScaledVector(f.out, W / 2 + 0.2 + L.run / 2).add(lat), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw), new THREE.Vector3(1, 1, 1)))
      // cheek height steps down with the flight: approximate with a sloped top by shearing the box
      const pa = g.attributes.position as THREE.BufferAttribute, origin = f.p.clone().addScaledVector(f.out, W / 2 + 0.2)
      for (let k = 0; k < pa.count; k++) {
        if (pa.getY(k) < 0.01) continue
        const v = new THREE.Vector3(pa.getX(k), 0, pa.getZ(k)).sub(origin)
        const along = THREE.MathUtils.clamp(v.dot(f.out) / L.run, 0, 1)
        pa.setY(k, Math.max(0.25, H + 0.1 - along * H))
      }
      g.computeVertexNormals()
      parts.push(colored(g, COL.coping))
    }
  }
  return mergeGeometries(parts)!
}

/** paving seams on up-facing deck surfaces (1.2 m grid in world xz), from world position — no texture */
export function structureMaterial() {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 })
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vPW; varying vec3 vLP; varying float vUp;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPW = (modelMatrix * vec4(transformed, 1.0)).xyz; vLP = transformed; vUp = normal.y;')
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vPW; varying vec3 vLP; varying float vUp;\n' + PBR_COMMON)
      .replace('#include <color_fragment>', `#include <color_fragment>
float pH = 0.0; float pR = -1.0;
float fwP = fwidth(vPW.y + vPW.x);
float dist = 1.0 - smoothstep(0.015, 0.05, fwP);
float gNear = 1.0 - smoothstep(0.03, 0.09, fwP);                  // far: grain mean, no noise taps
float grain = gNear > 0.0 ? mix(0.5, pbrFbm(vPW * 7.0), gNear) : 0.5;
if (vUp > 0.9) {
  // paving slabs: recessed joints, per-slab tone, foot-polished centres slightly smoother
  vec2 q = vPW.xz / 1.2; vec2 c = fract(q); vec2 d = min(c, 1.0 - c);
  float seam = 1.0 - smoothstep(0.0, 0.025, min(d.x, d.y));
  float tone = fract(sin(dot(floor(q), vec2(12.9898, 78.233))) * 43758.5453);
  float aa = 1.0 - smoothstep(0.25, 0.6, max(fwidth(q.x), fwidth(q.y)));
  diffuseColor.rgb *= mix(0.98, (0.96 + tone * 0.06) * (1.0 - seam * 0.18) * (0.97 + 0.06 * grain), aa);
  pH = (-seam * 0.006 + grain * 0.001) * aa * dist;
  pR = mix(0.78 + 0.1 * grain, 0.95, seam);
} else {
  // sandstone courses on the wall faces: recessed beds, block-to-block tone, salt/wet staining near the sand
  float course = fract(vPW.y / 0.4);
  float aa = 1.0 - smoothstep(0.25, 0.6, fwidth(vPW.y / 0.4));
  float bed = 1.0 - smoothstep(0.0, 0.06, min(course, 1.0 - course));
  float block = pbrNoise(vec3(floor((vPW.x + vPW.z) / 0.9 + floor(vPW.y / 0.4) * 0.5), floor(vPW.y / 0.4), 5.0));
  diffuseColor.rgb *= mix(0.985, (1.0 - bed * 0.15) * (0.94 + 0.1 * block) * (0.95 + 0.08 * grain), aa);
  float wet = 1.0 - smoothstep(0.05, 0.55, vLP.y + (grain - 0.5) * 0.25);   // darker, smoother band at the foot
  diffuseColor.rgb *= 1.0 - 0.22 * wet;
  pH = (-bed * 0.01 + grain * 0.002) * aa * dist;
  pR = mix(mix(0.86 + 0.08 * grain, 0.96, bed), 0.6, wet);
}`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n' + PBR_ROUGHNESS)
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n' + PBR_NORMAL)
  }
  m.customProgramCacheKey = () => 'promenade-structure'
  return m
}

export function railingData(L: Layout) {
  const bars: THREE.Matrix4[] = []
  const { width: W, height: H } = L
  const edge = W / 2 - 0.15
  const open = (s: number) => L.stairs.some((c) => Math.abs(s - c) < L.sw / 2 + 0.15)
  const Y = new THREE.Vector3(0, 1, 0)
  const bar = (a: THREE.Vector3, b: THREE.Vector3, t: number) => {
    const d = new THREE.Vector3().subVectors(b, a), len = d.length()
    bars.push(new THREE.Matrix4().compose(a.clone().add(b).multiplyScalar(0.5), new THREE.Quaternion().setFromUnitVectors(Y, d.normalize()), new THREE.Vector3(t, len, t)))
  }
  const at = (s: number, lat: number, y: number) => { const f = frame(L, s); return f.p.clone().addScaledVector(f.out, lat).setY(y) }
  // posts
  const posts: number[] = []
  for (let s = 0.3; s <= L.length - 0.3; s += L.postSpacing) if (!open(s)) posts.push(s)
  for (const c of L.stairs) posts.push(c - L.sw / 2 - 0.2, c + L.sw / 2 + 0.2) // posts framing each opening
  posts.sort((a, b) => a - b)
  for (const s of posts) bar(at(s, edge, H), at(s, edge, H + RAIL.height), RAIL.post)
  // rails between consecutive posts unless the span crosses an opening
  for (let i = 0; i + 1 < posts.length; i++) {
    const a = posts[i], b = posts[i + 1]
    if (L.stairs.some((c) => a < c && b > c)) continue
    for (const h of [RAIL.height, RAIL.height * 0.55, 0.12]) bar(at(a, edge, H + h), at(b, edge, H + h), h === RAIL.height ? 0.06 : 0.035)
  }
  // stair handrails (both sides, sloping) + newel posts
  for (const c of L.stairs) {
    const f = frame(L, c)
    for (const side of [-1, 1]) {
      const lat = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), f.out).multiplyScalar(side * (L.sw / 2 - 0.1))
      const top = f.p.clone().addScaledVector(f.out, W / 2 + 0.2).add(lat).setY(H + 0.9)
      const bot = f.p.clone().addScaledVector(f.out, W / 2 + 0.2 + L.run).add(lat).setY(0.9)
      bar(top, bot, 0.05)
      bar(top.clone().setY(H), top, RAIL.post)
      bar(bot.clone().setY(0), bot, RAIL.post)
    }
  }
  return { bars, posts }
}

export function buildPromenade(o: PromenadeOptions = {}) {
  const L = promenadeLayout(o)
  const group = new THREE.Group(); group.name = 'promenade'
  const structure = new THREE.Mesh(structureGeometry(L), structureMaterial())
  structure.castShadow = true; structure.receiveShadow = true; structure.name = 'promenade-structure'
  group.add(structure)
  const rd = railingData(L)
  const rail = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.5, 0.5, 1, 6), new THREE.MeshStandardMaterial({ color: '#a7adb1', metalness: 0.6, roughness: 0.4 }), rd.bars.length)
  rd.bars.forEach((m, i) => rail.setMatrixAt(i, m)); rail.instanceMatrix.needsUpdate = true; rail.computeBoundingSphere()
  rail.castShadow = true; rail.name = 'promenade-railing'
  const railLod = new THREE.LOD(); railLod.name = 'railing-lod'
  // LOD centre = curve midpoint; rail instances are absolute, so offset the mesh back
  const mid = frame(L, L.length / 2).p
  railLod.position.copy(mid); rail.position.copy(mid).negate()
  railLod.addLevel(rail, 0); railLod.addLevel(new THREE.Object3D(), L.railLod + L.length / 2, LOD_HYSTERESIS)
  group.add(railLod)
  return { group, structure, rail, railLod, layout: L, railing: rd }
}

export function disposePromenade(g: THREE.Object3D) { return releaseTree(g) }

/** Build (owns its materials); `dispose()` frees everything (used by the component and the lifecycle test). */
export function createPromenade(o: PromenadeOptions = {}) {
  const kit = buildPromenade(o)
  return { ...kit, object: kit.group, dispose: () => disposePromenade(kit.group) }
}
