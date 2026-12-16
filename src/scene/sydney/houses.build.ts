import * as THREE from 'three'
import { releaseTree, LOD_HYSTERESIS } from './release'
import { PBR_COMMON, PBR_ROUGHNESS, PBR_NORMAL } from './pbr'

/**
 * Australian suburban houses — three generic Sydney types with seeded variation (no real addresses or replicas):
 *   federation   red/brown brick bungalow, terracotta hip roof with a projecting front gable bay, white timber verandah
 *   weatherboard painted board cottage on stumps, corrugated-iron gable roof, full-width verandah, picket fence
 *   terrace      narrow two-storey row house, rendered or brick, parapet + cornice, lace balcony over a ground verandah
 * Pure three.js builder (no React, no DOM, no textures) so it can be unit-tested in Node.
 *
 * All houses of one call are merged by material: walls, roofs, trim, glass → 4 draw calls for any number of houses.
 * Wall/roof surface patterns (brick courses, weatherboards, tiles, corrugations) come from a per-vertex pattern id in the
 * shader. LOD: beyond `lodDistance` from the cluster centre a single merged massing mesh (1 draw call) replaces the detail.
 * Lot frame: origin = ground centre of the footprint, street side = +Z.
 */

export type HouseStyle = 'federation' | 'weatherboard' | 'terrace'
export interface Lot { x: number; z: number; yaw?: number; style?: HouseStyle; seed?: number }
export interface HouseOptions { lots: Lot[]; lodDistance?: number; castShadow?: boolean }

export const HOUSES_BUDGET = { high: { drawCalls: 4, trianglesPerHouse: 2500 }, low: { drawCalls: 1, trianglesPerHouse: 120 } }
export const STYLE_SIZE: Record<HouseStyle, { w: number; d: number }> = {
  federation: { w: 12, d: 14 }, weatherboard: { w: 9, d: 12 }, terrace: { w: 5.6, d: 13 },
}

// pattern ids (aPat)
const PAT = { plain: 0, brick: 1, board: 2, tile: 3, iron: 4 } as const

const PALETTE = {
  brick: ['#8f4a34', '#9d5a3e', '#7f4433', '#a56446'],
  board: ['#efe6d2', '#c9d3bd', '#bfcfd6', '#f2efe8', '#e6d2b0'],
  render: ['#e9dfcc', '#d9c7a8', '#cfd6cf', '#e8d3c0'],
  tile: ['#b65c3d', '#a9503a', '#c06b4a'],
  iron: ['#8b9496', '#5b6266', '#8a3b2e', '#4f6b57', '#b9bdb8'],
  trim: ['#f6f3ea', '#efe9da', '#2f4a3a', '#6d2f2a'],
}

function rng(seed: number) { let a = seed >>> 0 || 1; return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 } }
const pick = <T,>(r: () => number, a: T[]) => a[Math.floor(r() * a.length) % a.length]

// ---------- geometry buckets ----------
// Vertices are written straight into one growable buffer per bucket (no per-part BufferGeometry, no merge pass):
// position f32 ×3, normal i8 ×3 (normalised), colour u8 ×3 (normalised), pattern id u8 — 19 B/vertex instead of 40.
const _v = new THREE.Vector3(), _n = new THREE.Vector3(), _nm = new THREE.Matrix3(), _c = new THREE.Color()
class Bucket {
  p = new Float32Array(3 * 2048); n = new Int8Array(3 * 2048); c = new Uint8Array(3 * 2048); t = new Uint8Array(2048); count = 0
  private grow(k: number) {
    if (this.count + k <= this.t.length) return
    const cap = Math.max(this.t.length * 2, this.count + k)
    const g = <T extends Float32Array | Int8Array | Uint8Array>(a: T, w: number) => { const b = new (a.constructor as new (n: number) => T)(cap * w); b.set(a); return b }
    this.p = g(this.p, 3); this.n = g(this.n, 3); this.c = g(this.c, 3); this.t = g(this.t, 1)
  }
  /** append triangles (non-indexed position / normal arrays, local) transformed by M, in one colour and pattern */
  add(pos: ArrayLike<number>, nor: ArrayLike<number>, M: THREE.Matrix4, hex: string, pat: number) {
    const k = pos.length / 3; this.grow(k); _nm.getNormalMatrix(M); _c.set(hex)
    const r = Math.round(_c.r * 255), gg = Math.round(_c.g * 255), b = Math.round(_c.b * 255)
    for (let i = 0; i < k; i++) {
      const o = this.count * 3
      _v.set(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]).applyMatrix4(M); this.p[o] = _v.x; this.p[o + 1] = _v.y; this.p[o + 2] = _v.z
      _n.set(nor[i * 3], nor[i * 3 + 1], nor[i * 3 + 2]).applyMatrix3(_nm).normalize()
      this.n[o] = Math.round(_n.x * 127); this.n[o + 1] = Math.round(_n.y * 127); this.n[o + 2] = Math.round(_n.z * 127)
      this.c[o] = r; this.c[o + 1] = gg; this.c[o + 2] = b; this.t[this.count] = pat; this.count++
    }
  }
  geometry() {
    const g = new THREE.BufferGeometry(), n = this.count
    g.setAttribute('position', new THREE.BufferAttribute(this.p.slice(0, n * 3), 3))
    g.setAttribute('normal', new THREE.BufferAttribute(this.n.slice(0, n * 3), 3, true))
    g.setAttribute('color', new THREE.BufferAttribute(this.c.slice(0, n * 3), 3, true))
    g.setAttribute('aPat', new THREE.BufferAttribute(this.t.slice(0, n), 1))
    g.computeBoundingBox(); g.computeBoundingSphere()
    return g
  }
}
interface Buckets { wall: Bucket; roof: Bucket; trim: Bucket; glass: Bucket; low: Bucket }

// unit box (±0.5) as non-indexed triangles + flat normals, shared by every box()
const UNIT_BOX = new THREE.BoxGeometry(1, 1, 1).toNonIndexed()
const UB_P = UNIT_BOX.attributes.position.array as Float32Array, UB_N = UNIT_BOX.attributes.normal.array as Float32Array
const _bm = new THREE.Matrix4(), _bs = new THREE.Vector3(), _bp = new THREE.Vector3(), _bq = new THREE.Quaternion()
/** append an axis-aligned box (centre c, size s, local) transformed by M */
function addBox(b: Bucket, M: THREE.Matrix4, cx: number, cy: number, cz: number, sx: number, sy: number, sz: number, hex: string, pat: number) {
  _bm.compose(_bp.set(cx, cy, cz), _bq, _bs.set(sx, sy, sz)).premultiply(M)
  b.add(UB_P, UB_N, _bm, hex, pat)
}
/** append a (non-indexed) geometry with normals, transformed by M */
function addGeo(b: Bucket, M: THREE.Matrix4, g: THREE.BufferGeometry, hex: string, pat: number) {
  const n = g.index ? g.toNonIndexed() : g
  if (!n.attributes.normal) n.computeVertexNormals()
  b.add(n.attributes.position.array as ArrayLike<number>, n.attributes.normal.array as ArrayLike<number>, M, hex, pat)
}
function tri(pos: number[]) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); return g }
/** make every triangle face away from `ref` (roof surfaces, gable ends) */
function orientFrom(g: THREE.BufferGeometry, ref: THREE.Vector3) {
  const p = g.attributes.position.array as Float32Array
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3(), m = new THREE.Vector3()
  for (let i = 0; i < p.length; i += 9) {
    a.fromArray(p, i); b.fromArray(p, i + 3); c.fromArray(p, i + 6)
    n.subVectors(b, a).cross(c.clone().sub(a)); m.copy(a).add(b).add(c).multiplyScalar(1 / 3).sub(ref)
    if (n.dot(m) < 0) for (let k = 0; k < 3; k++) { const t = p[i + 3 + k]; p[i + 3 + k] = p[i + 6 + k]; p[i + 6 + k] = t }
  }
  g.computeVertexNormals(); return g
}

class HouseBuilder {
  constructor(private B: Buckets, private M: THREE.Matrix4) {}
  private put(b: Bucket, g: THREE.BufferGeometry, hex: string, pat: number) { addGeo(b, this.M, g, hex, pat) }
  box(b: keyof Buckets, cx: number, cy: number, cz: number, sx: number, sy: number, sz: number, hex: string, pat: number = PAT.plain) {
    addBox(this.B[b], this.M, cx, cy, cz, sx, sy, sz, hex, pat)
  }
  /** hip roof over w×d at eave height y (centre cx,cz), overhang ov; ridge along the longer side */
  hip(cx: number, cz: number, w: number, d: number, y: number, h: number, ov: number, hex: string, pat: number) {
    const W = w / 2 + ov, D = d / 2 + ov, alongX = W >= D, r = alongX ? W - D : D - W
    const A = [cx - W, y, cz + D], B2 = [cx + W, y, cz + D], C = [cx + W, y, cz - D], Dd = [cx - W, y, cz - D]
    const R1 = alongX ? [cx - r, y + h, cz] : [cx, y + h, cz - r], R2 = alongX ? [cx + r, y + h, cz] : [cx, y + h, cz + r]
    const pos = alongX
      ? [...A, ...B2, ...R2, ...A, ...R2, ...R1, ...C, ...Dd, ...R1, ...C, ...R1, ...R2, ...B2, ...C, ...R2, ...Dd, ...A, ...R1]
      : [...B2, ...C, ...R1, ...B2, ...R1, ...R2, ...Dd, ...A, ...R2, ...Dd, ...R2, ...R1, ...A, ...B2, ...R2, ...C, ...Dd, ...R1]
    this.put(this.B.roof, orientFrom(tri(pos), new THREE.Vector3(cx, y - 4, cz)), hex, pat)
  }
  /** gable roof; ridge along X (alongX) or Z; gable-end triangles go to the wall bucket */
  gable(cx: number, cz: number, w: number, d: number, y: number, h: number, ov: number, alongX: boolean, roofHex: string, roofPat: number, wallHex: string, wallPat: number) {
    const W = w / 2 + (alongX ? ov : ov), D = d / 2 + ov
    const ref = new THREE.Vector3(cx, y - 4, cz)
    if (alongX) {
      const pos = [cx - W, y, cz + D, cx + W, y, cz + D, cx + W, y + h, cz, cx - W, y, cz + D, cx + W, y + h, cz, cx - W, y + h, cz,
        cx - W, y, cz - D, cx + W, y, cz - D, cx + W, y + h, cz, cx - W, y, cz - D, cx + W, y + h, cz, cx - W, y + h, cz]
      this.put(this.B.roof, orientFrom(tri(pos), ref), roofHex, roofPat)
      const ends = [cx - w / 2, y, cz + d / 2, cx - w / 2, y, cz - d / 2, cx - w / 2, y + h * (d / 2) / D, cz, cx + w / 2, y, cz + d / 2, cx + w / 2, y, cz - d / 2, cx + w / 2, y + h * (d / 2) / D, cz]
      this.put(this.B.wall, orientFrom(tri(ends), new THREE.Vector3(cx, y, cz)), wallHex, wallPat)
    } else {
      const pos = [cx + W, y, cz - D, cx + W, y, cz + D, cx, y + h, cz + D, cx + W, y, cz - D, cx, y + h, cz + D, cx, y + h, cz - D,
        cx - W, y, cz - D, cx - W, y, cz + D, cx, y + h, cz + D, cx - W, y, cz - D, cx, y + h, cz + D, cx, y + h, cz - D]
      this.put(this.B.roof, orientFrom(tri(pos), ref), roofHex, roofPat)
      const ends = [cx - w / 2, y, cz + d / 2, cx + w / 2, y, cz + d / 2, cx, y + h * (w / 2) / W, cz + d / 2, cx - w / 2, y, cz - d / 2, cx + w / 2, y, cz - d / 2, cx, y + h * (w / 2) / W, cz - d / 2]
      this.put(this.B.wall, orientFrom(tri(ends), new THREE.Vector3(cx, y, cz)), wallHex, wallPat)
    }
  }
  /** skillion (lean-to) roof: high edge at z1 (yHi), low edge at z0 (yLo), width w around cx */
  skillion(cx: number, w: number, z0: number, z1: number, yLo: number, yHi: number, hex: string, pat: number) {
    const pos = [cx - w / 2, yLo, z0, cx + w / 2, yLo, z0, cx + w / 2, yHi, z1, cx - w / 2, yLo, z0, cx + w / 2, yHi, z1, cx - w / 2, yHi, z1]
    const g = tri(pos)
    // double-sided look: add the underside as a second, reversed copy (soffit)
    const under = tri([...pos.slice(0, 3), ...pos.slice(6, 9), ...pos.slice(3, 6), ...pos.slice(9, 12), ...pos.slice(15, 18), ...pos.slice(12, 15)])
    this.put(this.B.roof, orientFrom(g, new THREE.Vector3(cx, Math.min(yLo, yHi) - 4, (z0 + z1) / 2)), hex, pat)
    this.put(this.B.trim, orientFrom(under, new THREE.Vector3(cx, Math.max(yLo, yHi) + 4, (z0 + z1) / 2)), '#efe9da', PAT.plain)
  }
  /** window: dark glass, white frame and sill, mullion; on the +Z face at z (or a side face via rotation helper) */
  window(x: number, y: number, z: number, w: number, h: number, frame: string) {
    this.box('trim', x, y, z + 0.03, w + 0.16, h + 0.16, 0.06, frame)
    this.box('glass', x, y, z + 0.07, w, h, 0.02, '#2b3d47')
    this.box('trim', x, y, z + 0.09, 0.05, h, 0.03, frame)
    this.box('trim', x, y - h / 2 - 0.08, z + 0.1, w + 0.3, 0.07, 0.16, frame)
  }
  sideWindow(x: number, y: number, z: number, w: number, h: number, frame: string, side: 1 | -1) {
    this.box('trim', x + side * 0.03, y, z, 0.06, h + 0.16, w + 0.16, frame)
    this.box('glass', x + side * 0.07, y, z, 0.02, h, w, '#2b3d47')
  }
}

function federation(b: HouseBuilder, r: () => number): Look {
  const { w, d } = STYLE_SIZE.federation, H = 3.2, plinth = 0.45
  const brick = pick(r, PALETTE.brick), tile = pick(r, PALETTE.tile), trim = pick(r, PALETTE.trim.slice(0, 2))
  const bayW = 4.6, bayOut = 1.6, bayX = (r() < 0.5 ? -1 : 1) * (w / 2 - bayW / 2)
  b.box('wall', 0, (H + plinth) / 2, 0, w, H + plinth, d, brick, PAT.brick)
  b.box('wall', bayX, (H + plinth) / 2, d / 2 + bayOut / 2, bayW, H + plinth, bayOut, brick, PAT.brick)             // projecting bay
  b.box('trim', 0, plinth / 2, 0, w + 0.08, plinth, d + 0.08, '#6e3a2a')                                              // dark plinth course
  b.hip(0, -0.2, w, d - 0.4, H + plinth, 3.6, 0.55, tile, PAT.tile)
  b.gable(bayX, d / 2 + bayOut / 2 - 0.3, bayW, bayOut + 3.2, H + plinth, 2.4, 0.4, false, tile, PAT.tile, '#f1ebdd', PAT.plain) // gable over bay (rendered gable end)
  b.box('trim', bayX, H + plinth + 0.9, d / 2 + bayOut + 0.12, bayW * 0.5, 0.08, 0.06, trim)                          // gable timber strapping
  b.window(bayX - 1.1, 1.95, d / 2 + bayOut, 0.9, 1.6, trim); b.window(bayX, 1.95, d / 2 + bayOut, 1.1, 1.6, trim); b.window(bayX + 1.1, 1.95, d / 2 + bayOut, 0.9, 1.6, trim)
  // verandah over the rest of the front
  const vx0 = bayX > 0 ? -w / 2 : bayX + bayW / 2, vx1 = bayX > 0 ? bayX - bayW / 2 : w / 2, vw = vx1 - vx0, vcx = (vx0 + vx1) / 2
  b.box('trim', vcx, 0.4, d / 2 + 1.1, vw, 0.12, 2.2, '#b8a68e')                                                     // deck
  for (let i = 0; i <= 3; i++) b.box('trim', vx0 + 0.15 + (vw - 0.3) * (i / 3), 1.85, d / 2 + 2.05, 0.14, 2.9, 0.14, trim)
  b.box('trim', vcx, 3.1, d / 2 + 2.05, vw, 0.22, 0.08, trim)                                                        // fretwork frieze (band)
  b.skillion(vcx, vw + 0.2, d / 2 + 2.3, d / 2, 3.3, 3.75, tile, PAT.iron)
  b.box('trim', vcx, 1.2, d / 2 + 0.02, 1.0, 2.2, 0.08, '#5a3b2c'); b.window(vcx + 1.6, 1.95, d / 2, 1.0, 1.5, trim)  // door + window
  b.box('wall', w / 2 - 2.2, H + plinth + 2.6, -1.5, 0.7, 2.4, 0.9, brick, PAT.brick)                                  // chimney
  b.box('trim', 0, 0.45, d / 2 + 4.2, w * 0.9, 0.9, 0.25, brick)                                                       // low brick front fence
  for (const sx of [-1, 1]) b.sideWindow(sx * w / 2, 1.95, 1.5, 1.0, 1.5, trim, sx as 1 | -1)
  return { wall: brick, roof: tile }
}

function weatherboard(b: HouseBuilder, r: () => number): Look {
  const { w, d } = STYLE_SIZE.weatherboard, stumps = 0.55, H = 2.9
  const board = pick(r, PALETTE.board), iron = pick(r, PALETTE.iron), trim = pick(r, PALETTE.trim)
  const hip = r() < 0.35
  b.box('trim', 0, stumps / 2, 0, w - 0.2, stumps, d - 0.2, '#4a4642')                                                 // lattice skirt (shadowed)
  b.box('wall', 0, stumps + H / 2, 0, w, H, d, board, PAT.board)
  if (hip) b.hip(0, 0, w, d, stumps + H, 3.0, 0.45, iron, PAT.iron)
  else b.gable(0, 0, w, d, stumps + H, 2.6, 0.45, true, iron, PAT.iron, board, PAT.board)
  // verandah (full width), bullnose approximated by a two-pitch skillion
  b.box('trim', 0, stumps, d / 2 + 1.0, w, 0.12, 2.0, '#9c8a72')
  for (let i = 0; i <= 4; i++) b.box('trim', -w / 2 + 0.12 + (w - 0.24) * (i / 4), stumps + 1.3, d / 2 + 1.9, 0.12, 2.6, 0.12, trim)
  b.box('trim', 0, stumps + 2.55, d / 2 + 1.9, w, 0.16, 0.08, trim)
  b.skillion(0, w + 0.2, d / 2 + 2.15, d / 2 + 1.2, stumps + 2.75, stumps + 3.05, iron, PAT.iron)
  b.skillion(0, w + 0.2, d / 2 + 1.2, d / 2, stumps + 3.05, stumps + 3.25, iron, PAT.iron)
  b.box('trim', 0, stumps + 1.05, d / 2 + 0.02, 0.95, 2.1, 0.08, trim === '#f6f3ea' ? '#3c5a6b' : '#f6f3ea')            // door
  b.window(-2.4, stumps + 1.5, d / 2, 1.0, 1.5, '#f6f3ea'); b.window(2.4, stumps + 1.5, d / 2, 1.0, 1.5, '#f6f3ea')
  for (const gx of [-0.7, 0.7]) b.box('trim', gx, 0.55, d / 2 + 3.6, 0.14, 1.1, 0.14, '#f6f3ea')                         // gate posts
  for (let x = -w / 2; x <= w / 2; x += 0.16) if (Math.abs(x) > 0.8) b.box('trim', x, 0.45, d / 2 + 3.6, 0.07, 0.9, 0.03, '#f6f3ea') // pickets (gap = gateway)
  for (const sx of [-1, 1]) b.box('trim', sx * (w / 4 + 0.4), 0.62, d / 2 + 3.6, w / 2 - 0.8, 0.06, 0.04, '#f6f3ea') // rails either side of the gate
  for (const sx of [-1, 1]) b.sideWindow(sx * w / 2, stumps + 1.5, 0, 1.0, 1.4, '#f6f3ea', sx as 1 | -1)
  return { wall: board, roof: iron }
}

function terrace(b: HouseBuilder, r: () => number): Look {
  const { w, d } = STYLE_SIZE.terrace, H = 6.6
  const brickHouse = r() < 0.4
  const wallHex = brickHouse ? pick(r, PALETTE.brick) : pick(r, PALETTE.render), wallPat = brickHouse ? PAT.brick : PAT.plain
  const trim = pick(r, PALETTE.trim), lace = pick(r, ['#2f3a35', '#3b2f2a', '#f1ece0'])
  b.box('wall', 0, H / 2, 0, w, H, d, wallHex, wallPat)
  b.box('wall', 0, H + 0.6, d / 2 - 0.1, w, 1.2, 0.25, wallHex, wallPat)                                               // parapet
  b.box('trim', 0, H + 0.05, d / 2 + 0.08, w + 0.1, 0.22, 0.2, '#efe9da'); b.box('trim', 0, H + 1.25, d / 2 - 0.05, w + 0.1, 0.12, 0.35, '#efe9da') // cornices
  if (r() < 0.6) b.box('trim', 0, H + 1.55, d / 2 - 0.1, 1.4, 0.5, 0.2, '#efe9da')                                     // pediment
  const roofHex = pick(r, PALETTE.iron)
  b.skillion(0, w, d / 2 - 0.3, -d / 2, H + 0.4, H + 0.9, roofHex, PAT.iron)
  for (const sx of [-1, 1]) b.box('wall', sx * (w / 2 + 0.15), H / 2 + 0.5, d / 2 + 0.9, 0.3, H + 1, 2.0, wallHex, wallPat) // party-wall wings
  // ground verandah + upper balcony with iron lace
  b.box('trim', 0, 0.2, d / 2 + 0.9, w, 0.1, 1.8, '#8d8273')
  b.box('trim', 0, 3.3, d / 2 + 0.9, w, 0.18, 1.8, '#d9d2c3')                                                          // balcony floor
  b.box('trim', 0, 3.6, d / 2 + 1.78, w, 0.3, 0.05, lace); b.box('trim', 0, 4.25, d / 2 + 1.78, w, 0.06, 0.06, lace) // lace frieze + rail
  for (let x = -w / 2 + 0.2; x <= w / 2 - 0.2; x += 0.18) b.box('trim', x, 3.85, d / 2 + 1.78, 0.025, 0.8, 0.025, lace) // balusters
  b.box('trim', 0, 6.05, d / 2 + 1.78, w, 0.25, 0.05, lace)                                                             // upper frieze
  b.skillion(0, w, d / 2 + 1.85, d / 2, 6.2, 6.45, pick(r, PALETTE.iron), PAT.iron)
  for (const sx of [-1, 1]) for (const y of [1.65, 4.9]) b.box('trim', sx * (w / 2 - 0.12), y, d / 2 + 1.78, 0.1, y < 3 ? 3.1 : 2.6, 0.1, lace)
  b.box('trim', -w / 2 + 1.1, 1.15, d / 2 + 0.02, 0.95, 2.3, 0.08, trim === '#f6f3ea' ? '#2f4a3a' : trim)              // door
  b.window(1.0, 1.6, d / 2, 1.5, 1.9, '#f6f3ea'); b.window(-0.9, 4.8, d / 2, 0.9, 2.0, '#f6f3ea'); b.window(1.0, 4.8, d / 2, 0.9, 2.0, '#f6f3ea')
  return { wall: wallHex, roof: roofHex }
}

/** colours a house actually got, so its low LOD keeps them (otherwise every house changes colour at the switch) */
interface Look { wall: string; roof: string }
// mean shading of the near level the flat low level must reproduce: windows, trims, verandah shade and the shader
// patterns darken the facade on average (measured against the near level in test-sydney-lifecycle)
const LOW_SHADE = { wall: 0.9, roof: 0.94 }
const shade = (hex: string, k: number) => '#' + new THREE.Color(hex).multiplyScalar(k).getHexString()

function lowMassing(L: Bucket, M: THREE.Matrix4, style: HouseStyle, look: Look) {
  const { w, d } = STYLE_SIZE[style]
  const hgt = style === 'terrace' ? 7.8 : style === 'federation' ? 3.65 : 3.45
  const wall = shade(look.wall, LOW_SHADE.wall), roofHex = shade(look.roof, LOW_SHADE.roof)
  addBox(L, M, 0, hgt / 2, 0, w, hgt, d, wall, 0)
  if (style !== 'terrace') {
    const rh = style === 'federation' ? 3.6 : 2.6, W = w / 2 + 0.5, D = d / 2 + 0.5
    const pos = [-W, hgt, D, W, hgt, D, 0, hgt + rh, 0, W, hgt, D, W, hgt, -D, 0, hgt + rh, 0, W, hgt, -D, -W, hgt, -D, 0, hgt + rh, 0, -W, hgt, -D, -W, hgt, D, 0, hgt + rh, 0]
    addGeo(L, M, orientFrom(tri(pos), new THREE.Vector3(0, hgt - 4, 0)), roofHex, 0)
  }
}

// ---------- materials ----------
function patternMaterial(kind: 'wall' | 'roof') {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: kind === 'roof' ? 0.7 : 0.9, side: kind === 'roof' ? THREE.DoubleSide : THREE.FrontSide })
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aPat; varying float vPat; varying vec3 vHP; varying vec3 vHN;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPat = aPat; vHP = (modelMatrix * vec4(transformed, 1.0)).xyz; vHN = normalize(mat3(modelMatrix) * normal);')
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vPat; varying vec3 vHP; varying vec3 vHN;' + PBR_COMMON)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>' + PBR_ROUGHNESS)
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>' + PBR_NORMAL)
      .replace('#include <color_fragment>', `#include <color_fragment>
float pH = 0.0; float pR = -1.0;
{
  float fwP = fwidth(vHP.y);
  float dist = 1.0 - smoothstep(0.015, 0.05, fwP);                // fade relief out with distance (no sparkle)
  float gNear = 1.0 - smoothstep(0.03, 0.09, fwP);                // grain is sub-pixel beyond this: use its mean, skip 2 noise taps
  float grain = gNear > 0.0 ? mix(0.5, pbrFbm(vHP * 9.0), gNear) : 0.5;   // surface grain (render / brick face / paint)
  vec2 tH = normalize(vec2(-vHN.z, vHN.x) + 1e-5);       // horizontal direction along the surface
  float along = dot(vHP.xz, tH);
  float p = floor(vPat + 0.5);
  if (p == 1.0) {            // brick: 0.15 m courses, 0.45 m stretchers, half-bond stagger, mortar lines
    float row = vHP.y / 0.15; float rr = fract(row);
    float col = fract(along / 0.45 + floor(row) * 0.5);
    float mortar = max(1.0 - smoothstep(0.0, 0.08, min(rr, 1.0 - rr)), 1.0 - smoothstep(0.0, 0.03, min(col, 1.0 - col)));
    float tone = fract(sin(dot(floor(vec2(along / 0.45 + floor(row) * 0.5, row)), vec2(12.99, 78.23))) * 43758.55);
    float fw = max(fwidth(row), fwidth(along / 0.45)); float aa = 1.0 - smoothstep(0.25, 0.6, fw); float bf = 1.0 - smoothstep(0.08, 0.2, fw);   // fade to the mean when a course spans < ~3 px (moiré)
    diffuseColor.rgb *= mix(0.98, 0.9 + tone * 0.16, aa);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.78, 0.74, 0.68), mix(0.12, mortar * 0.55, aa));
    diffuseColor.rgb *= 0.94 + 0.12 * grain;                                   // fired-clay mottling
    pH = (-mortar * 0.008 + grain * 0.0015) * bf * dist;                         // recessed joints
    pR = mix(0.82 + 0.1 * grain, 0.95, mortar);
  } else if (p == 2.0) {     // weatherboards: 0.2 m boards, shadow under each lap
    float b = fract(vHP.y / 0.2); float fw = fwidth(vHP.y / 0.2); float aa = 1.0 - smoothstep(0.25, 0.6, fw); float bf = 1.0 - smoothstep(0.08, 0.2, fw);
    diffuseColor.rgb *= mix(0.975, 0.86 + 0.14 * smoothstep(0.0, 0.25, b), aa);
    pH = ((1.0 - b) * 0.012 + grain * 0.0006) * bf * dist;                       // each board laps over the one below
    pR = 0.55 + 0.15 * grain;                                                   // satin paint
  } else if (p == 3.0) {     // terracotta tiles: courses + staggered barrels
    float row = vHP.y * 3.4; float fr = fract(row);
    float joint = smoothstep(0.0, 0.1, abs(fract(along * 4.0 + floor(row) * 0.5) - 0.5) * 2.0);
    float fw = max(fwidth(row), fwidth(along * 4.0)); float aa = 1.0 - smoothstep(0.25, 0.6, fw); float bf = 1.0 - smoothstep(0.08, 0.2, fw);
    diffuseColor.rgb *= mix(0.93, mix(0.74, 1.0, smoothstep(0.0, 0.2, fr)) * mix(0.84, 1.0, joint), aa);
    float barrel = sin(fract(along * 4.0 + floor(row) * 0.5) * 3.14159);
    diffuseColor.rgb *= mix(0.99, 0.92 + 0.14 * pbrNoise(vec3(floor(along * 4.0 + floor(row) * 0.5), floor(row), 3.0)), aa); // tile-to-tile tone (faded with the pattern)
    pH = (barrel * 0.012 + (1.0 - fr) * 0.008) * bf * dist;                       // barrels + course overlap
    pR = 0.62 + 0.12 * grain;
  } else if (p == 4.0) {     // corrugated iron: ribs running down the slope
    float rib = 0.5 + 0.5 * sin(along * 6.2831 / 0.19); float fw = fwidth(along / 0.19); float aa = 1.0 - smoothstep(0.25, 0.6, fw); float bf = 1.0 - smoothstep(0.08, 0.2, fw);
    diffuseColor.rgb *= mix(0.94, 0.86 + 0.16 * rib, aa);
    float rust = smoothstep(0.62, 0.8, pbrFbm(vHP * 1.3));                     // weathered patches
    diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.92, 0.84, 0.78), rust * 0.6);
    pH = rib * 0.014 * bf * dist;
    pR = mix(0.38, 0.7, rust) + 0.08 * grain;
  } else {                   // smooth render / painted trim: fine stucco grain
    pH = grain * 0.0012 * dist; pR = 0.78 + 0.1 * grain;
  }
  // splash-back grime at the base of walls
  if (abs(vHN.y) < 0.5) diffuseColor.rgb *= mix(0.8, 1.0, smoothstep(0.05, 0.9, vHP.y) + 0.15 * grain);
}`)
  }
  m.customProgramCacheKey = () => 'au-house-' + kind
  return m
}

export function houseMaterials() {
  return {
    wall: patternMaterial('wall'), roof: patternMaterial('roof'),
    trim: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75 }),
    glass: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.15, metalness: 0.2 }),
    low: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 }),
  }
}
export type HouseMaterials = ReturnType<typeof houseMaterials>

const STYLES: HouseStyle[] = ['federation', 'weatherboard', 'terrace']

/** Build all houses. Returns the LOD (high = 4 merged meshes, low = 1 merged mesh) and per-house metadata. */
export function buildHouses(o: HouseOptions, mats: HouseMaterials = houseMaterials()) {
  const B: Buckets = { wall: new Bucket(), roof: new Bucket(), trim: new Bucket(), glass: new Bucket(), low: new Bucket() }
  const meta: { style: HouseStyle; seed: number; matrix: THREE.Matrix4 }[] = []
  o.lots.forEach((lot, i) => {
    const seed = lot.seed ?? (i * 7919 + 17)
    const r = rng(seed)
    const style = lot.style ?? STYLES[Math.floor(r() * 3) % 3]
    const M = new THREE.Matrix4().compose(new THREE.Vector3(lot.x, 0, lot.z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), lot.yaw ?? 0), new THREE.Vector3(1, 1, 1))
    const hb = new HouseBuilder(B, M)
    const look = style === 'federation' ? federation(hb, r) : style === 'weatherboard' ? weatherboard(hb, r) : terrace(hb, r)
    lowMassing(B.low, M, style, look)
    meta.push({ style, seed, matrix: M })
  })
  const cast = o.castShadow ?? true
  const mesh = (list: Bucket, mat: THREE.Material, name: string, castS: boolean) => {
    const m = new THREE.Mesh(list.geometry(), mat)
    m.name = name; m.castShadow = castS; m.receiveShadow = true; return m
  }
  const high = new THREE.Group(); high.name = 'houses-high'
  high.add(mesh(B.wall, mats.wall, 'house-walls', cast), mesh(B.roof, mats.roof, 'house-roofs', cast), mesh(B.trim, mats.trim, 'house-trim', cast), mesh(B.glass, mats.glass, 'house-glass', false))
  const low = mesh(B.low, mats.low, 'houses-low', cast)
  // LOD around the cluster centre; geometry is absolute, so offset levels back
  const centre = o.lots.reduce((a, l) => a.add(new THREE.Vector3(l.x, 0, l.z)), new THREE.Vector3()).multiplyScalar(1 / Math.max(1, o.lots.length))
  let radius = 0; for (const l of o.lots) radius = Math.max(radius, Math.hypot(l.x - centre.x, l.z - centre.z))
  const lod = new THREE.LOD(); lod.name = 'houses-lod'; lod.position.copy(centre)
  high.position.copy(centre).negate(); low.position.copy(centre).negate()
  lod.addLevel(high, 0); lod.addLevel(low, (o.lodDistance ?? 140) + radius, LOD_HYSTERESIS)
  return { lod, high, low, meta }
}

/** lots along a curve (street frontage facing the curve), alternating styles by seed */
/**
 * Lots along a street curve, front walls facing it. `setback` is measured from the curve (the road centre line) to the
 * front wall — with the street kit pass `streetLayout(o).half` + footpath/verge + front garden (e.g. half + 7).
 */
export function lotsAlong(curve: THREE.Curve<THREE.Vector3>, opts: { side: 1 | -1; setback: number; spacing: number; seed?: number; styles?: HouseStyle[] }) {
  const L = curve.getLength(), out: Lot[] = []
  const r = rng(opts.seed ?? 1)
  let s = opts.spacing / 2
  while (s < L - opts.spacing / 2) {
    const u = s / L, p = curve.getPointAt(u), t = curve.getTangentAt(u).setY(0).normalize()
    const right = new THREE.Vector3(-t.z, 0, t.x).multiplyScalar(opts.side)
    const style = opts.styles ? pick(r, opts.styles) : STYLES[Math.floor(r() * 3) % 3]
    const half = STYLE_SIZE[style].d / 2
    const c = p.clone().addScaledVector(right, opts.setback + half)
    out.push({ x: c.x, z: c.z, yaw: Math.atan2(-right.x, -right.z), style, seed: Math.floor(r() * 1e9) })
    s += Math.max(opts.spacing, STYLE_SIZE[style].w + 3)
  }
  return out
}

export function houseStats(o: THREE.Object3D) {
  let drawCalls = 0, triangles = 0
  o.traverse((x) => { const m = x as THREE.Mesh; if (!m.isMesh || !m.geometry.attributes.position) return; drawCalls++; triangles += m.geometry.attributes.position.count / 3 })
  return { drawCalls, triangles }
}

export function disposeHouses(o: THREE.Object3D, mats?: HouseMaterials) { return releaseTree(o, mats ? Object.values(mats) : []) }

/** Build with its own materials; `dispose()` frees everything (used by the component and the lifecycle test). */
export function createHouses(o: HouseOptions) {
  const mats = houseMaterials(), h = buildHouses(o, mats)
  return { ...h, object: h.lod, mats, dispose: () => disposeHouses(h.lod, mats) }
}
