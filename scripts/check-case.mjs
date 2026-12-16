#!/usr/bin/env node
// PM-WARM-R: file-name case problems that only show up on case-insensitive file systems (macOS / Windows) or only on
// case-sensitive ones (Linux / CI). Reads the tracked files (git ls-files) and the relative imports in src/ + scripts/.
// 1. two tracked paths equal ignoring case (can't both exist on macOS / Windows)
// 2. two modules in one folder whose names differ only in case and extension (prewarm.ts + Prewarm.tsx): TypeScript
//    sees './prewarm' and './Prewarm' as the same file there → TS1261 / TS1192
// 3. a relative import whose case doesn't match the file on disk: works on macOS / Windows, breaks the Linux build
// Run: node scripts/check-case.mjs   (exit 1 on any finding)
import { execSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { dirname, join, posix } from 'node:path'

const files = execSync('git ls-files -z', { encoding: 'utf8' }).split('\0').filter(Boolean)
const problems = []

// 1. exact path collisions
const byLower = new Map()
for (const f of files) { const k = f.toLowerCase(); if (!byLower.has(k)) byLower.set(k, []); byLower.get(k).push(f) }
for (const v of byLower.values()) if (v.length > 1) problems.push(`paths equal ignoring case: ${v.join('  ')}`)

// also folder names: src/Scene/x.ts vs src/scene/y.ts
const dirs = new Map()
for (const f of files) { const parts = f.split('/'); for (let i = 1; i < parts.length; i++) { const d = parts.slice(0, i).join('/'); const k = d.toLowerCase(); if (!dirs.has(k)) dirs.set(k, new Set()); dirs.get(k).add(d) } }
for (const v of dirs.values()) if (v.size > 1) problems.push(`folders equal ignoring case: ${[...v].join('  ')}`)

// 2. module names (extension dropped) equal ignoring case within one folder
const MOD = /\.(d\.ts|ts|tsx|mts|cts|js|jsx|mjs|cjs)$/
const mods = new Map()
for (const f of files) {
  if (!MOD.test(f)) continue
  const k = f.replace(MOD, '').toLowerCase()
  if (!mods.has(k)) mods.set(k, []); mods.get(k).push(f)
}
for (const v of mods.values()) {
  if (v.length < 2) continue
  const stems = new Set(v.map((f) => f.replace(MOD, '')))
  if (stems.size > 1) problems.push(`modules differ only in case (TS1261 on macOS / Windows): ${v.join('  ')}`)
}

// 3. relative imports must match the on-disk case exactly
const tracked = new Set(files)
const EXT = ['', '.ts', '.tsx', '.mts', '.js', '.jsx', '.mjs', '.cjs', '.json', '/index.ts', '/index.tsx', '/index.js']
const IMPORT = /(?:import|export)\s[^'"]*?from\s*['"](\.{1,2}\/[^'"]+)['"]|import\(\s*['"](\.{1,2}\/[^'"]+)['"]\s*\)|^\s*import\s+['"](\.{1,2}\/[^'"]+)['"]/gm
for (const f of files) {
  if (!/^(src|scripts)\//.test(f) || !/\.(ts|tsx|mts|js|jsx|mjs)$/.test(f)) continue
  const text = readFileSync(f, 'utf8')
  for (const m of text.matchAll(IMPORT)) {
    const spec = m[1] || m[2] || m[3]
    const base = posix.normalize(join(dirname(f), spec).split('\\').join('/'))
    const exact = EXT.map((e) => base + e).find((p) => tracked.has(p))
    if (exact) continue
    const loose = EXT.map((e) => (base + e).toLowerCase()).find((p) => byLower.has(p))
    if (loose) problems.push(`${f}: import '${spec}' only matches ${byLower.get(loose)[0]} ignoring case (breaks on Linux)`)
  }
}

if (problems.length) { for (const p of problems) console.log('FAIL  ' + p); console.log(`\n${problems.length} case problem(s)`); process.exit(1) }
console.log(`PASS  ${files.length} tracked files: no case collisions, no module-name clashes, imports match on-disk case`)
