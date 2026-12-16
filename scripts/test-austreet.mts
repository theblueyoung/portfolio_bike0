// Node test for the standalone Australian street kit (markings + lights).
// Run: npx tsx scripts/test-austreet.mts
import * as THREE from 'three'
import { buildStreet, groupStats, STREET_BUDGET, DASH, MARK_Y, LIGHT, disposeStreet } from '../src/scene/sydney/street.ts'

let fail = 0
const ok = (c: boolean, m: string) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${m}`); if (!c) fail++ }

const curved = new THREE.CatmullRomCurve3([new THREE.Vector3(0, 0, 0), new THREE.Vector3(20, 0, -120), new THREE.Vector3(-10, 0, -260), new THREE.Vector3(30, 0, -400)])
const cases: [string, Parameters<typeof buildStreet>[0]][] = [
  ['default straight', {}],
  ['curved 2 crossings', { curve: curved, crossings: [0.3, 0.75] }],
  ['1 lane, no bike', { lanesPerDirection: 1, bikeLane: false, lightSpacing: 25 }],
]
const P = new THREE.Vector3(), Q = new THREE.Quaternion(), S = new THREE.Vector3()
for (const [tag, o] of cases) {
  const k = buildStreet(o)
  const L = k.layout
  const ms = groupStats(k.markings), ls = groupStats(k.lights)
  ok(ms.drawCalls <= STREET_BUDGET.markings.drawCalls, `${tag}: markings draw calls ${ms.drawCalls} ≤ ${STREET_BUDGET.markings.drawCalls} (${ms.triangles} tris)`)
  ok(ls.drawCalls <= STREET_BUDGET.lights.drawCalls, `${tag}: lights draw calls ${ls.drawCalls} ≤ ${STREET_BUDGET.lights.drawCalls} (${ls.triangles} tris)`)

  // all marking geometry lies flat at road level and within the kerbs
  const centre: THREE.Vector3[] = []; for (let i = 0; i <= 2000; i++) centre.push(L.curve.getPointAt(i / 2000))
  const lateral = (x: number, z: number) => { let d = 1e9; for (const c of centre) d = Math.min(d, Math.hypot(c.x - x, c.z - z)); return d }
  const pos = k.data.markings.lines.attributes.position.array as Float32Array
  let maxY = 0, maxLat = 0, finite = true
  for (let i = 0; i < pos.length; i += 3) { if (!Number.isFinite(pos[i] + pos[i + 1] + pos[i + 2])) finite = false; maxY = Math.max(maxY, Math.abs(pos[i + 1] - MARK_Y)); if (i % 30 === 0) maxLat = Math.max(maxLat, lateral(pos[i], pos[i + 2])) }
  ok(finite, `${tag}: marking vertices finite`)
  const nrm = k.data.markings.lines.attributes.normal.array as Float32Array
  let down = 0; for (let i = 1; i < nrm.length; i += 3) if (nrm[i] < 0.99) down++
  ok(down === 0, `${tag}: all marking faces point up (+Y) so back-face culling keeps them (${down} bad normals)`)
  ok(maxY < 0.01, `${tag}: markings flat at road level (Δy ${maxY.toFixed(4)})`)
  ok(maxLat <= L.half + 0.05, `${tag}: markings within kerbs (max ${maxLat.toFixed(2)} ≤ ${L.half.toFixed(2)})`)

  // dash pattern: 3 m line, 9 m gap
  const dashes = k.data.markings.quads.filter((m) => { m.decompose(P, Q, S); return Math.abs(S.y - DASH.line) < 1e-6 && Math.abs(S.x - 0.1) < 1e-6 })
  ok(L.lanes < 2 ? dashes.length === 0 : dashes.length > 0, `${tag}: lane dashes ${dashes.length} (lanes/dir ${L.lanes})`)

  // lights: off the carriageway, spacing per side, poles upright on the ground
  const poles = k.data.lights.poles.map((m) => { m.decompose(P, Q, S); return P.clone() })
  const onRoad = poles.filter((p) => lateral(p.x, p.z) < L.half + 0.3).length
  ok(poles.length > 0 && onRoad === 0, `${tag}: ${poles.length} lights, none on the carriageway (min offset ${Math.min(...poles.map((p) => lateral(p.x, p.z))).toFixed(2)} m)`)
  ok(poles.every((p) => Math.abs(p.y) < 1e-6), `${tag}: poles on the ground`)
  // arm points over the road: fixture head x-offset in world lands closer to the centre line than the pole
  const head = new THREE.Vector3(LIGHT.arm + 0.3, LIGHT.height, 0)
  const towardRoad = k.data.lights.poles.every((m, i) => lateral(head.clone().applyMatrix4(m).x, head.clone().applyMatrix4(m).z) < lateral(poles[i].x, poles[i].z) - 1.2)
  ok(towardRoad, `${tag}: every luminaire overhangs the road`)
  let minGap = 1e9
  for (let i = 0; i < poles.length; i++) for (let j = i + 1; j < poles.length; j++) minGap = Math.min(minGap, poles[i].distanceTo(poles[j]))
  ok(minGap > 8, `${tag}: min distance between any two poles ${minGap.toFixed(1)} m (> 8)`)
  disposeStreet(k.group)
}
console.log(fail ? `\n${fail} check(s) failed` : '\nall checks passed')
process.exit(fail ? 1 : 0)
