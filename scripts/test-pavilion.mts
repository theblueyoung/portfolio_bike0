// Node test for the standalone beach pavilion builder: budgets, geometry sanity, LOD switching.
// Run: npx tsx scripts/test-pavilion.mts
import * as THREE from 'three'
import { buildPavilion, levelStats, PAVILION_BUDGET, disposePavilion } from '../src/scene/sydney/pavilion.ts'

let fail = 0
const ok = (cond: boolean, msg: string) => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${msg}`); if (!cond) fail++ }

for (const opts of [{}, { length: 44, depth: 12 }, { length: 80, bay: 4.5 }]) {
  const lod = buildPavilion(opts)
  const [hi, lo] = lod.levels.map((l) => l.object)
  const sh = levelStats(hi), sl = levelStats(lo)
  const tag = JSON.stringify(opts)
  ok(sh.drawCalls <= PAVILION_BUDGET.high.drawCalls, `${tag} high draw calls ${sh.drawCalls} ≤ ${PAVILION_BUDGET.high.drawCalls}`)
  ok(sh.triangles <= PAVILION_BUDGET.high.triangles, `${tag} high triangles ${sh.triangles} ≤ ${PAVILION_BUDGET.high.triangles}`)
  ok(sl.drawCalls <= PAVILION_BUDGET.low.drawCalls, `${tag} low draw calls ${sl.drawCalls} ≤ ${PAVILION_BUDGET.low.drawCalls}`)
  ok(sl.triangles <= PAVILION_BUDGET.low.triangles, `${tag} low triangles ${sl.triangles} ≤ ${PAVILION_BUDGET.low.triangles}`)

  // finite positions, sits on the ground, bounds match the declared dims
  let finite = true
  lod.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) for (const v of m.geometry.attributes.position.array as Float32Array) if (!Number.isFinite(v)) finite = false })
  ok(finite, `${tag} all vertex positions finite`)
  for (const [name, lvl] of [['high', hi], ['low', lo]] as const) {
    lvl.updateMatrixWorld(true)
    const b = new THREE.Box3()
    lvl.traverse((o) => {
      const im = o as THREE.InstancedMesh
      if (im.isInstancedMesh) { im.computeBoundingBox(); b.union(im.boundingBox!.clone().applyMatrix4(im.matrixWorld)) }
      else if ((o as THREE.Mesh).isMesh) b.expandByObject(o)
    })
    ok(b.min.y > -0.01 && b.min.y < 0.05, `${tag} ${name} base on ground (min.y=${b.min.y.toFixed(3)})`)
    const dm = lod.userData.dims
    ok(Math.abs(b.max.y - dm.height) < 1.0, `${tag} ${name} height ${b.max.y.toFixed(2)} ≈ ${dm.height.toFixed(2)}`)
    ok(b.max.x - b.min.x < dm.length + 2 && b.max.x - b.min.x > dm.length - 0.5, `${tag} ${name} length ${(b.max.x - b.min.x).toFixed(2)} ≈ ${dm.length}`)
  }

  // LOD switching by camera distance
  const cam = new THREE.PerspectiveCamera(50, 1, 0.1, 2000)
  cam.position.set(0, 2, 60); cam.updateMatrixWorld(); lod.updateMatrixWorld(); lod.update(cam)
  ok(hi.visible && !lo.visible, `${tag} near (60 m) shows high LOD`)
  cam.position.set(0, 2, 240); cam.updateMatrixWorld(); lod.update(cam)
  ok(!hi.visible && lo.visible, `${tag} far (240 m) shows low LOD`)
  disposePavilion(lod)
}

console.log(fail ? `\n${fail} check(s) failed` : '\nall checks passed')
process.exit(fail ? 1 : 0)
