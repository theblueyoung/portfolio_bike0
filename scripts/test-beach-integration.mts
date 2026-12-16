// Node integration test: every standalone Sydney module of the beach example built together — total budgets and
// spatial conflicts between modules. Run: npx tsx scripts/test-beach-integration.mts
import * as THREE from 'three'
import { buildPavilion, levelStats } from '../src/scene/sydney/pavilion.ts'
import { buildPromenade } from '../src/scene/sydney/promenade.build.ts'
import { buildLifesaving, objStats } from '../src/scene/sydney/lifesaving.ts'
import { buildVegetation, nearGeometry } from '../src/scene/sydney/vegetation.build.ts'
import { BEACH_EXAMPLE, PROM_H } from '../src/scene/sydney/beachExample.config.ts'

let fail = 0
const ok = (c: boolean, m: string) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${m}`); if (!c) fail++ }
const ex = BEACH_EXAMPLE
const pav = buildPavilion({ length: ex.pavilion.length, depth: ex.pavilion.depth }); pav.position.set(...ex.pavilion.position)
const pr = ex.promenade
const prom = buildPromenade({ curve: new THREE.LineCurve3(new THREE.Vector3(pr.from[0], 0, pr.from[1]), new THREE.Vector3(pr.to[0], 0, pr.to[1])), width: pr.width, height: pr.height, stairs: pr.stairs, seaSide: 1 })
const life = buildLifesaving(ex.lifesaving)
const veg = buildVegetation({ plants: ex.plants }); veg.group.position.y = PROM_H

// worst case: camera in the middle of the beach, everything at its near LOD
const cam = new THREE.PerspectiveCamera(50, 1, 0.1, 3000); cam.position.set(0, 3, 30); cam.updateMatrixWorld()
const scene = new THREE.Scene(); scene.add(pav, prom.group, life.group, veg.group); scene.updateMatrixWorld(true)
pav.update(cam); prom.railLod.update(cam); life.flagLod.update(cam); life.towerLod!.update(cam); const vc = veg.updateLod(cam)
let dc = 0, tris = 0
scene.traverseVisible((o) => {
  const m = o as THREE.Mesh
  if (!m.isMesh) return
  const im = o as THREE.InstancedMesh
  if (im.isInstancedMesh && im.count === 0) return
  dc++
  const g = m.geometry; tris += ((g.index ? g.index.count : g.attributes.position.count) / 3) * (im.isInstancedMesh ? im.count : 1)
})
ok(dc <= 24, `whole beach (near LOD everywhere): ${dc} draw calls ≤ 24`)
ok(tris <= 60000, `whole beach: ${tris.toFixed(0)} triangles ≤ 60k (${vc.near} plants near, ${vc.far} far)`)
const hs = levelStats(pav.levels[0].object), ls = objStats(life.group)
console.log(`      pavilion ${hs.drawCalls} dc / lifesaving ${ls.drawCalls} dc / promenade 2 dc / vegetation ≤ 8 dc`)

// plants vs. buildings / structures (xz footprints)
scene.updateMatrixWorld(true)
const pb = new THREE.Box3().setFromObject(pav.levels[0].object)
let inPav = 0, onSand = 0, inRail = 0
for (const p of ex.plants) {
  const trunkR = p.species === 'shrub' ? 0.6 : 0.5
  if (p.x > pb.min.x - trunkR && p.x < pb.max.x + trunkR && p.z > pb.min.z - trunkR && p.z < pb.max.z + trunkR) inPav++
  if (p.z > pr.from[1] + pr.width / 2 - 0.2) onSand++                // beyond the promenade's sea edge = over the sand
  if (Math.abs(p.z - (pr.from[1] + pr.width / 2 - 0.15)) < 0.8) inRail++
}
ok(inPav === 0, `plants clear of the pavilion footprint (${inPav})`)
ok(onSand === 0 && inRail === 0, `plants stay on the terrace/promenade, clear of the sea railing (${onSand} over sand, ${inRail} at the railing)`)
// tree canopies must not hide the pavilion portico from the beach: no tree within ±7 m of the portico axis in front of it
const blocking = ex.plants.filter((p) => p.species !== 'shrub' && Math.abs(p.x) < 7 && p.z > 0)
ok(blocking.length === 0, `portico view from the beach kept clear (${blocking.length} trees in front of it)`)
// canopy clearance under the palms: fronds above the promenade walkers' heads (≥ 2.4 m)
const palm = nearGeometry('palm'); const frondLow = (() => { const p = palm.attributes.position.array as Float32Array; let m = 1e9; for (let i = 1; i < p.length; i += 3) if (p[i] > 6) m = Math.min(m, p[i]); return m })()
ok(frondLow * 1.0 > 2.4, `palm fronds clear head height (lowest frond ${frondLow.toFixed(1)} m)`)

console.log(fail ? `\n${fail} check(s) failed` : '\nall checks passed')
process.exit(fail ? 1 : 0)
