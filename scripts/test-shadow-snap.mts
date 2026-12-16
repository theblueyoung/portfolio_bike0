// Node test: texel-snapped shadow centre stays on the light-space texel grid while the bike moves, and never
// drifts more than half a texel from the true position (so the frustum still covers the bike).
// Run: npx tsx scripts/test-shadow-snap.mts
import * as THREE from 'three'
import { snapShadowCentre } from '../src/scene/shadowSnap.ts'

let fail = 0
const ok = (c: boolean, m: string) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${m}`); if (!c) fail++ }
const dir = new THREE.Vector3(-0.52, 0.34, -0.78).normalize(), texel = 100 / 1024
const r = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), dir).normalize(), u = new THREE.Vector3().crossVectors(dir, r)
let offGrid = 0, maxDrift = 0
const prev = new THREE.Vector3(); let jumps = 0
for (let i = 0; i < 2000; i++) {
  const p = new THREE.Vector3(Math.sin(i * 0.003) * 30, 0.4, -i * 0.137)
  const c = snapShadowCentre(p, dir, texel)
  for (const ax of [r, u]) { const k = c.dot(ax) / texel; if (Math.abs(k - Math.round(k)) > 1e-6) offGrid++ }
  const d = c.clone().sub(p); maxDrift = Math.max(maxDrift, Math.abs(d.dot(r)), Math.abs(d.dot(u)))
  if (i && Math.abs(c.dot(dir) - p.dot(dir)) > 1e-9) jumps++
  prev.copy(c)
}
ok(offGrid === 0, 'snapped centre always on the light-space texel grid (no sub-texel motion → no shimmer)')
ok(maxDrift <= texel / 2 + 1e-9, `drift from the bike ≤ half a texel (${(maxDrift * 100).toFixed(2)} cm, texel ${(texel * 100).toFixed(1)} cm)`)
ok(jumps === 0, 'depth along the light direction is not quantised (no near/far plane jumps)')
console.log(fail ? `\n${fail} check(s) failed` : '\nall checks passed')
process.exit(fail ? 1 : 0)
