import * as THREE from 'three'
import { CHAPTERS } from '../data/chapters'

const sm = (x: number) => x * x * (3 - 2 * x)
export interface Env {
  sky: THREE.Color; skyTop: THREE.Color; ground: THREE.Color; fog: THREE.Color
  fogFar: number; fogK: number; dist: number; height: number; fov: number; look: number
}
const tmp: Env = { sky: new THREE.Color(), skyTop: new THREE.Color(), ground: new THREE.Color(), fog: new THREE.Color(), fogFar: 200, fogK: 1, dist: 0, height: 0, fov: 0, look: 1.15 }
const a = new THREE.Color(), b = new THREE.Color()
/** Exponential-squared fog: density = FOG_EXP2_K / fogFar reaches ~98 % haze at a chapter's fogFar (√-ln 0.02 × 1.05).
 *  Compared with the old linear fog (35 m → fogFar) contrast falls off gradually with distance (aerial perspective). */
export const FOG_EXP2_K = 2.08
const BLEND = 0.05 // progress distance over which one chapter's look dissolves into the next

/** Blend chapter parameters across boundaries (continuous place-to-place transitions). */
export function envAt(t: number): Env {
  let i = 0
  for (let k = 0; k < CHAPTERS.length; k++) if (t >= CHAPTERS[k].start) i = k
  const cur = CHAPTERS[i], nxt = CHAPTERS[Math.min(i + 1, CHAPTERS.length - 1)]
  const toNext = nxt.start - t
  const f = i < CHAPTERS.length - 1 && toNext < BLEND ? sm(1 - toNext / BLEND) : 0
  for (const k of ['sky', 'skyTop', 'ground', 'fog'] as const) { a.set(cur[k]); b.set(nxt[k]); tmp[k].copy(a).lerp(b, f) }
  const mix = (x: number, y: number) => x + (y - x) * f
  tmp.fogFar = mix(cur.fogFar, nxt.fogFar)
  tmp.fogK = mix(cur.fogK ?? 1, nxt.fogK ?? 1)
  tmp.dist = mix(cur.cam.dist, nxt.cam.dist)
  tmp.height = mix(cur.cam.height, nxt.cam.height)
  tmp.fov = mix(cur.cam.fov, nxt.cam.fov)
  tmp.look = mix(cur.cam.look ?? 1.15, nxt.cam.look ?? 1.15)
  return tmp
}
