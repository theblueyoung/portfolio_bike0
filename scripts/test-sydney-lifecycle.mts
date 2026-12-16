// Node regression test for the standalone Sydney kits (PM-1216-1225):
//  1 repeated create → dispose cycles free every geometry / material / texture the kit can reach or owns
//  2 THREE.LOD levels carry hysteresis (no flicker when the camera hovers at a switch distance)
//  3 LOD seams: the far level keeps the near level's silhouette (bbox) and mean albedo (no shape / brightness pop)
// Run: npx tsx scripts/test-sydney-lifecycle.mts
import * as THREE from 'three'
import { createPavilion } from '../src/scene/sydney/pavilion.ts'
import { createLifesaving } from '../src/scene/sydney/lifesaving.ts'
import { createStreet } from '../src/scene/sydney/street.ts'
import { createHouses } from '../src/scene/sydney/houses.build.ts'
import { createPromenade } from '../src/scene/sydney/promenade.build.ts'
import { createVegetation, nearGeometry, farGeometry, SPECIES } from '../src/scene/sydney/vegetation.build.ts'
import { LOD_HYSTERESIS } from '../src/scene/sydney/release.ts'
import { streetExample } from '../src/scene/sydney/streetExample.config.ts'
import { BEACH_EXAMPLE } from '../src/scene/sydney/beachExample.config.ts'

let fail = 0
const ok = (c: boolean, m: string) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${m}`); if (!c) fail++ }
const ex = streetExample()
type Kit = { object: THREE.Object3D; dispose: () => unknown; mats?: Record<string, unknown> }
const KITS: [string, () => Kit][] = [
  ['pavilion', () => createPavilion({ length: 60, depth: 14 })],
  ['lifesaving', () => createLifesaving(BEACH_EXAMPLE.lifesaving)],
  ['street', () => createStreet(ex.street)],
  ['houses', () => createHouses({ lots: ex.lots })],
  ['promenade', () => createPromenade({ curve: new THREE.LineCurve3(new THREE.Vector3(-75, 0, 13), new THREE.Vector3(75, 0, 13)), stairs: [0.3, 0.7] })],
  ['vegetation', () => createVegetation({ plants: ex.plants })],
]

// ---------- 1 lifecycle ----------
for (const [name, make] of KITS) {
  let leaked = 0, owned = 0, reached = 0
  for (let cycle = 0; cycle < 6; cycle++) {
    const k = make()
    const res = new Set<{ addEventListener: THREE.EventDispatcher['addEventListener'] }>()
    k.object.traverse((o) => {
      const m = o as THREE.Mesh
      if (!m.isMesh) return
      res.add(m.geometry)
      for (const mt of Array.isArray(m.material) ? m.material : [m.material]) { res.add(mt); for (const v of Object.values(mt)) if ((v as THREE.Texture)?.isTexture) res.add(v as THREE.Texture) }
    })
    reached = res.size
    for (const v of Object.values(k.mats ?? {})) if ((v as THREE.Material)?.isMaterial) { res.add(v as THREE.Material); owned++ }
    const done = new Set<unknown>()
    for (const r of res) r.addEventListener('dispose' as never, (() => done.add(r)) as never)
    k.dispose(); k.dispose() // second call must be harmless
    leaked += res.size - done.size
  }
  ok(leaked === 0, `${name}: 6 create/dispose cycles free every reachable resource (${reached} per build${owned ? `, ${owned / 6} owned materials` : ''}; ${leaked} left)`)
}

// ---------- 2 LOD hysteresis ----------
const cam = new THREE.PerspectiveCamera()
const at = (lod: THREE.LOD, d: number) => { const p = new THREE.Vector3(); lod.getWorldPosition(p); cam.position.set(p.x + d, p.y, p.z); cam.updateMatrixWorld(); lod.update(cam); return lod.getCurrentLevel() }
for (const [name, make] of KITS) {
  const k = make(); k.object.updateMatrixWorld(true)
  const lods: THREE.LOD[] = []; k.object.traverse((o) => { if ((o as THREE.LOD).isLOD) lods.push(o as THREE.LOD) })
  for (const lod of lods) {
    const D = lod.levels[1].distance
    at(lod, 1); const out = at(lod, D + 0.5), hover = at(lod, D - 0.5), back = at(lod, D * (1 - LOD_HYSTERESIS) - 0.5)
    ok(out === 1 && hover === 1 && back === 0, `${name}/${lod.name}: switches out at ${D.toFixed(0)} m, holds within the ${(LOD_HYSTERESIS * 100).toFixed(0)} % band, back in at ${(D * (1 - LOD_HYSTERESIS)).toFixed(0)} m`)
  }
  k.dispose()
}

// ---------- 3 seams: silhouette + mean albedo, near vs far ----------
// area-weighted albedo of everything under `o` (vertex colour × material colour); hidden internal faces count too,
// so the comparison is relative (near vs far of the same kit), not absolute.
function albedo(o: THREE.Object3D) {
  const sum = new THREE.Color(0, 0, 0); let area = 0
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), col = new THREE.Color()
  o.updateMatrixWorld(true)
  o.traverse((x) => {
    const m = x as THREE.Mesh; if (!m.isMesh || !x.visible) return
    const g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry, p = g.attributes.position, vc = g.attributes.color
    const mat = (Array.isArray(m.material) ? m.material[0] : m.material) as THREE.MeshStandardMaterial
    const n = (m as THREE.InstancedMesh).isInstancedMesh ? (m as THREE.InstancedMesh).count : 1
    for (let i = 0; i < p.count; i += 3) {
      a.fromBufferAttribute(p, i); b.fromBufferAttribute(p, i + 1); c.fromBufferAttribute(p, i + 2)
      const ar = b.clone().sub(a).cross(c.clone().sub(a)).length() / 2 * n
      col.copy(mat.color ?? new THREE.Color(1, 1, 1)); if (vc && mat.vertexColors) col.multiply(new THREE.Color(vc.getX(i), vc.getY(i), vc.getZ(i)))
      sum.r += col.r * ar; sum.g += col.g * ar; sum.b += col.b * ar; area += ar
    }
  })
  return sum.multiplyScalar(1 / Math.max(area, 1e-9))
}
const luma = (c: THREE.Color) => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b
function seam(name: string, near: THREE.Object3D, far: THREE.Object3D, tolSize = 0.15, tolLuma = 0.15) {
  const bn = new THREE.Box3().setFromObject(near), bf = new THREE.Box3().setFromObject(far)
  const sn = bn.getSize(new THREE.Vector3()), sf = bf.getSize(new THREE.Vector3())
  const dSize = Math.max(Math.abs(sf.x - sn.x) / sn.x, Math.abs(sf.y - sn.y) / sn.y, Math.abs(sf.z - sn.z) / Math.max(sn.z, 1e-3))
  const ln = luma(albedo(near)), lf = luma(albedo(far)), dL = (lf - ln) / ln
  ok(dSize <= tolSize && Math.abs(dL) <= tolLuma, `${name}: far keeps the silhouette (Δsize ${(dSize * 100).toFixed(0)} %) and mean albedo (Δ ${(dL * 100).toFixed(0)} %: ${ln.toFixed(3)} → ${lf.toFixed(3)})`)
}
{
  const k = createPavilion({ length: 60, depth: 14 }); seam('pavilion', k.lod.levels[0].object, k.lod.levels[1].object); k.dispose()
  const l = createLifesaving(BEACH_EXAMPLE.lifesaving)
  // tower: the hollow near cabin counts both faces of every white wall, so the area metric over-weights white;
  // the rendered check (SwiftShader, same camera, both levels) measured +4 % luma at the switch → wider tolerance here
  seam('tower', l.towerLod!.levels[0].object, l.towerLod!.levels[1].object, 0.15, 0.2)
  seam('flag cloth', l.flagLod.levels[0].object, l.flagLod.levels[1].object, 0.15, 0.05); l.dispose()
  const h = createHouses({ lots: ex.lots }); seam('houses', h.high, h.low); h.dispose()
  for (const s of SPECIES) seam(`veg ${s}`, new THREE.Mesh(nearGeometry(s), new THREE.MeshStandardMaterial({ vertexColors: true })), new THREE.Mesh(farGeometry(s), new THREE.MeshStandardMaterial({ vertexColors: true })), 0.3)
}

console.log(fail ? `\n${fail} check(s) failed` : '\nall checks passed')
process.exit(fail ? 1 : 0)
