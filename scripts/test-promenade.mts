// Node test: beach promenade (structure, railing, stairs, LOD). Run: npx tsx scripts/test-promenade.mts
import * as THREE from 'three'
import { buildPromenade, PROMENADE_BUDGET, STEP, RAIL } from '../src/scene/sydney/promenade.build.ts'

let fail = 0
const ok = (c: boolean, m: string) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${m}`); if (!c) fail++ }
const stats = (o: THREE.Object3D) => { let dc = 0, tr = 0; o.traverse((x) => { const m = x as THREE.Mesh; if (!m.isMesh) return; dc++; const g = m.geometry; tr += ((g.index ? g.index.count : g.attributes.position.count) / 3) * ((x as THREE.InstancedMesh).isInstancedMesh ? (x as THREE.InstancedMesh).count : 1) }); return { dc, tr } }
const P = new THREE.Vector3(), Q = new THREE.Quaternion(), S = new THREE.Vector3()

const curved = new THREE.CatmullRomCurve3([new THREE.Vector3(-70, 0, 0), new THREE.Vector3(0, 0, 12), new THREE.Vector3(70, 0, 0)])
for (const [tag, o] of [['straight default', {}], ['curved, sea left, 3 stairs', { curve: curved, seaSide: -1 as const, stairs: [0.2, 0.5, 0.8], height: 2.2 }]] as const) {
  const k = buildPromenade(o)
  const L = k.layout
  const s1 = stats(k.structure), s2 = stats(k.rail)
  ok(s1.dc <= PROMENADE_BUDGET.structure.drawCalls && s1.tr <= PROMENADE_BUDGET.structure.triangles, `${tag}: structure ${s1.dc} dc / ${s1.tr} tris`)
  ok(s2.dc <= PROMENADE_BUDGET.railing.drawCalls, `${tag}: railing ${s2.dc} dc / ${s2.tr} tris`)

  const pos = k.structure.geometry.attributes.position.array as Float32Array
  const nrm = k.structure.geometry.attributes.normal.array as Float32Array
  let finite = true, minY = 1e9, maxY = -1e9, deckDown = 0
  for (let i = 0; i < pos.length; i += 3) { if (!Number.isFinite(pos[i] + pos[i + 1] + pos[i + 2])) finite = false; minY = Math.min(minY, pos[i + 1]); maxY = Math.max(maxY, pos[i + 1]) }
  // deck triangles at height H must face up
  for (let i = 0; i < pos.length; i += 9) if (Math.abs(pos[i + 1] - L.height) < 1e-4 && Math.abs(pos[i + 4] - L.height) < 1e-4 && Math.abs(pos[i + 7] - L.height) < 1e-4 && nrm[i + 1] < 0.9) deckDown++
  ok(finite, `${tag}: structure vertices finite`)
  ok(Math.abs(minY) < 1e-3, `${tag}: sits on the sand (min y ${minY.toFixed(3)})`)
  ok(maxY <= L.height + 0.11, `${tag}: nothing above the coping (max y ${maxY.toFixed(2)})`)
  ok(deckDown === 0, `${tag}: deck faces up (${deckDown} downward deck faces)`)

  // stairs: comfortable geometry and reaching the sand
  ok(L.rise <= 0.18 && L.rise >= 0.12, `${tag}: step rise ${L.rise.toFixed(3)} m within 0.12–0.18`)
  ok(STEP.tread >= 0.28, `${tag}: tread ${STEP.tread} m ≥ 0.28`)
  ok(Math.abs(L.nSteps * L.rise - L.height) < 1e-6, `${tag}: ${L.nSteps} steps cover the full ${L.height} m drop`)
  ok(L.stairs.length === (o as { stairs?: number[] }).stairs?.length || L.stairs.length === 2, `${tag}: ${L.stairs.length} flights placed`)

  // railing: posts at deck level with the right height, none in a stair opening, openings framed
  const posts: THREE.Vector3[] = []
  for (let i = 0; i < k.rail.count; i++) { const m = new THREE.Matrix4(); k.rail.getMatrixAt(i, m); m.decompose(P, Q, S); if (Math.abs(S.y - RAIL.height) < 1e-6 && Math.abs(S.x - RAIL.post) < 1e-6) posts.push(P.clone()) }
  ok(posts.length > 10, `${tag}: ${posts.length} railing posts`)
  ok(posts.every((p) => Math.abs(p.y - (L.height + RAIL.height / 2)) < 1e-3), `${tag}: posts stand on the deck, rail top at ${(L.height + RAIL.height).toFixed(2)} m`)
  const sample = (s: number) => L.curve.getPointAt(THREE.MathUtils.clamp(s / L.length, 0, 1))
  // stronger check: no post closer than sw/2 (along the edge) to a stair centre measured on the edge line
  let blocked = 0
  for (const c of L.stairs) {
    const u = THREE.MathUtils.clamp(c / L.length, 0, 1), t = L.curve.getTangentAt(u).setY(0).normalize(), q = L.curve.getPointAt(u)
    const out = new THREE.Vector3(-t.z, 0, t.x).multiplyScalar(L.sea)
    const edge = q.clone().addScaledVector(out, L.width / 2 - 0.15)
    for (const p of posts) { const d = new THREE.Vector3(p.x - edge.x, 0, p.z - edge.z); if (Math.abs(d.dot(t)) < L.sw / 2 - 0.05 && Math.abs(d.dot(out)) < 0.3) blocked++ }
  }
  ok(blocked === 0, `${tag}: stair openings free of railing posts`)
  // all railing posts on the sea edge (not on the land side)
  const seaSideOk = posts.every((p) => {
    let best = 0, bd = 1e9
    for (let i = 0; i <= 400; i++) { const q = L.curve.getPointAt(i / 400); const d = Math.hypot(q.x - p.x, q.z - p.z); if (d < bd) { bd = d; best = i / 400 } }
    const q = L.curve.getPointAt(best), t = L.curve.getTangentAt(best).setY(0).normalize(), out = new THREE.Vector3(-t.z, 0, t.x).multiplyScalar(L.sea)
    return new THREE.Vector3(p.x - q.x, 0, p.z - q.z).dot(out) > L.width / 2 - 0.5 || p.y < L.height // stair newels are below deck level or beyond
  })
  ok(seaSideOk, `${tag}: railing runs along the sea edge`)

  // LOD: railing hidden far away
  const cam = new THREE.PerspectiveCamera(50, 1, 0.1, 3000)
  k.group.updateMatrixWorld(true)
  cam.position.set(0, 3, 30); cam.updateMatrixWorld(); k.railLod.update(cam)
  ok(k.rail.visible, `${tag}: railing visible near`)
  cam.position.set(0, 3, 600); cam.updateMatrixWorld(); k.railLod.update(cam)
  ok(!k.rail.visible, `${tag}: railing culled far (LOD)`)
}
console.log(fail ? `\n${fail} check(s) failed` : '\nall checks passed')
process.exit(fail ? 1 : 0)
