import * as THREE from 'three'
import { xf, type InstItem } from './Inst'
import { TIER } from '../config/quality'

/** Instanced facade detail for generic roadside buildings (all boxes; three lists = three existing materials). */
export interface FacadeLists { trim: InstItem[]; glass: InstItem[] }
export interface FacadeCtx {
  x: number; z: number // road-centre point the building is offset from
  rx: number; rz: number // right vector
  tx: number; tz: number // tangent
  side: number; yaw: number
  off: number; w: number; dep: number; h: number
  col: THREE.Color
  tower: boolean // glass-and-spandrel office tower (Gangnam) instead of punched-window masonry
  hasStorefront: boolean // Roots' wooden shopfronts are already modelled in World.tsx
}

const FLOOR = 3.2, BASE = 3.5 // storey height, ground-floor height
const STONE = new THREE.Color('#c9c2b4'), GLASS = new THREE.Color('#6f8fa0'), DOOR = new THREE.Color('#3f5563')
const METAL = new THREE.Color('#d9d4c8'), DARK = new THREE.Color('#3a3f45')
const AWN = ['#b4533f', '#3f6b73', '#c9a24a', '#5b6b8c'].map((c) => new THREE.Color(c))
// detail budget: low tier keeps bands + roof gear only on the lowest floors
const MAX_FLOORS = TIER === 'low' ? 5 : 14

export function facade(c: FacadeCtx, L: FacadeLists) {
  const { side, yaw, dep, h } = c
  const front = c.off - c.w / 2
  // deterministic per-building variant (kept off the shared rand() stream so building placement order is unchanged)
  const k = Math.abs(Math.floor(c.x * 13.7 + c.z * 7.3))
  const dark = c.col.clone().multiplyScalar(0.72)
  const put = (list: InstItem[], o: number, y: number, z: number, a: number, b: number, d: number, color: THREE.Color, rz = 0) =>
    list.push({ m: xf(c.x + c.rx * side * o + c.tx * z, y, c.z + c.rz * side * o + c.tz * z, a, b, d, yaw, 0, rz), c: color })

  const floors = Math.min(MAX_FLOORS, Math.floor((h - BASE) / FLOOR))
  const bays = Math.max(2, Math.round(dep / (c.tower ? 3 : 2.5))), bay = dep / bays
  const zAt = (j: number) => j * bay - dep / 2

  // ground floor: plinth, entrance with columns + handles + canopy, awnings over the other bays
  if (!c.hasStorefront) {
    put(L.trim, front - 0.07, 0.3, 0, 0.14, 0.6, dep + 0.1, DARK)
    const entry = k % bays
    for (let j = 0; j < bays; j++) {
      const mid = zAt(j) + bay / 2
      put(L.glass, front - 0.03, 1.55, mid, 0.06, 2.5, bay * 0.86, j === entry ? DOOR : GLASS)
      if (j === entry) {
        for (const s of [-1, 1]) put(L.trim, front - 0.2, 1.6, mid + s * bay * 0.42, 0.34, 3.0, 0.24, STONE) // entrance columns
        for (const s of [-1, 1]) put(L.trim, front - 0.1, 1.15, mid + s * 0.1, 0.07, 0.55, 0.035, METAL) // door pulls
        put(L.trim, front - 0.45, 3.12, mid, 0.95, 0.14, bay * 1.02, dark) // flat canopy
        put(L.trim, front - 0.04, 0.99, mid, 0.05, 0.05, bay * 0.8, METAL) // push bar
      } else if ((j + k) % 2 === 0) {
        put(L.trim, front - 0.42, 3.0, mid, 0.85, 0.07, bay * 0.9, AWN[(j + k) % AWN.length], side * 0.28) // sloped awning
        put(L.trim, front - 0.84, 2.82, mid, 0.04, 0.16, bay * 0.9, AWN[(j + k) % AWN.length]) // awning valance
      }
    }
  }

  // upper floors: slab bands, recessed glass between projecting piers, sills and lintels
  for (let f = 0; f < floors; f++) {
    const y0 = BASE + f * FLOOR
    put(L.trim, front - 0.09, y0, 0, 0.18, c.tower ? 0.16 : 0.24, dep + 0.1, c.tower ? dark : STONE) // floor band
    const wy = y0 + FLOOR * 0.52, wh = c.tower ? 2.15 : 1.5
    for (let j = 0; j < bays; j++) {
      const mid = zAt(j) + bay / 2
      put(L.glass, front - 0.02, wy, mid, 0.05, wh, bay * (c.tower ? 0.9 : 0.58), GLASS) // glass sits behind the frame
      if (j > 0) put(L.trim, front - (c.tower ? 0.07 : 0.12), wy, zAt(j), c.tower ? 0.14 : 0.24, FLOOR - 0.2, c.tower ? 0.08 : 0.17, c.tower ? DARK : dark) // pier / mullion
      if (!c.tower) {
        put(L.trim, front - 0.18, wy - wh / 2 - 0.06, mid, 0.36, 0.1, bay * 0.7, STONE) // projecting sill
        put(L.trim, front - 0.13, wy + wh / 2 + 0.06, mid, 0.26, 0.1, bay * 0.7, dark) // lintel
      }
    }
  }
  // parapet cap, rooftop plant (stair core, AC units, water tank on bigger blocks)
  put(L.trim, front - 0.07, h - 0.12, 0, 0.14, 0.24, dep + 0.1, STONE)
  const mz = (k % 3 - 1) * dep * 0.2
  put(L.trim, c.off, h + 0.95, mz, c.w * 0.38, 1.9, dep * 0.2, dark) // stair / lift core
  for (let i = 0; i < 2; i++) put(L.trim, c.off + (i ? 1 : -1) * c.w * 0.18, h + 0.4, -mz - dep * 0.22, 1.1, 0.8, 1.3, METAL) // AC units
  if (h > 14) put(L.trim, c.off, h + 1.3, dep * 0.32, 1.5, 2.6, 1.5, DARK) // tank / elevator overrun
}
