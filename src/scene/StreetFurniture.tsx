import { useEffect, useMemo } from 'react'
import * as THREE from 'three'
import Inst, { xf, type InstItem } from './Inst'
import { pointAt, tangentAt, rightOf, tAtZ } from './path'
import { __streetSignPlaces } from './StreetSigns'

/**
 * Gangnam side-street furniture (standalone module — not wired into the app yet).
 * Fills the empty pavement edge with muted, low-saturation props so the side lanes stop reading flat:
 *   bench   — pale timber slats on steel legs, faces the road
 *   planter — terrazzo box with two clipped shrubs
 *   grating — flat steel drain grating along the kerb line
 * - Section: original z -150 … -320, resolved through tAtZ / pointAt / tangentAt / rightOf; both sides, 6.5 m from the centre line.
 * - Auto layout keeps ≥ SIGN_CLEAR from every StreetSigns poster (uses its exported placement, read-only).
 * - Per-item control: pass `items` to replace the auto layout, or `avoid` (circles, world xz) to drop auto items that
 *   would collide with existing trees/props. `exclude` filters by kind.
 * - Rendering: Inst instancing, 5 draw calls total (timber, steel, terrazzo, shrub, grating); procedural 128px textures only.
 */

export type FurnKind = 'bench' | 'planter' | 'grating'
export interface FurnItem { kind: FurnKind; x: number; z: number; yaw: number }
export interface AvoidCircle { x: number; z: number; r: number }

const Z_FROM = -150, Z_TO = -320
const SIDE_OFFSET = 6.5
const STRIDE = 17                   // m between stations on one side
const SIGN_CLEAR = 6                // m clearance to any street-sign pole
const KINDS: FurnKind[] = ['bench', 'planter', 'grating']
const RADIUS: Record<FurnKind, number> = { bench: 1.1, planter: 0.8, grating: 0.6 }

/** auto layout (deterministic); returns world-space items */
export function layoutFurniture(opts: { avoid?: AvoidCircle[]; exclude?: FurnKind[] } = {}): FurnItem[] {
  const t0 = tAtZ(Z_FROM), t1 = tAtZ(Z_TO), N = 400
  const p = new THREE.Vector3(), tan = new THREE.Vector3(), r = new THREE.Vector3()
  const ts: number[] = [], ds: number[] = []
  let prev: THREE.Vector3 | null = null, acc = 0
  for (let i = 0; i <= N; i++) {
    const t = t0 + ((t1 - t0) * i) / N
    pointAt(t, p)
    if (prev) acc += p.distanceTo(prev)
    prev = (prev ?? new THREE.Vector3()).copy(p)
    ts.push(t); ds.push(acc)
  }
  const at = (s: number) => {
    let i = 1; while (i < ds.length - 1 && ds[i] < s) i++
    const k = (s - ds[i - 1]) / Math.max(1e-6, ds[i] - ds[i - 1])
    return ts[i - 1] + (ts[i] - ts[i - 1]) * Math.min(1, Math.max(0, k))
  }
  const signs = __streetSignPlaces()
  const avoid = opts.avoid ?? []
  const out: FurnItem[] = []
  let n = 0
  for (const side of [1, -1]) {
    for (let s = 14 + (side === 1 ? 0 : STRIDE / 2); s <= acc - 6; s += STRIDE) {
      const kind = KINDS[n++ % KINDS.length]
      if (opts.exclude?.includes(kind)) continue
      const t = at(s)
      pointAt(t, p); tangentAt(t, tan); rightOf(tan, r)
      const x = p.x + r.x * side * SIDE_OFFSET, z = p.z + r.z * side * SIDE_OFFSET
      if (signs.some((q) => Math.hypot(q.x - x, q.z - z) < SIGN_CLEAR)) continue
      if (avoid.some((a) => Math.hypot(a.x - x, a.z - z) < a.r + RADIUS[kind])) continue
      // bench / planter face the road; gratings run along the kerb (tangent direction)
      const face = Math.atan2(-r.x * side, -r.z * side)
      out.push({ kind, x, z, yaw: face })
    }
  }
  return out
}

function speckle(base: string, flecks: string[], n: number) {
  const c = document.createElement('canvas'); c.width = c.height = 128
  const g = c.getContext('2d')!
  g.fillStyle = base; g.fillRect(0, 0, 128, 128)
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  for (let i = 0; i < n; i++) { g.fillStyle = flecks[Math.floor(rnd() * flecks.length)]; g.beginPath(); g.arc(rnd() * 128, rnd() * 128, 0.8 + rnd() * 2.2, 0, 7); g.fill() }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping
  return t
}
function slots() {
  const c = document.createElement('canvas'); c.width = 128; c.height = 64
  const g = c.getContext('2d')!
  g.fillStyle = '#3d434a'; g.fillRect(0, 0, 128, 64)
  g.fillStyle = '#14171a'; for (let i = 0; i < 9; i++) g.fillRect(8 + i * 13, 8, 6, 48)
  g.strokeStyle = '#5a626b'; g.lineWidth = 3; g.strokeRect(1.5, 1.5, 125, 61)
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4
  return t
}

const _b = new THREE.Matrix4()
const local = (base: THREE.Matrix4, x: number, y: number, z: number, sx: number, sy: number, sz: number, yaw = 0) =>
  new THREE.Matrix4().multiplyMatrices(base, _b.copy(xf(x, y, z, sx, sy, sz, yaw)))

export default function StreetFurniture({ items, avoid, exclude }: { items?: FurnItem[]; avoid?: AvoidCircle[]; exclude?: FurnKind[] } = {}) {
  const list = useMemo(() => items ?? layoutFurniture({ avoid, exclude }), [items, avoid, exclude])

  const mats = useMemo(() => {
    const terrazzoTex = speckle('#d3cdc1', ['#a8a196', '#eee9de', '#8e8a82', '#c2b9a6'], 260)
    const gratTex = slots()
    return {
      wood: new THREE.MeshStandardMaterial({ color: '#a98b6c', roughness: 0.85 }),
      steel: new THREE.MeshStandardMaterial({ color: '#5b636d', metalness: 0.6, roughness: 0.45 }),
      terrazzo: new THREE.MeshStandardMaterial({ color: '#ffffff', map: terrazzoTex, roughness: 0.7 }),
      shrub: new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.95, flatShading: true }),
      grating: new THREE.MeshStandardMaterial({ color: '#ffffff', map: gratTex, metalness: 0.35, roughness: 0.6 }),
      tex: [terrazzoTex, gratTex],
    }
  }, [])
  // textures, materials and geometries go to <instancedMesh args>, which R3F does not dispose: free them on unmount
  useEffect(() => () => {
    mats.tex.forEach((t) => t.dispose())
    ;[mats.wood, mats.steel, mats.terrazzo, mats.shrub, mats.grating].forEach((m) => m.dispose())
  }, [mats])

  const geo = useMemo(() => ({ box: new THREE.BoxGeometry(1, 1, 1), blob: new THREE.IcosahedronGeometry(0.5, 1) }), [])
  useEffect(() => () => { geo.box.dispose(); geo.blob.dispose() }, [geo])

  const L = useMemo(() => {
    const wood: InstItem[] = [], steel: InstItem[] = [], terr: InstItem[] = [], shrub: InstItem[] = [], grat: InstItem[] = []
    const W = new THREE.Color('#ffffff')
    const greens = ['#5e7a52', '#6b8559', '#4f6b4a'].map((c) => new THREE.Color(c))
    list.forEach((it, i) => {
      const base = xf(it.x, 0, it.z, 1, 1, 1, it.yaw)
      if (it.kind === 'bench') {
        wood.push({ m: local(base, 0, 0.46, 0.02, 1.7, 0.06, 0.42), c: W })        // seat
        wood.push({ m: local(base, 0, 0.78, -0.2, 1.7, 0.34, 0.05), c: W })        // back (towards the building)
        for (const sx of [-0.72, 0.72]) {
          steel.push({ m: local(base, sx, 0.22, 0.02, 0.06, 0.44, 0.4), c: W })    // leg
          steel.push({ m: local(base, sx, 0.62, -0.2, 0.05, 0.36, 0.05), c: W })   // back strut
        }
      } else if (it.kind === 'planter') {
        terr.push({ m: local(base, 0, 0.3, 0, 0.9, 0.6, 0.9), c: W })
        shrub.push({ m: local(base, -0.15, 0.82, 0.05, 0.8, 0.62, 0.8), c: greens[i % 3] })
        shrub.push({ m: local(base, 0.2, 0.95, -0.12, 0.6, 0.5, 0.6), c: greens[(i + 1) % 3] })
      } else {
        grat.push({ m: local(base, 0, 0.03, 0, 0.45, 0.05, 1.1, Math.PI / 2), c: W }) // long side along the road
      }
    })
    return { wood, steel, terr, shrub, grat }
  }, [list])

  return (
    <group name="street-furniture">
      <Inst list={L.wood} geometry={geo.box} material={mats.wood} />
      <Inst list={L.steel} geometry={geo.box} material={mats.steel} />
      <Inst list={L.terr} geometry={geo.box} material={mats.terrazzo} />
      <Inst list={L.shrub} geometry={geo.blob} material={mats.shrub} />
      <Inst list={L.grat} geometry={geo.box} material={mats.grating} cast={false} />
    </group>
  )
}
