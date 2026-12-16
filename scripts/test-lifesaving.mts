// Node test: lifesaving kit (flags, tower, LOD, wind direction) and the beach placement example with the pavilion.
// Run: npx tsx scripts/test-lifesaving.mts
import * as THREE from 'three'
import { buildLifesaving, objStats, LIFESAVING_BUDGET, FLAG, TOWER, disposeLifesaving } from '../src/scene/sydney/lifesaving.ts'
import { buildPavilion } from '../src/scene/sydney/pavilion.ts'
import { BEACH_EXAMPLE, WATER_Z, PROM_H } from '../src/scene/sydney/beachExample.config.ts'
import { buildPromenade } from '../src/scene/sydney/promenade.build.ts'

let fail = 0
const ok = (c: boolean, m: string) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${m}`); if (!c) fail++ }
const P = new THREE.Vector3(), Q = new THREE.Quaternion(), S = new THREE.Vector3()

function worldBox(o: THREE.Object3D) {
  o.updateWorldMatrix(true, true) // include parents (LOD levels sit under a positioned LOD)
  const b = new THREE.Box3()
  o.traverse((x) => {
    const im = x as THREE.InstancedMesh
    if (im.isInstancedMesh) { im.computeBoundingBox(); b.union(im.boundingBox!.clone().applyMatrix4(im.matrixWorld)) }
    else if ((x as THREE.Mesh).isMesh) b.expandByObject(x)
  })
  return b
}

for (const [tag, o] of [
  ['default', {}],
  ['3 flags, rotated tower, offshore wind', { flags: [[-10, 5], [0, 8], [12, 4]] as [number, number][], tower: { x: 3, z: -6, yaw: 0.6 }, windDir: [-0.3, 1] as [number, number] }],
] as const) {
  const k = buildLifesaving(o)
  // budgets
  const fl = objStats(k.poles).drawCalls + 1 // one cloth level visible at a time
  ok(fl <= LIFESAVING_BUDGET.flags.drawCalls, `${tag}: flags draw calls ${fl} ≤ ${LIFESAVING_BUDGET.flags.drawCalls}`)
  const [th, tl] = k.towerLod!.levels.map((l) => objStats(l.object))
  ok(th.drawCalls <= LIFESAVING_BUDGET.towerHigh.drawCalls && th.triangles <= LIFESAVING_BUDGET.towerHigh.triangles, `${tag}: tower high ${th.drawCalls} dc / ${th.triangles} tris`)
  ok(tl.drawCalls <= LIFESAVING_BUDGET.towerLow.drawCalls && tl.triangles <= LIFESAVING_BUDGET.towerLow.triangles, `${tag}: tower low ${tl.drawCalls} dc / ${tl.triangles} tris`)

  // tower sits on the ground in both LODs and is tall enough to see over the crowd
  for (const [name, lvl] of k.towerLod!.levels.map((l, i) => [i ? 'low' : 'high', l.object] as const)) {
    const b = worldBox(lvl)
    ok(Math.abs(b.min.y) < 0.02, `${tag}: tower ${name} on the ground (min.y ${b.min.y.toFixed(3)})`)
    ok(b.max.y > TOWER.deck + 2 && b.max.y < 8, `${tag}: tower ${name} height ${b.max.y.toFixed(2)} m`)
  }
  // tower glass faces local +Z (rotated by yaw in world)
  const glass = k.towerLod!.getObjectByName('tower-glass') as THREE.InstancedMesh
  let front = false; for (let i = 0; i < glass.count; i++) { const m = new THREE.Matrix4(); glass.getMatrixAt(i, m); m.decompose(P, Q, S); if (P.z > TOWER.cabD / 2 - 0.2 && S.x > 2) front = true }
  ok(front, `${tag}: lookout glazing on the sea-facing (+Z) side`)

  // flags: pole bases on the ground at the requested points, cloth streams downwind
  const wd = new THREE.Vector2(...((o as { windDir?: [number, number] }).windDir ?? [1, -0.4])).normalize()
  const hi = k.flagLod.levels[0].object as THREE.InstancedMesh
  k.group.updateMatrixWorld(true)
  let downwind = true, onGround = true
  k.flags.forEach(([x, z], i) => {
    const pm = new THREE.Matrix4(); k.poles.getMatrixAt(i, pm); pm.decompose(P, Q, S)
    if (Math.abs(P.y) > 1e-6 || Math.hypot(P.x - x, P.z - z) > 1e-6) onGround = false
    const cm = new THREE.Matrix4(); hi.getMatrixAt(i, cm)
    const root = new THREE.Vector3(0, 0, 0).applyMatrix4(cm).applyMatrix4(hi.matrixWorld)
    const tip = new THREE.Vector3(FLAG.w, 0, 0).applyMatrix4(cm).applyMatrix4(hi.matrixWorld)
    const d = new THREE.Vector2(tip.x - root.x, tip.z - root.z).normalize()
    if (d.dot(wd) < 0.999) downwind = false
    if (Math.hypot(root.x - x, root.z - z) > 1e-4 || root.y < FLAG.pole - 0.2) onGround = false
  })
  ok(onGround, `${tag}: poles on the ground and cloth hoisted at the pole top`)
  ok(downwind, `${tag}: every flag streams downwind`)

  // LOD switching
  const cam = new THREE.PerspectiveCamera(50, 1, 0.1, 3000)
  const at = (d: number) => { cam.position.set(k.flagLod.position.x, 2, k.flagLod.position.z + d); cam.updateMatrixWorld(); k.group.updateMatrixWorld(true); k.flagLod.update(cam); k.towerLod!.update(cam) }
  at(30); ok(k.flagLod.levels[0].object.visible && k.towerLod!.levels[0].object.visible, `${tag}: near → animated cloth + detailed tower`)
  at(400); ok(k.flagLod.levels[1].object.visible && k.towerLod!.levels[1].object.visible, `${tag}: far → static cloth + merged tower`)
  // wind update sets uniforms
  k.update(2.5, 0.7)
  ok(true, `${tag}: update(t, wind) callable`)
  disposeLifesaving(k.group)
}

// ---------- placement example ----------
const ex = BEACH_EXAMPLE
const pav = buildPavilion({ length: ex.pavilion.length, depth: ex.pavilion.depth })
pav.position.set(...ex.pavilion.position); pav.rotation.y = ex.pavilion.rotationY
const pb = worldBox(pav.levels[0].object)
const kit = buildLifesaving(ex.lifesaving)
const tb = worldBox(kit.towerLod!)
const fb = worldBox(kit.poles)
ok(!pb.intersectsBox(tb) && !pb.intersectsBox(fb), `example: tower and flags clear of the pavilion (pavilion front z ${pb.max.z.toFixed(1)}, tower back z ${tb.min.z.toFixed(1)})`)
ok(tb.min.z - pb.max.z > 15, `example: ≥ 15 m of open sand between the pavilion and the tower (${(tb.min.z - pb.max.z).toFixed(1)} m)`)
const fx = ex.lifesaving.flags.map((f) => f[0])
ok(ex.lifesaving.tower.x > Math.min(...fx) && ex.lifesaving.tower.x < Math.max(...fx), 'example: tower stands between the flags (watches the patrolled area)')
ok(ex.lifesaving.flags.every((f) => f[1] < WATER_Z && f[1] > tb.max.z), 'example: flags between the tower and the water line')
ok(Math.abs(fx[1] - fx[0]) >= 30, `example: patrolled area width ${Math.abs(fx[1] - fx[0])} m (≥ 30)`)
ok(tb.max.z < WATER_Z - 10, 'example: tower well above the water line')
ok(fb.min.y > -0.01 && tb.min.y > -0.02, 'example: flags and tower on the sand')
ok(Math.abs(pb.min.y - PROM_H) < 0.05, `example: pavilion stands on the terrace at promenade level (base y ${pb.min.y.toFixed(2)})`)
const pr = ex.promenade
const prom = buildPromenade({ curve: new THREE.LineCurve3(new THREE.Vector3(pr.from[0], 0, pr.from[1]), new THREE.Vector3(pr.to[0], 0, pr.to[1])), width: pr.width, height: pr.height, stairs: pr.stairs, seaSide: 1 })
const mb = worldBox(prom.structure)
ok(mb.max.y < PROM_H + 0.15 && Math.abs(prom.layout.height - PROM_H) < 1e-6, 'example: promenade deck level matches the terrace')
ok(pb.max.z <= pr.from[1] - pr.width / 2 + 0.6, `example: pavilion front (${pb.max.z.toFixed(1)}) behind the promenade's land edge (${(pr.from[1] - pr.width / 2).toFixed(1)})`)
ok(!mb.intersectsBox(tb) && !mb.intersectsBox(fb), `example: tower and flags clear of the promenade and stairs (promenade max z ${mb.max.z.toFixed(1)})`)
ok(mb.max.z <= ex.sand.from + pr.width / 2 + prom.layout.run + 0.5, 'example: stairs land on the sand strip')
const sx = pr.stairs.map((f) => pr.from[0] + (pr.to[0] - pr.from[0]) * f)
ok(sx.every((x) => Math.abs(x) < Math.max(...fx) + 30), `example: stairs at x ${sx.map((x) => x.toFixed(0)).join(', ')} reach the patrolled area`)

console.log(fail ? `\n${fail} check(s) failed` : '\nall checks passed')
process.exit(fail ? 1 : 0)
