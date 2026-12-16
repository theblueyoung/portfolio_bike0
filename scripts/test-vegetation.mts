// Node test: Australian vegetation (geometry budgets, heights, LOD partition with hysteresis, scatter rules).
// Run: npx tsx scripts/test-vegetation.mts
import * as THREE from 'three'
import { buildVegetation, nearGeometry, farGeometry, scatter, SPECIES, VEG_BUDGET, HEIGHT } from '../src/scene/sydney/vegetation.build.ts'

let fail = 0
const ok = (c: boolean, m: string) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${m}`); if (!c) fail++ }
const tris = (g: THREE.BufferGeometry) => (g.index ? g.index.count : g.attributes.position.count) / 3

for (const s of SPECIES) {
  const n = nearGeometry(s), f = farGeometry(s)
  ok(tris(n) <= VEG_BUDGET.nearTris[s], `${s}: near ${tris(n)} tris ≤ ${VEG_BUDGET.nearTris[s]}`)
  ok(tris(f) <= VEG_BUDGET.farTris[s], `${s}: far ${tris(f)} tris ≤ ${VEG_BUDGET.farTris[s]}`)
  n.computeBoundingBox(); f.computeBoundingBox()
  const hn = n.boundingBox!.max.y, hf = f.boundingBox!.max.y
  ok(n.boundingBox!.min.y > -0.3 && f.boundingBox!.min.y > -0.3, `${s}: rooted at the ground (near min y ${n.boundingBox!.min.y.toFixed(2)})`)
  ok(Math.abs(hn - hf) / hn < 0.25, `${s}: far silhouette height ${hf.toFixed(1)} ≈ near ${hn.toFixed(1)} (no pop)`)
  const wn = n.boundingBox!.max.x - n.boundingBox!.min.x, wf = f.boundingBox!.max.x - f.boundingBox!.min.x
  ok(Math.abs(wn - wf) / wn < 0.4, `${s}: far width ${wf.toFixed(1)} ≈ near ${wn.toFixed(1)}`)
}

// scatter rules
const avoid = [{ x: 0, z: 0, r: 15 }, { x: 60, z: 40, r: 10 }]
const plants = scatter({ seed: 9, area: { x0: -100, x1: 100, z0: -80, z1: 80 }, counts: { gum: 30, norfolk: 12, palm: 15, shrub: 80 }, avoid })
const plants2 = scatter({ seed: 9, area: { x0: -100, x1: 100, z0: -80, z1: 80 }, counts: { gum: 30, norfolk: 12, palm: 15, shrub: 80 }, avoid })
ok(JSON.stringify(plants) === JSON.stringify(plants2), `scatter: deterministic (${plants.length} plants)`)
ok(plants.every((p) => !avoid.some((a) => Math.hypot(a.x - p.x, a.z - p.z) < a.r)), 'scatter: no plant inside an exclusion circle')
let close = 0
for (let i = 0; i < plants.length; i++) for (let j = i + 1; j < plants.length; j++) if (plants[i].species === plants[j].species && plants[i].species !== 'shrub' && Math.hypot(plants[i].x - plants[j].x, plants[i].z - plants[j].z) < 5.9) close++
ok(close === 0, `scatter: trees of one species keep their spacing (${close} too close)`)
for (const s of SPECIES) {
  const hs = plants.filter((p) => p.species === s).map((p) => (p.scale ?? 1) * nearGeometry(s).boundingBox!.max.y)
  ok(hs.length > 0 && hs.every((h) => h >= HEIGHT[s][0] * 0.95 && h <= HEIGHT[s][1] * 1.05), `scatter: ${s} heights ${Math.min(...hs).toFixed(1)}–${Math.max(...hs).toFixed(1)} m in range ${HEIGHT[s].join('–')}`)
}

// LOD partition with hysteresis
const veg = buildVegetation({ plants, lodDistance: 70, hysteresis: 6 })
const cam = new THREE.PerspectiveCamera(50, 1, 0.1, 3000)
cam.position.set(0, 2, 0); cam.updateMatrixWorld()
const c1 = veg.updateLod(cam)
ok(c1.near + c1.far === plants.length, `lod: every plant drawn exactly once (${c1.near} near + ${c1.far} far = ${plants.length})`)
let wrong = 0
for (const s of veg.species) s.list.forEach((p, i) => { const d = Math.hypot(p.x, p.z); if ((d < 64 && !s.isNear[i]) || (d > 76 && s.isNear[i])) wrong++ })
ok(wrong === 0, `lod: near = within ~70 m of the camera (${wrong} misplaced)`)
let dc = 0; veg.group.traverse((x) => { if ((x as THREE.Mesh).isMesh && x.visible) dc++ })
ok(dc <= VEG_BUDGET.drawCallsPerSpecies * SPECIES.length, `lod: ${dc} draw calls ≤ ${VEG_BUDGET.drawCallsPerSpecies * SPECIES.length}`)
// hysteresis: a plant just past the threshold does not flip back and forth when the camera jitters by 1 m
const target = plants.map((p) => ({ p, d: Math.hypot(p.x, p.z) })).find(({ d }) => d > 70 && d < 74)
if (target) {
  const dir = new THREE.Vector3(target.p.x, 0, target.p.z).normalize()
  let flips = 0, last = -1
  for (let k = 0; k < 10; k++) {
    cam.position.set(dir.x * (k % 2 ? 1 : 0), 2, dir.z * (k % 2 ? 1 : 0)); cam.updateMatrixWorld(); veg.updateLod(cam)
    const s = veg.species.find((x) => x.sp === target.p.species)!, i = s.list.indexOf(target.p)
    if (last >= 0 && s.isNear[i] !== last) flips++
    last = s.isNear[i]
  }
  ok(flips === 0, `lod: hysteresis prevents flicker at the boundary (${flips} flips)`)
} else ok(true, 'lod: (no plant near the boundary to test hysteresis)')
cam.position.set(2000, 2, 0); cam.updateMatrixWorld()
const c2 = veg.updateLod(cam)
ok(c2.near === 0 && c2.far === plants.length, 'lod: everything far when the camera is far away')
let triNear = 0, triFar = 0
for (const s of veg.species) { triNear += tris(s.near.geometry) * s.list.length; triFar += tris(s.far.geometry) * s.list.length }
ok(triFar < triNear * 0.12, `lod: far set is ${(100 * triFar / triNear).toFixed(1)}% of the near triangles`)
veg.update(3, 0.5); ok(veg.species.every((s) => s.uniforms.uTime.value === 3 && s.uniforms.uWind.value === 0.5), 'sway: update(t, wind) reaches every species')

console.log(fail ? `\n${fail} check(s) failed` : '\nall checks passed')
process.exit(fail ? 1 : 0)
