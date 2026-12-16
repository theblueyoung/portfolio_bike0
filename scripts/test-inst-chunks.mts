// Node test for Inst spatial chunking: every instance lands in exactly one cell, cells are compact (so each
// InstancedMesh gets tight bounds and can be culled), and order inside a cell is stable.
// Run: npx tsx scripts/test-inst-chunks.mts
import * as THREE from 'three'
import { cells, xf, type InstItem } from '../src/scene/Inst.tsx'

let fail = 0
const ok = (c: boolean, m: string) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${m}`); if (!c) fail++ }
const white = new THREE.Color('#ffffff')
// a 3 km route-like strip of 1200 instances
const list: InstItem[] = Array.from({ length: 1200 }, (_, i) => ({ m: xf(Math.sin(i * 0.01) * 40 + (i % 2 ? 9 : -9), 0, -i * 2.5), c: white }))
const size = 240, parts = cells(list, size)
const all = parts.flat()
ok(all.length === list.length && new Set(all).size === list.length, `every instance in exactly one cell (${list.length} in ${parts.length} cells)`)
let worst = 0
for (const p of parts) {
  const xs = p.map((it) => it.m.elements[12]), zs = p.map((it) => it.m.elements[14])
  worst = Math.max(worst, Math.max(...xs) - Math.min(...xs), Math.max(...zs) - Math.min(...zs))
}
ok(worst < size, `cells are compact (largest extent ${worst.toFixed(0)} m < ${size} m)`)
ok(parts.every((p) => p.every((it, i) => i === 0 || list.indexOf(it) > list.indexOf(p[i - 1]))), 'instance order preserved inside each cell')
ok(cells([], size).length === 0, 'empty list → no cells')
console.log(fail ? `\n${fail} check(s) failed` : '\nall checks passed')
process.exit(fail ? 1 : 0)
