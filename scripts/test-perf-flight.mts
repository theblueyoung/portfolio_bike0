/**
 * PM-PERF-M: per-draw cost of the Seoul → Sydney flight window.
 *
 * Works against any build/server (PORT=5187 for the MacBook dev server; needs ?debug hooks __gl/__scene/__cam/__journey/__tAtZ).
 * 1. Survey: every renderBufferDirect call of one frame (main + shadow pass), triangles × instances, grouped by owner
 *    (the scene's top-level child + its name path) → top owners by triangles and draw calls.
 * 2. Cost: render time measured WITHOUT vsync rounding — the frame's gl.render is followed by a 1-pixel readPixels, which
 *    waits for the GPU, so the wall time is the real CPU + GPU cost of that frame (16.7 → 33 ms quantisation disappears).
 *    Each top owner is hidden / shown alternately (ABAB…, several rounds) at a fixed camera; Δ = median(shown) − median(hidden).
 * 3. Stats at the flight positions: rAF frame time median / p95 / frames > 50 ms, synced render median / p95.
 *    A/B: A_PORT=xxxx B_PORT=yyyy runs the same stats on two servers (e.g. old dist vs new dist) under the same conditions.
 *
 * Gate (this tree): flight frames stay within TRI_BUDGET triangles (default 120k; this tree ~94k — the MacBook's 2.57M comes from content not in this tree).
 *   npx tsx scripts/test-perf-flight.mts            (A_PORT/B_PORT for an A/B)
 */
import { ok, done, withBrowser, BASE } from './a11y-harness.mts'

const QS = [0.2, 0.5, 0.8] // positions inside the flight window (sydP)
const TRI_BUDGET = Number(process.env.TRI_BUDGET || 120000)

// ---------- in-page helpers (strings: tsx would inject __name helpers into functions)
const GOTO = (q: number) => `(() => { const t0 = window.__tAtZ(-1205), t1 = window.__tAtZ(-1345); const j = window.__journey; j.target = t0 + (t1 - t0) * ${q}; j.fast = true })()`
const INSTALL = `(() => {
  if (window.__perf) return
  const gl = window.__gl, ctx = gl.getContext(), px = new Uint8Array(4)
  const P = window.__perf = { sync: [], rec: null, hide: null }
  const r0 = gl.render.bind(gl)
  gl.render = (s, c) => {
    if (P.hide) for (const o of P.hide) o.visible = false
    const t = performance.now()
    r0(s, c)
    ctx.readPixels(0, 0, 1, 1, ctx.RGBA, ctx.UNSIGNED_BYTE, px)
    P.sync.push(performance.now() - t)
    if (P.hide) for (const o of P.hide) o.visible = true
  }
  const d0 = gl.renderBufferDirect.bind(gl)
  gl.renderBufferDirect = (cam, sc, geo, mat, obj, grp) => {
    if (P.rec) {
      const n = geo.index ? geo.index.count : geo.attributes.position ? geo.attributes.position.count : 0
      const inst = obj.isInstancedMesh ? obj.count : (geo.instanceCount !== undefined && geo.instanceCount !== Infinity ? geo.instanceCount : 1)
      let top = obj; const path = []
      while (top.parent && top.parent.type !== 'Scene') { path.push(top.name || top.type); top = top.parent }
      path.push(top.name || top.type)
      const w = new window.__cam.position.constructor(); obj.getWorldPosition(w)
      P.rec.push({ sky: obj.material === mat && mat.isShaderMaterial && mat.side === 1 && obj.geometry.type === 'SphereGeometry', transparent: mat.transparent, shadow: gl.getRenderTarget() !== null, tris: Math.round(n / (obj.isPoints ? 1 : obj.isLine ? 2 : 3)) * inst, top: top.uuid,
        owner: path.reverse().slice(0, 3).join('/') + ' · ' + mat.type + (top === obj ? ' [' + geo.type.replace('Geometry', '') + ' ' + n + 'v' + (obj.isInstancedMesh ? ' ×' + obj.count : '') + (mat.side === 1 ? ' back' : mat.side === 2 ? ' double' : '') + ']' : ''), dist: Math.round(w.distanceTo(window.__cam.position)) })
    }
    return d0(cam, sc, geo, mat, obj, grp)
  }
})()`
const SURVEY = `new Promise((res) => { const P = window.__perf; requestAnimationFrame(() => { P.rec = []; requestAnimationFrame(() => { const rows = P.rec; P.rec = null; res(rows) }) }) })`
const SAMPLE = (n: number) => `new Promise((res) => { const P = window.__perf; const s0 = P.sync.length, dts = []; let last = performance.now(), k = 0
  const tick = (now) => { dts.push(now - last); last = now; if (++k < ${n}) requestAnimationFrame(tick); else res({ sync: P.sync.slice(s0), dt: dts.slice(1) }) }
  requestAnimationFrame(tick) })`
const HIDE = (uuids: string[] | null) => `(() => { const P = window.__perf; ${uuids ? `const ids = new Set(${JSON.stringify(uuids)}); P.hide = []; window.__scene.traverse((o) => { if (ids.has(o.uuid)) P.hide.push(o) })` : 'P.hide = null'} })()`

const med = (a: number[]) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : 0 }
const p95 = (a: number[]) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.min(s.length - 1, Math.floor(s.length * 0.95))] : 0 }
type Row = { sky: boolean; transparent: boolean; shadow: boolean; tris: number; top: string; owner: string; dist: number }

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function open(browser: any, base: string) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } })
  await page.goto(base + '?debug')
  await page.waitForFunction('!!window.__gl && !!window.__tAtZ && !document.querySelector(".loading")', null, { timeout: 120000 })
  await page.waitForTimeout(1000)
  await page.evaluate(INSTALL)
  return page
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function at(page: any, q: number) {
  await page.evaluate(GOTO(q))
  await page.waitForFunction('!window.__journey.fast', null, { timeout: 120000, polling: 200 })
  await page.waitForTimeout(800)
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function stats(page: any, frames = 40) {
  const sync: number[] = [], dt: number[] = []
  for (const q of QS) { await at(page, q); const s = await page.evaluate(SAMPLE(frames)); sync.push(...s.sync); dt.push(...s.dt) }
  return { frameMed: med(dt), frameP95: p95(dt), over50: dt.filter((v) => v > 50).length, n: dt.length, syncMed: med(sync), syncP95: p95(sync) }
}
const fmt = (s: Awaited<ReturnType<typeof stats>>) =>
  `frame median ${s.frameMed.toFixed(1)} ms, p95 ${s.frameP95.toFixed(1)} ms, >50 ms ${s.over50}/${s.n} · synced render median ${s.syncMed.toFixed(1)} ms, p95 ${s.syncP95.toFixed(1)} ms`

const A = process.env.A_PORT, B = process.env.B_PORT
await withBrowser(async (browser) => {
  if (A && B) { // ---------- A/B only
    const res: string[] = []
    for (let round = 0; round < 2; round++) for (const [name, port] of [['A', A], ['B', B]] as const) {
      const page = await open(browser, `http://localhost:${port}/`)
      res.push(`${name} (:${port}) round ${round + 1}: ${fmt(await stats(page))}`)
      await page.close()
    }
    res.forEach((r) => console.log(r))
    return
  }

  const page = await open(browser, BASE)
  // ---------- 1. survey
  const owners = new Map<string, { owner: string; top: string; tris: number; draws: number; shadowTris: number; dist: number }>()
  let total = 0, calls = 0, far = 0, skyLast = true
  for (const q of QS) {
    await at(page, q)
    const rows: Row[] = await page.evaluate(SURVEY)
    far = await page.evaluate('window.__cam.far')
    const tris = rows.reduce((s, r) => s + r.tris, 0)
    total = Math.max(total, tris); calls = Math.max(calls, rows.length)
    const main = rows.filter((r) => !r.shadow), si = main.findIndex((r) => r.sky)
    if (si < 0 || main.slice(si + 1).some((r) => !r.transparent)) skyLast = false
    console.log(`p=${q}: ${rows.length} draws (${rows.filter((r) => r.shadow).length} shadow), ${tris} triangles (${rows.filter((r) => r.shadow).reduce((s, r) => s + r.tris, 0)} in the shadow pass), camera.far ${far}`)
    for (const r of rows) {
      const k = r.top + ' ' + r.owner
      const o = owners.get(k) ?? { owner: k, top: r.top, tris: 0, draws: 0, shadowTris: 0, dist: r.dist }
      o.tris += r.tris; o.draws++; if (r.shadow) o.shadowTris += r.tris; o.dist = Math.min(o.dist, r.dist); owners.set(k, o)
    }
  }
  const top = [...owners.values()].sort((a, b) => b.tris - a.tris).slice(0, 10)
  console.log('\ntop owners (sum over the 3 positions):')
  for (const o of top) console.log(`  ${String(o.tris).padStart(9)} tris ${String(o.draws).padStart(4)} draws (shadow ${o.shadowTris}) nearest ${o.dist} m  ${o.owner}`)

  // ---------- 2. per-owner cost (hide on/off alternated)
  await at(page, 0.5)
  const tops = [...new Set([...owners.values()].sort((a, b) => b.tris - a.tris).map((o) => o.top))].slice(0, 6)
  const big = [...owners.values()].filter((o) => o.owner.includes('ShaderMaterial')).map((o) => o.top) // full-screen fill (sky / water) is costly at few triangles
  for (const id of big) if (!tops.includes(id)) tops.push(id)
  console.log('\nper-owner cost at p=0.5 (synced render, shown − hidden, 3 alternating rounds × 15 frames):')
  for (const id of tops) {
    const shown: number[] = [], hidden: number[] = []
    for (let r = 0; r < 3; r++) {
      await page.evaluate(HIDE([id])); hidden.push(med((await page.evaluate(SAMPLE(15))).sync))
      await page.evaluate(HIDE(null)); shown.push(med((await page.evaluate(SAMPLE(15))).sync))
    }
    const name = [...owners.values()].find((o) => o.top === id)!.owner
    console.log(`  Δ ${(med(shown) - med(hidden)).toFixed(1).padStart(6)} ms (shown ${med(shown).toFixed(1)} / hidden ${med(hidden).toFixed(1)})  ${name}`)
  }

  // ---------- 3. stats
  console.log('\n' + fmt(await stats(page)))
  // (PM-PERF-M tried drawing the sky last for early-z: no gain on the MacBook GPU, and it repaints opaque layers that don't
  // write depth (5187 grass / glow) — reverted. skyLast is only reported.)
  console.log(`sky drawn after all opaques: ${skyLast}`)
  ok(total <= TRI_BUDGET, `flight frame ≤ ${TRI_BUDGET} triangles (max ${total} at the 3 positions, ${calls} draws)`)
})
done()
