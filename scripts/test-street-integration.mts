// Node integration test: a suburban street built from the standalone modules — AU street kit (markings + lights),
// houses on both sides and street trees on the nature strip. Checks total budget and cross-module clearances.
// Run: npx tsx scripts/test-street-integration.mts
import * as THREE from 'three'
import { buildStreet } from '../src/scene/sydney/street.ts'
import { buildHouses, STYLE_SIZE } from '../src/scene/sydney/houses.build.ts'
import { buildVegetation, plantsAlong } from '../src/scene/sydney/vegetation.build.ts'
import { streetExample, STREET_SECTION } from '../src/scene/sydney/streetExample.config.ts'

let fail = 0
const ok = (c: boolean, m: string) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${m}`); if (!c) fail++ }
const ex = streetExample()
const { curve, lots, poles, trees, kerb } = ex, backyard = ex.gardens
const { verge: VERGE, footpath: FOOTPATH } = STREET_SECTION
const street = buildStreet(ex.street)
const houses = buildHouses({ lots })
const veg = buildVegetation({ plants: [...trees, ...backyard] })

// nearest distance from a point to the centre line (dense sampling)
const pts = curve.getSpacedPoints(600)
const dCentre = (x: number, z: number) => Math.min(...pts.map((p) => Math.hypot(p.x - x, p.z - z)))

// 1 clearances
const housesOnRoad = lots.filter((l) => dCentre(l.x, l.z) - STYLE_SIZE[l.style!].d / 2 < kerb + VERGE + FOOTPATH - 0.3)
ok(housesOnRoad.length === 0, `houses behind the footpath (${housesOnRoad.length} encroach; front ≥ ${(kerb + VERGE + FOOTPATH).toFixed(1)} m from centre)`)
const treesOnRoad = trees.filter((t) => { const d = dCentre(t.x, t.z); return d < kerb + 0.6 || d > kerb + VERGE - 0.3 })
ok(treesOnRoad.length === 0, `street trees stay on the nature strip (${trees.length} trees, ${treesOnRoad.length} off it)`)
const treeVsPole = trees.filter((t) => poles.some((p) => Math.hypot(p.x - t.x, p.z - t.z) < 4))
ok(treeVsPole.length === 0, `trees ≥ 4 m from street-light poles (${treeVsPole.length} too close; ${poles.length} poles)`)
const poleOnRoad = poles.filter((p) => dCentre(p.x, p.z) < kerb + 0.3)
ok(poleOnRoad.length === 0, `light poles behind the kerb (${poleOnRoad.length} on the road)`)
const treeInHouse = [...trees, ...backyard].filter((t) => lots.some((l) => Math.hypot(l.x - t.x, l.z - t.z) < Math.min(STYLE_SIZE[l.style!].w, STYLE_SIZE[l.style!].d) / 2 + 0.5))
ok(treeInHouse.length === 0, `no plant inside a house (${treeInHouse.length})`)
const yardOnStreet = backyard.filter((t) => dCentre(t.x, t.z) < kerb + VERGE + FOOTPATH + 0.5)
ok(yardOnStreet.length === 0, `garden plants off the road / footpath (${yardOnStreet.length} of ${backyard.length})`)

// 2 budget: camera on the road, mid-street — all near-LOD objects visible
const cam = new THREE.PerspectiveCamera(55, 16 / 9, 0.1, 3000)
const mid = curve.getPointAt(0.5); cam.position.set(mid.x, 2, mid.z); cam.updateMatrixWorld()
const scene = new THREE.Scene(); scene.add(street.group, houses.lod, veg.group); scene.updateMatrixWorld(true)
houses.lod.update(cam); const vc = veg.updateLod(cam)
let dc = 0, tris = 0
scene.traverseVisible((o) => {
  const m = o as THREE.Mesh; if (!m.isMesh) return
  const im = o as THREE.InstancedMesh; if (im.isInstancedMesh && im.count === 0) return
  dc++; const g = m.geometry; tris += ((g.index ? g.index.count : g.attributes.position.count) / 3) * (im.isInstancedMesh ? im.count : 1)
})
ok(dc <= 18, `whole street: ${dc} draw calls ≤ 18 (${lots.length} houses, ${poles.length} lights, ${trees.length + backyard.length} plants: ${vc.near} near / ${vc.far} far)`)
ok(tris <= 60000, `whole street: ${tris.toFixed(0)} triangles ≤ 60k`)
// far: camera 400 m away — houses low LOD, plants far
cam.position.set(400, 60, -120); cam.updateMatrixWorld(); houses.lod.update(cam); veg.updateLod(cam)
let ftris = 0; scene.traverseVisible((o) => { const m = o as THREE.Mesh; if (!m.isMesh) return; const im = o as THREE.InstancedMesh; const g = m.geometry; ftris += ((g.index ? g.index.count : g.attributes.position.count) / 3) * (im.isInstancedMesh ? im.count : 1) })
ok(ftris < tris * 0.35, `far view drops to ${ftris.toFixed(0)} triangles (${((ftris / tris) * 100).toFixed(0)}% of near)`)
// determinism
const again = plantsAlong(curve, { offset: kerb + VERGE / 2, spacing: 16, species: 'gum', seed: 5, avoid: poles.map((p) => ({ x: p.x, z: p.z, r: 4 })) })
ok(JSON.stringify(again) === JSON.stringify(trees), 'plantsAlong deterministic for the same seed')

console.log(fail ? `\n${fail} check(s) failed` : '\nall checks passed')
process.exit(fail ? 1 : 0)
