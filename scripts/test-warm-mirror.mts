/**
 * PM-0430: a mirror (three's Reflector pattern: onBeforeRender re-renders the scene into its own render target) makes
 * every reflected material need a second program variant (render target → linear output, no tone mapping). Without
 * help they are all compiled on the mirror's first frame (Local measured 115–119 programs, ~1.2 s, on the harbour
 * mirror). The warm-up now (1) skips a mirror's onBeforeRender inside its own passes, (2) warms the render-target
 * variant a few units per frame, and (3) keeps the mirror hidden until that is done.
 *
 * The scene has no mirror in this tree, so the test adds one in the page that behaves like Reflector (isReflector,
 * getRenderTarget(), onBeforeRender → render the scene into its target), in front of the camera after the warm-up:
 * - mirror flagged as a Reflector: no program linked inside a normal frame (the stall), the mirror shows up only after
 *   the variants are warm, frames keep coming; then the same after a context loss / restore
 * - control (same object without the isReflector flag, i.e. the old warm-up): programs ARE linked in a normal frame,
 *   so the check above can see the stall
 * Reports the longest frame (SwiftShader: compare between the two runs only).
 *   npx tsx scripts/test-warm-mirror.mts
 */
import { ok, done, withBrowser, BASE } from './a11y-harness.mts'
import { MONITOR, ADD_MIRROR, sumWork, fmtWork, type Frame } from './warm-monitor.mts'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Page = any

const mirrorShown = `(() => { const m = window.__mirror; for (let p = m; p; p = p.parent) if (!p.visible) return false; return true })()`

/** mean / p95 frame time over ~4 s with the mirror on screen (SwiftShader: compare runs with each other only) */
async function steady(page: Page) {
  await page.evaluate(`window.__mon.tag = 'steady'`)
  await page.waitForTimeout(4000)
  const fs: Frame[] = (await page.evaluate('window.__mon.frames')).filter((f: Frame) => f.tag === 'steady').slice(1)
  const dt = fs.map((f) => f.dt).sort((a, b) => a - b)
  return { n: dt.length, mean: dt.reduce((a, b) => a + b, 0) / dt.length, p95: dt[Math.floor(dt.length * 0.95)] }
}
async function run(browser: Page, flag: boolean, layer = 0) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } })
  const page = await ctx.newPage()
  const errs: string[] = []; page.on('pageerror', (e: Error) => errs.push(e.message))
  await page.addInitScript(MONITOR)
  await page.goto(BASE + '?debug')
  await page.waitForFunction('!!window.__gl && !document.querySelector(".loading")', null, { timeout: 120000 })
  await page.waitForFunction('window.__warm.stats.done', null, { timeout: 180000, polling: 200 })
  const p0: number = await page.evaluate('window.__gl.info.programs.length')
  await page.evaluate(`window.__mon.tag = 'mirror'; window.__shown = -1; window.__mon.frames.length = 0`)
  await page.evaluate(ADD_MIRROR(flag, layer))
  // record the frame index the mirror is first drawn on
  await page.evaluate(`(() => { const t = () => { if (window.__shown < 0 && ${mirrorShown}) window.__shown = window.__mon.frames.length; if (window.__shown < 0) requestAnimationFrame(t) }; requestAnimationFrame(t) })()`)
  await page.waitForFunction(`window.__shown >= 0`, null, { timeout: 180000, polling: 100 })
  await page.waitForTimeout(1500)
  const fs: Frame[] = await page.evaluate('window.__mon.frames')
  const st = await page.evaluate('({ ...window.__warm.stats, targets: window.__warm.targets.length })')
  const shownAt = await page.evaluate('window.__shown')
  const w = sumWork(fs), maxDt = Math.max(...fs.slice(1).map((f) => f.dt))
  const added = (await page.evaluate('window.__gl.info.programs.length')) - p0
  const sd = await steady(page)
  console.log(`  ${flag ? 'recognised' : 'unrecognised'} mirror${layer ? ', reflects layer ' + layer + ' only' : ', reflects everything'}: +${added} programs for it, steady frame mean ${sd.mean.toFixed(0)} ms / p95 ${sd.p95.toFixed(0)} ms (${sd.n} frames)`)
  return { ctx, page, errs, fs, st, shownAt, w, maxDt, added, sd }
}

await withBrowser(async (browser) => {
  let fullAdded = 0
  // ---------- control: a mirror the warm-up doesn't recognise (= old behaviour)
  {
    const r = await run(browser, false)
    console.log(`control: mirror drawn at frame ${r.shownAt}, ${fmtWork(r.w)}, longest frame ${r.maxDt.toFixed(0)} ms`)
    ok(r.w.p > 0, `control: an unrecognised mirror links programs inside a normal frame (${r.w.p}) — the stall is measurable`)
    await r.ctx.close()
  }
  // ---------- mirror recognised by the warm-up
  {
    const r = await run(browser, true)
    fullAdded = r.added
    console.log(`mirror: drawn at frame ${r.shownAt} after it was added, ${fmtWork(r.w)}, longest frame ${r.maxDt.toFixed(0)} ms, ${r.st.targets} target(s), variant queue ${r.st.variantPending}`)
    ok(r.st.targets === 1, `mirror: its render target is registered once (${r.st.targets})`)
    ok(r.w.p === 0, `mirror: no program linked inside a normal frame (${fmtWork(r.w)})`)
    ok(r.shownAt > 1, `mirror: shown only after its variants are warm (frame ${r.shownAt})`)
    ok(r.st.done && r.st.variantPending === 0 && r.st.dupes === 0, `mirror: warm-up done, variant queue empty, no dupes`)
    // context loss / restore with the mirror in place
    await r.page.evaluate(`window.__mon.tag = 'restore'`)
    await r.page.evaluate('window.__gl.forceContextLoss()'); await r.page.waitForTimeout(800)
    await r.page.evaluate(`window.__mon.frames.length = 0`)
    await r.page.evaluate('window.__gl.forceContextRestore()')
    await r.page.waitForFunction('!window.__gl.getContext().isContextLost() && window.__warm.generation === 2 && window.__warm.stats.done', null, { timeout: 180000, polling: 200 })
    await r.page.waitForTimeout(1000)
    const fs: Frame[] = await r.page.evaluate('window.__mon.frames'), w = sumWork(fs)
    ok(w.p + w.t + w.g === 0, `mirror after restore: no compile / upload inside a normal frame (${fmtWork(w)})`)
    ok(await r.page.evaluate(mirrorShown), `mirror after restore: shown again`)
    ok(r.errs.length === 0, `mirror: no page errors ${r.errs.join(' | ')}`)
    await r.ctx.close()
  }
  // ---------- mirror work waits while the user is busy (PM-0734): wheel input every 250 ms for 3 s right after the mirror
  //            shows up → no mirror pass, the mirror stays hidden; once input stops it is warmed and shown
  {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } })
    const page = await ctx.newPage()
    const errs: string[] = []; page.on('pageerror', (e: Error) => errs.push(e.message))
    await page.addInitScript(MONITOR)
    await page.goto(BASE + '?debug')
    await page.waitForFunction('!!window.__gl && !document.querySelector(".loading") && window.__warm.stats.done', null, { timeout: 180000, polling: 200 })
    await page.evaluate(`document.querySelector('.cta').click()`)
    await page.waitForTimeout(1500)
    await page.mouse.move(640, 360)
    await page.mouse.wheel(0, 50)
    await page.evaluate(ADD_MIRROR(true))
    const v0 = await page.evaluate('window.__warm.stats.variantPending'), pm0 = await page.evaluate('window.__warm.stats.passMs')
    for (let i = 0; i < 12; i++) { await page.mouse.wheel(0, i % 2 ? 60 : -60); await page.waitForTimeout(250) }
    const busy = await page.evaluate(`({ v: window.__warm.stats.variantPending, done: window.__warm.stats.done, shown: ${mirrorShown} })`)
    ok(v0 > 0 && busy.v === v0 && !busy.done && !busy.shown, `busy: no mirror work during input (variant queue ${v0} → ${busy.v}, mirror hidden ${!busy.shown})`)
    await page.evaluate(`window.__mon.frames.length = 0`)
    await page.waitForFunction(`window.__warm.stats.done && ${mirrorShown}`, null, { timeout: 180000, polling: 200 })
    const w = sumWork(await page.evaluate('window.__mon.frames'))
    const pm1 = await page.evaluate('window.__warm.stats.passMs')
    ok(w.p + w.t + w.g === 0, `busy → idle: mirror warmed and shown without compile / upload in a normal frame (${fmtWork(w)}, warm passes ${(pm1 - pm0).toFixed(0)} ms)`)
    ok(errs.length === 0, `busy: no page errors ${errs.join(' | ')}`)
    await ctx.close()
  }
  // ---------- mirror that reflects only one layer (the app sets its reflection camera's layers): fewer variants to warm,
  //            a cheaper mirror every frame
  {
    const r = await run(browser, true, 5)
    ok(r.w.p === 0, `layered mirror: no program linked inside a normal frame (${fmtWork(r.w)})`)
    ok(r.st.done && r.st.variantPending === 0, `layered mirror: warm-up done`)
    ok(r.errs.length === 0, `layered mirror: no page errors ${r.errs.join(' | ')}`)
    ok(r.added < fullAdded, `layered mirror: fewer programs to warm than a mirror reflecting everything (${r.added} vs ${fullAdded})`)
    await r.ctx.close()
  }

})
done()
