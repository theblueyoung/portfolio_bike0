// Node test: Australian houses (budgets, variety, determinism, orientation, LOD, street layout).
// Run: npx tsx scripts/test-houses.mts
import * as THREE from 'three'
import { buildHouses, lotsAlong, houseStats, HOUSES_BUDGET, STYLE_SIZE, type Lot } from '../src/scene/sydney/houses.build.ts'

let fail = 0
const ok = (c: boolean, m: string) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${m}`); if (!c) fail++ }

// one of each style, isolated, to check per-house geometry
for (const style of ['federation', 'weatherboard', 'terrace'] as const) {
  const h = buildHouses({ lots: [{ x: 0, z: 0, style, seed: 42 }] })
  const s = houseStats(h.high), l = houseStats(h.low)
  ok(s.drawCalls <= HOUSES_BUDGET.high.drawCalls && s.triangles <= HOUSES_BUDGET.high.trianglesPerHouse, `${style}: high ${s.drawCalls} dc / ${s.triangles} tris`)
  ok(l.drawCalls <= HOUSES_BUDGET.low.drawCalls && l.triangles <= HOUSES_BUDGET.low.trianglesPerHouse, `${style}: low ${l.drawCalls} dc / ${l.triangles} tris`)
  h.lod.updateWorldMatrix(true, true)
  const box = new THREE.Box3().setFromObject(h.high)
  ok(Math.abs(box.min.y) < 0.01, `${style}: on the ground (min y ${box.min.y.toFixed(3)})`)
  ok(box.max.y > 3 && box.max.y < 9.5, `${style}: height ${box.max.y.toFixed(2)} m`)
  const { w, d } = STYLE_SIZE[style]
  ok(box.max.x - box.min.x < w + 2.2 && box.max.z - box.min.z < d + 7, `${style}: footprint ${(box.max.x - box.min.x).toFixed(1)} × ${(box.max.z - box.min.z).toFixed(1)} m within the lot`)
  // the street (+Z) side carries the glazing: glass centroid in front of the house centre
  const glass = h.high.getObjectByName('house-glass') as THREE.Mesh
  const gb = new THREE.Box3().setFromObject(glass)
  ok(gb.max.z > d / 2 - 0.1, `${style}: windows on the street-facing (+Z) facade`)
  // roof faces point up
  const rn = (h.high.getObjectByName('house-roofs') as THREE.Mesh).geometry.attributes.normal // normalised int8
  let bad = 0; for (let i = 0; i < rn.count; i++) if (rn.getY(i) <= 0.05) bad++
  ok(bad === 0, `${style}: all roof faces point upward (${bad} bad normals)`)
  // walls are not covered by nothing: walls bucket present, roof sits above the eaves
  const wb = new THREE.Box3().setFromObject(h.high.getObjectByName('house-walls')!), rb = new THREE.Box3().setFromObject(h.high.getObjectByName('house-roofs')!)
  ok(rb.max.y >= wb.max.y - 1.3, `${style}: roof top ${rb.max.y.toFixed(2)} ≥ wall top ${wb.max.y.toFixed(2)} − parapet`)
}

// build cost (one street of houses is built synchronously on mount: keep it well under a frame budget's worth of hitch)
{
  const lots0 = [...lotsAlong(new THREE.LineCurve3(new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0, -240)), { side: 1, setback: 12, spacing: 13, seed: 3 }), ...lotsAlong(new THREE.LineCurve3(new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0, -240)), { side: -1, setback: 12, spacing: 13, seed: 4 })]
  buildHouses({ lots: lots0 }) // warm-up
  const ts: number[] = []; let hh!: ReturnType<typeof buildHouses>
  for (let i = 0; i < 5; i++) { const t = performance.now(); hh = buildHouses({ lots: lots0 }); ts.push(performance.now() - t) }
  let bytes = 0; hh.lod.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) for (const at of Object.values(m.geometry.attributes)) bytes += (at as THREE.BufferAttribute).array.byteLength })
  const med = ts.sort((x, y) => x - y)[2], perVert = bytes / hh.lod.children.reduce((n, c) => { let k = 0; c.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) k += m.geometry.attributes.position.count }); return n + k }, 0)
  ok(med < 40, `build: ${lots0.length} houses in ${med.toFixed(1)} ms (node, median of 5; < 40)`)
  ok(perVert <= 20, `build: ${perVert.toFixed(0)} B/vertex on the GPU (f32 position, int8 normal, uint8 colour + pattern; ≤ 20)`)
}

// determinism + variety on a street of 30 lots
const street = new THREE.CatmullRomCurve3([new THREE.Vector3(0, 0, 0), new THREE.Vector3(120, 0, 20), new THREE.Vector3(260, 0, 0)])
const lots: Lot[] = [...lotsAlong(street, { side: 1, setback: 4, spacing: 14, seed: 7 }), ...lotsAlong(street, { side: -1, setback: 4, spacing: 14, seed: 8 })]
const a = buildHouses({ lots }), b = buildHouses({ lots })
const hash = (o: THREE.Object3D) => { let s = 0; o.traverse((x) => { const m = x as THREE.Mesh; if (m.isMesh) { const p = m.geometry.attributes.position.array as Float32Array; for (let i = 0; i < p.length; i += 97) s = (s * 31 + Math.round(p[i] * 100)) | 0 } }); return s }
ok(hash(a.high) === hash(b.high), `street: deterministic for the same seeds (${lots.length} houses)`)
const styles = new Set(a.meta.map((m) => m.style))
ok(styles.size === 3, `street: all three styles present (${[...styles].join(', ')})`)
const colours = new Set<string>()
const wc = (a.high.getObjectByName('house-walls') as THREE.Mesh).geometry.attributes.color // normalised uint8
for (let i = 0; i < wc.count; i += 36) colours.add(`${wc.getX(i).toFixed(2)},${wc.getY(i).toFixed(2)},${wc.getZ(i).toFixed(2)}`)
ok(colours.size >= 6, `street: wall colour variety (${colours.size} distinct)`)
const s = houseStats(a.high), l = houseStats(a.low)
ok(s.drawCalls <= HOUSES_BUDGET.high.drawCalls, `street: ${lots.length} houses in ${s.drawCalls} draw calls (${s.triangles} tris, ${(s.triangles / lots.length).toFixed(0)}/house)`)
ok(l.drawCalls === 1, `street: far LOD 1 draw call (${l.triangles} tris)`)
// no overlapping lots on the same side (front widths along the street)
let overlaps = 0
for (const side of [1, -1]) {
  const sideLots = lots.filter((_, i) => (i < lots.length / 2) === (side === 1)) // approximate split by construction order
  for (let i = 1; i < sideLots.length; i++) {
    const p = sideLots[i - 1], q = sideLots[i]
    const need = (STYLE_SIZE[p.style!].w + STYLE_SIZE[q.style!].w) / 2
    if (Math.hypot(p.x - q.x, p.z - q.z) < need - 0.1) overlaps++
  }
}
ok(overlaps === 0, `street: neighbouring houses do not overlap (${overlaps})`)
// houses face the street: the lot's +Z axis points back to the curve
let wrong = 0
for (const m of a.meta) {
  const c = new THREE.Vector3().setFromMatrixPosition(m.matrix), f = new THREE.Vector3(0, 0, 1).transformDirection(m.matrix)
  let best = new THREE.Vector3(), bd = 1e9
  for (let i = 0; i <= 400; i++) { const q = street.getPointAt(i / 400); const dd = q.distanceTo(c); if (dd < bd) { bd = dd; best = q } }
  if (f.dot(best.clone().sub(c).setY(0).normalize()) < 0.9) wrong++
}
ok(wrong === 0, `street: every house fronts the street (${wrong} wrong)`)
// LOD
const cam = new THREE.PerspectiveCamera(50, 1, 0.1, 5000)
a.lod.updateWorldMatrix(true, true)
cam.position.copy(a.lod.position).add(new THREE.Vector3(0, 5, 40)); cam.updateMatrixWorld(); a.lod.update(cam)
ok(a.high.visible && !a.low.visible, 'street: near → detailed houses')
cam.position.copy(a.lod.position).add(new THREE.Vector3(0, 50, 900)); cam.updateMatrixWorld(); a.lod.update(cam)
ok(!a.high.visible && a.low.visible, 'street: far → merged massing')

console.log(fail ? `\n${fail} check(s) failed` : '\nall checks passed')
process.exit(fail ? 1 : 0)
