// Verifies deployable GLBs in public/models: LFS-pointer leak, GLB header, size and triangle budgets.
// Usage: npm run check:models   (also runs before `npm run build`). Exit 1 on failure.
import fs from 'node:fs'
import path from 'node:path'

const DIR = 'public/models'
const MB = 1024 * 1024
// [filename pattern, max bytes, max triangles]
const BUDGET = [
  [/^(character|rider)/i, 1.5 * MB, 10000],
  [/^bike/i, 0.5 * MB, 5000],
  [/^landmark_/i, 3 * MB, 20000],
  [/^ch\d\d_/i, 3 * MB, Infinity],
  [/.*/, 3 * MB, Infinity],
]
const TOTAL_MAX = 25 * MB
let fail = false, total = 0
const files = fs.existsSync(DIR) ? fs.readdirSync(DIR).filter((f) => f.endsWith('.glb') && !f.startsWith('_tmp')) : []
for (const f of files) {
  const p = path.join(DIR, f), buf = fs.readFileSync(p)
  total += buf.length
  const [, maxB, maxT] = BUDGET.find(([re]) => re.test(f))
  const problems = []
  if (buf.length < 400 && buf.toString('utf8', 0, 40).startsWith('version https://git-lfs')) problems.push('LFS pointer, not the real file (public/models must not be LFS)')
  else if (buf.toString('ascii', 0, 4) !== 'glTF') problems.push('not a GLB (bad magic)')
  else {
    const jl = buf.readUInt32LE(12), json = JSON.parse(buf.toString('utf8', 20, 20 + jl))
    let tris = 0
    for (const m of json.meshes ?? []) for (const pr of m.primitives) if (pr.mode === undefined || pr.mode === 4) tris += (pr.indices !== undefined ? json.accessors[pr.indices].count : json.accessors[pr.attributes.POSITION].count) / 3
    if (tris > maxT) problems.push(`triangles ${tris} > ${maxT}`)
    console.log(`${f}: ${(buf.length / 1024).toFixed(0)} KB, ${tris} tris, ${(json.animations ?? []).map((a) => a.name).join(',') || 'no clips'}`)
  }
  if (buf.length > maxB) problems.push(`size ${(buf.length / MB).toFixed(2)} MB > ${(maxB / MB).toFixed(1)} MB`)
  if (problems.length) { fail = true; console.error(`FAIL ${f}: ${problems.join('; ')}`) }
}
if (total > TOTAL_MAX) { fail = true; console.error(`FAIL total ${(total / MB).toFixed(1)} MB > 25 MB`) }
console.log(files.length ? `models checked: ${files.length} file(s), ${(total / MB).toFixed(2)} MB total` : 'no deployable GLBs in public/models (placeholders in use)')
process.exit(fail ? 1 : 0)
