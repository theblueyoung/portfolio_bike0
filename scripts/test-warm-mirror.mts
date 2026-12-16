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

async function run(browser: Page, flag: boolean) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } })
  const page = await ctx.newPage()
  const errs: string[] = []; page.on('pageerror', (e: Error) => errs.push(e.message))
  await page.addInitScript(MONITOR)
  await page.goto(BASE + '?debug')
  await page.waitForFunction('!!window.__gl && !document.querySelector(".loading")', null, { timeout: 120000 })
  await page.waitForFunction('window.__warm.stats.done', null, { timeout: 180000, polling: 200 })
  await page.evaluate(`window.__mon.tag = 'mirror'; window.__shown = -1; window.__mon.frames.length = 0`)
  await page.evaluate(ADD_MIRROR(flag))
  // record the frame index the mirror is first drawn on
  await page.evaluate(`(() => { const t = () => { if (window.__shown < 0 && ${mirrorShown}) window.__shown = window.__mon.frames.length; if (window.__shown < 0) requestAnimationFrame(t) }; requestAnimationFrame(t) })()`)
  await page.waitForFunction(`window.__shown >= 0`, null, { timeout: 180000, polling: 100 })
  await page.waitForTimeout(1500)
  const fs: Frame[] = await page.evaluate('window.__mon.frames')
  const st = await page.evaluate('({ ...window.__warm.stats, targets: window.__warm.targets.length })')
  const shownAt = await page.evaluate('window.__shown')
  const w = sumWork(fs), maxDt = Math.max(...fs.slice(1).map((f) => f.dt))
  return { ctx, page, errs, fs, st, shownAt, w, maxDt }
}

await withBrowser(async (browser) => {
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
})
done()
