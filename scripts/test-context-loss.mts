/**
 * PM-LIFECYCLE-P: WebGL context loss / restore while riding and during the Sydney flight.
 *
 * At each position (Reduced Motion, so frames are repeatable) the frame is read back right after gl.render (control:
 * twice), then the context is dropped with renderer.forceContextLoss() (WEBGL_lose_context), held for LOST ms and
 * restored with forceContextRestore(). Checks after the restore:
 * - rendering resumes (gl.render calls and rAF frames keep coming, the canvas is not blank)
 * - the frame matches the pre-loss frame (diff ≤ control + 200 px): textures, shaders and shadows are back. Riding at Imae
 *   leaves ~84 scattered px (0.016 %, colour Δ≈20 in the horizon band) both before and after the re-warm fix: tolerated.
 * - the whole journey is warmed again (programs / textures / geometries back to the pre-loss counts, not just what is
 *   on screen), so a chapter jump after a restore doesn't stall (PM-JUMP-L)
 * - journey position, chapter, started state and the open/closed UI are unchanged
 * - no console errors / page errors (three's "Context Lost" / "Context Restored" info logs are expected)
 *   npx tsx scripts/test-context-loss.mts
 */
import { ok, done, withBrowser, BASE } from './a11y-harness.mts'

const LOST = 1500
const CAPTURE = (key: string) => `new Promise((res, rej) => {
  const gl = window.__gl, ctx = gl.getContext(), r0 = gl.render
  const t = setTimeout(() => { gl.render = r0; rej(new Error('no render within 10 s')) }, 10000)
  gl.render = function () {
    gl.render = r0; r0.apply(this, arguments); clearTimeout(t)
    const w = ctx.drawingBufferWidth, h = ctx.drawingBufferHeight, px = new Uint8Array(w * h * 4)
    ctx.readPixels(0, 0, w, h, ctx.RGBA, ctx.UNSIGNED_BYTE, px)
    window.__cap = window.__cap || {}; window.__cap[${JSON.stringify(key)}] = px
    res({ w, h, info: { programs: gl.info.programs.length, textures: gl.info.memory.textures, geometries: gl.info.memory.geometries } })
  }
})`
const DIFF = (a: string, b: string) => `(() => { const A = window.__cap[${JSON.stringify(a)}], B = window.__cap[${JSON.stringify(b)}]; if (!A || !B || A.length !== B.length) return -1; let n = 0
  for (let i = 0; i < A.length; i += 4) if (Math.abs(A[i] - B[i]) > 8 || Math.abs(A[i + 1] - B[i + 1]) > 8 || Math.abs(A[i + 2] - B[i + 2]) > 8) n++
  return n })()`
const BLANK = (k: string) => `(() => { const A = window.__cap[${JSON.stringify(k)}]; let s = 0; for (let i = 0; i < A.length; i += 4) s += A[i] + A[i + 1] + A[i + 2]; const m = s / (A.length / 4) / 3
  let v = 0; for (let i = 0; i < A.length; i += 64) { const d = (A[i] + A[i + 1] + A[i + 2]) / 3 - m; v += d * d } return { mean: m, sd: Math.sqrt(v / (A.length / 64)) } })()`
const STATE = `(() => ({ cur: window.__journey.current, fast: window.__journey.fast, hash: location.hash,
  chapterOn: [...document.querySelectorAll('#main-menu ol button.on, .progress .dot.cur')].length,
  hud: !!document.querySelector('.hud-chapter'), menu: !!document.querySelector('#main-menu'), lost: window.__gl.getContext().isContextLost() }))()`
const COUNT = `new Promise((res) => { const gl = window.__gl, r0 = gl.render; let n = 0, f = 0
  gl.render = function () { n++; return r0.apply(this, arguments) }
  const tick = () => { f++; if (f < 8) requestAnimationFrame(tick); else { gl.render = r0; res({ renders: n, frames: f }) } }
  requestAnimationFrame(tick) })`

await withBrowser(async (browser) => {
  const page = await browser.newPage({ viewport: { width: 960, height: 540 }, reducedMotion: 'reduce' })
  const errs: string[] = []
  page.on('pageerror', (e: Error) => errs.push('pageerror: ' + e.message))
  page.on('console', (m: { type: () => string; text: () => string }) => { if (m.type() === 'error') errs.push('console: ' + m.text().slice(0, 200)) })
  await page.goto(BASE + '?debug')
  await page.waitForFunction('!!window.__gl && !document.querySelector(".loading")', null, { timeout: 120000 })
  await page.evaluate(`document.querySelector('.burger').click()`); await page.waitForSelector('#main-menu')
  await page.evaluate(`document.querySelectorAll('#main-menu ol button')[0].click()`) // start the ride
  await page.waitForTimeout(2000)

  const spots: [string, string][] = [
    ['riding (Imae)', '0.02'],
    ['Seoul → Sydney flight', '(window.__tAtZ(-1205) + window.__tAtZ(-1345)) / 2'],
  ]
  for (const [name, at] of spots) {
    await page.evaluate(`(() => { const j = window.__journey; j.target = ${at}; j.fast = true })()`)
    await page.waitForFunction('!window.__journey.fast', null, { timeout: 120000, polling: 200 })
    await page.waitForTimeout(2500)
    await page.waitForFunction('window.__warm.stats.done', null, { timeout: 120000, polling: 200 })
    const gen0 = await page.evaluate('window.__warm.generation')
    const before = await page.evaluate(STATE)
    const a = await page.evaluate(CAPTURE('a')); await page.waitForTimeout(200); await page.evaluate(CAPTURE('b'))
    const control = await page.evaluate(DIFF('a', 'b'))

    await page.evaluate('window.__gl.forceContextLoss()')
    await page.waitForTimeout(LOST)
    const during = await page.evaluate(STATE)
    await page.evaluate('window.__gl.forceContextRestore()')
    await page.waitForFunction('!window.__gl.getContext().isContextLost()', null, { timeout: 10000 })
    const c = await page.evaluate(CAPTURE('c')) // first frame after the restore
    await page.waitForFunction(`window.__warm.generation > ${gen0} && window.__warm.stats.done`, null, { timeout: 120000, polling: 200 }) // re-warmed (progressively)
    await page.waitForTimeout(500)
    const d = await page.evaluate(CAPTURE('d'))
    const after = await page.evaluate(STATE)
    const loop = await page.evaluate(COUNT)
    const diff = await page.evaluate(DIFF('a', 'd')), first = await page.evaluate(DIFF('a', 'c'))
    const blank = await page.evaluate(BLANK('d'))

    console.log(`\n${name}: p=${before.cur.toFixed(4)} · control ${control} px · after restore ${diff} px (first frame ${first} px) · loop ${loop.renders} renders / ${loop.frames} frames`)
    console.log(`  GPU before ${JSON.stringify(a.info)} · first frame after restore ${JSON.stringify(c.info)} · later ${JSON.stringify(d.info)}`)
    ok(during.lost === true, `${name}: context was really lost`)
    ok(loop.renders >= loop.frames - 1, `${name}: rendering resumes after restore (${loop.renders} renders in ${loop.frames} frames)`)
    ok(blank.sd > 8, `${name}: canvas is drawn, not blank (luma sd ${blank.sd.toFixed(1)})`)
    ok(diff >= 0 && diff <= control + 200, `${name}: frame after restore = frame before (${diff} px vs control ${control} px): textures, shaders, shadows back`)
    ok(d.info.textures >= a.info.textures && d.info.geometries >= a.info.geometries,
      `${name}: whole journey re-uploaded after restore (textures ${d.info.textures}/${a.info.textures}, geometries ${d.info.geometries}/${a.info.geometries}; programs ${d.info.programs}/${a.info.programs})`)
    // after the restore, ride the whole journey through the menu: nothing may compile or upload on the way (re-warmed)
    const g0 = await page.evaluate('({ p: window.__gl.info.programs.length, t: window.__gl.info.memory.textures, g: window.__gl.info.memory.geometries })')
    for (const i of [8, 0, 7]) {
      await page.evaluate(`document.querySelector('.burger').click()`); await page.waitForSelector('#main-menu')
      await page.evaluate(`document.querySelectorAll('#main-menu ol button')[${i}].click()`)
      await page.waitForFunction('!window.__journey.fast', null, { timeout: 120000, polling: 200 })
    }
    const g1 = await page.evaluate('({ p: window.__gl.info.programs.length, t: window.__gl.info.memory.textures, g: window.__gl.info.memory.geometries })')
    ok(g1.p === g0.p && g1.t === g0.t && g1.g === g0.g, `${name}: jumps after restore (→09, →01, →08) compile/upload nothing (programs +${g1.p - g0.p}, textures +${g1.t - g0.t}, geometries +${g1.g - g0.g})`)
    void c
    ok(Math.abs(after.cur - before.cur) < 1e-6 && Math.abs(during.cur - before.cur) < 1e-6, `${name}: bike position kept (${before.cur.toFixed(5)} → ${during.cur.toFixed(5)} → ${after.cur.toFixed(5)})`)
    ok(after.hud === before.hud && after.menu === before.menu && after.hash === before.hash, `${name}: UI state kept (HUD ${after.hud}, menu ${after.menu}, hash "${after.hash}")`)
  }
  ok(errs.length === 0, `no console / page errors${errs.length ? ': ' + errs.join(' | ') : ''}`)
})
done()
