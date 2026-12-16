/**
 * PM-WARM-R ③: the progressive warm-up interrupted — a chapter jump, Skip, a WebGL context loss / restore, and the page
 * going to the background and back while it is still running. The warm-up is slowed down with the debug knob ?warmBudget=2 (2 units per pass outside jumps), so
 * each interruption really lands mid-warm-up.
 *
 * Checks per scenario:
 * - the warm-up was still pending when the interruption came
 * - no compile / upload inside a normal frame during the jump / Skip, on arrival, or after the restore (the frame-stall
 *   cause; work happens only in the warm-up's own budgeted pass)
 * - the ride carries on: the jump / Skip arrives at its target, frames keep coming
 * - no duplicate warm-up: one queue (window.__warm), no unit warmed twice within a generation (stats.dupes = 0),
 *   exactly one extra generation per context restore, and the warm-up completes (pending 0) afterwards
 * - no page / console errors
 *   npx tsx scripts/test-warm-interrupt.mts
 */
import { ok, done, withBrowser, BASE } from './a11y-harness.mts'
import { MONITOR, sumWork, fmtWork, type Frame } from './warm-monitor.mts'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Page = any
const frames = async (page: Page): Promise<Frame[]> => page.evaluate('window.__mon.frames')
const stats = async (page: Page) => page.evaluate('({ ...window.__warm.stats, generation: window.__warm.generation })')

async function open(browser: Page, errs: string[]) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } })
  const page = await ctx.newPage()
  page.on('pageerror', (e: Error) => errs.push('pageerror: ' + e.message))
  page.on('console', (m: { type: () => string; text: () => string }) => { if (m.type() === 'error') errs.push('console: ' + m.text().slice(0, 160)) })
  await page.addInitScript(MONITOR)
  await page.goto(BASE + '?debug&warmBudget=2')
  await page.waitForFunction('!!window.__gl && !!window.__warm && !document.querySelector(".loading")', null, { timeout: 120000 })
  return { ctx, page }
}
async function menu(page: Page, i: number) {
  await page.evaluate(`document.querySelector('.burger').click()`); await page.waitForSelector('#main-menu')
  await page.evaluate(`document.querySelectorAll('#main-menu ol button')[${i}].click()`)
}
/** start the ride the normal way (intro → ride, no jump: a jump would boost the warm-up to completion) */
async function start(page: Page) {
  await page.evaluate(`document.querySelector('.cta').click()`)
  await page.waitForSelector('.hud-actions .ghost', { timeout: 30000 })
  await page.waitForTimeout(500)
}
/** until the bike has stopped coasting */
async function settle(page: Page) {
  await page.waitForFunction('!window.__journey.fast && window.__journey.velocity === 0 && Math.abs(window.__journey.impulse) < 1e-5', null, { timeout: 60000, polling: 100 })
  await page.waitForTimeout(300)
}
async function finish(page: Page, name: string, gen0: number, restores: number, errs: string[]) {
  await page.waitForFunction('window.__warm.stats.done', null, { timeout: 180000, polling: 250 })
  const s = await stats(page)
  ok(s.pending === 0 && s.done, `${name}: the warm-up completes afterwards (${s.warmed} units warmed in generation ${s.generation}, ${s.passes} passes)`)
  ok(s.dupes === 0, `${name}: no unit warmed twice within a generation (dupes ${s.dupes})`)
  ok(s.generation === gen0 + restores, `${name}: one warm-up per context (generation ${gen0} → ${s.generation}, ${restores} restore(s))`)
  ok(await page.evaluate('Object.keys(window).filter((k) => k === "__warm").length === 1'), `${name}: a single warm-up queue`)
  ok(errs.length === 0, `${name}: no page / console errors ${errs.join(' | ')}`)
}

await withBrowser(async (browser) => {
  // ---------- 1. chapter jump mid-warm-up (start → 08 through the flight)
  {
    const errs: string[] = []
    const { ctx, page } = await open(browser, errs)
    const s0 = await stats(page)
    ok(s0.pending > 0, `jump: warm-up still running when the jump starts (${s0.pending} units pending)`)
    await page.evaluate(`window.__mon.tag = 'jump'`)
    await menu(page, 7)
    await page.waitForFunction('!window.__journey.fast', null, { timeout: 120000, polling: 200 })
    await page.evaluate(`window.__mon.tag = 'arrived'`)
    await page.waitForTimeout(2500)
    const fs = await frames(page), jump = fs.filter((f) => f.tag === 'jump'), arr = fs.filter((f) => f.tag === 'arrived')
    const t = await page.evaluate(`window.__journey.current - window.__journey.target`)
    console.log(`jump: ${jump.length} frames in flight (pending ${jump[0]?.pending} → ${jump.at(-1)?.pending}), ${arr.length} after arrival`)
    ok(Math.abs(t) < 1e-3, `jump: arrived at the target (Δ ${t.toExponential(1)})`)
    const wj = sumWork(jump), wa = sumWork(arr)
    ok(wj.p + wj.t + wj.g === 0, `jump: no compile / upload inside a frame during the jump (${fmtWork(wj)})`)
    ok(wa.p + wa.t + wa.g === 0, `jump: none on arrival either (${fmtWork(wa)})`)
    await finish(page, 'jump', s0.generation, 0, errs)
    await ctx.close()
  }
  // ---------- 2. Skip mid-warm-up
  {
    const errs: string[] = []
    const { ctx, page } = await open(browser, errs)
    await start(page) // ride starts at 01, HUD with Skip appears
    const s0 = await stats(page)
    ok(s0.pending > 0, `skip: warm-up still running when Skip is pressed (${s0.pending} units pending)`)
    await page.evaluate(`window.__mon.tag = 'skip'`)
    await page.evaluate(`document.querySelector('.hud-actions .ghost').click()`)
    await page.waitForFunction('!window.__journey.fast', null, { timeout: 120000, polling: 200 })
    await page.evaluate(`window.__mon.tag = 'arrived'`)
    await page.waitForTimeout(2500)
    const fs = await frames(page), w = sumWork(fs.filter((f) => f.tag === 'skip' || f.tag === 'arrived'))
    const cur = await page.evaluate('window.__journey.current')
    ok(cur > 0.85, `skip: reached the last chapter (p=${cur.toFixed(3)})`)
    ok(w.p + w.t + w.g === 0, `skip: no compile / upload inside a frame during Skip or on arrival (${fmtWork(w)})`)
    await finish(page, 'skip', s0.generation, 0, errs)
    await ctx.close()
  }
  // ---------- 3. context loss / restore mid-warm-up (twice, the second one while the re-warm runs)
  {
    const errs: string[] = []
    const { ctx, page } = await open(browser, errs)
    await start(page)
    await page.mouse.move(640, 360); for (let i = 0; i < 6; i++) { await page.mouse.wheel(0, 400); await page.waitForTimeout(60) } // ride a bit
    await settle(page)
    const s0 = await stats(page), pos0 = await page.evaluate('window.__journey.current')
    ok(pos0 > 0.002, `restore: the bike has ridden off the start (p=${pos0.toFixed(5)})`)
    ok(s0.pending > 0, `restore: warm-up still running when the context is lost (${s0.pending} units pending)`)
    for (let k = 0; k < 2; k++) {
      await page.evaluate('window.__gl.forceContextLoss()'); await page.waitForTimeout(800)
      await page.evaluate(`window.__mon.tag = 'restored${k}'`)
      await page.evaluate('window.__gl.forceContextRestore()')
      await page.waitForFunction('!window.__gl.getContext().isContextLost()', null, { timeout: 10000 })
      await page.waitForTimeout(k === 0 ? 1500 : 500)
      const s = await stats(page)
      if (k === 0) ok(s.pending > 0, `restore: re-warm still running when the second loss comes (${s.pending} pending)`)
    }
    await page.waitForFunction('window.__warm.stats.done', null, { timeout: 180000, polling: 250 })
    const fs = await frames(page), after = fs.filter((f) => f.tag.startsWith('restored'))
    const w = sumWork(after)
    const pos1 = await page.evaluate('window.__journey.current')
    ok(after.length > 10, `restore: frames keep coming after the restores (${after.length})`)
    ok(w.p + w.t + w.g === 0, `restore: no compile / upload inside a frame while re-warming (${fmtWork(w)})`)
    ok(Math.abs(pos1 - pos0) < 1e-6, `restore: bike position kept (${pos0.toFixed(5)} → ${pos1.toFixed(5)})`)
    await finish(page, 'restore', s0.generation, 2, errs)
    await ctx.close()
  }
  // ---------- 4. page hidden → back mid-warm-up (twice): background tab = visibilitychange + frozen page (no rAF, no
  //            timers), as Chrome does with a hidden tab; the warm-up must simply resume, not schedule a second run
  {
    const errs: string[] = []
    const { ctx, page } = await open(browser, errs)
    await start(page)
    await page.mouse.move(640, 360); for (let i = 0; i < 6; i++) { await page.mouse.wheel(0, 400); await page.waitForTimeout(60) }
    await settle(page)
    const cdp = await ctx.newCDPSession(page)
    const setHidden = (h: boolean) => page.evaluate(`(() => {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => ${h} })
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => '${h ? 'hidden' : 'visible'}' })
      document.dispatchEvent(new Event('visibilitychange')); window.dispatchEvent(new Event(${h} ? 'blur' : 'focus'))
    })()`)
    const s0 = await stats(page), pos0 = await page.evaluate('window.__journey.current')
    ok(s0.pending > 0, `hide: warm-up still running when the page is hidden (${s0.pending} units pending)`)
    for (let k = 0; k < 2; k++) {
      await setHidden(true)
      const n0 = await page.evaluate('window.__mon.frames.length')
      await cdp.send('Page.setWebLifecycleState', { state: 'frozen' })
      await new Promise((r) => setTimeout(r, 2000))
      await cdp.send('Page.setWebLifecycleState', { state: 'active' })
      const n1 = await page.evaluate('window.__mon.frames.length')
      if (k === 0) console.log(`hide: ${n1 - n0} frames in 2 s while hidden (headless keeps a slow rAF; a real background tab has none)`)
      await page.evaluate(`window.__mon.tag = 'back${k}'`)
      await setHidden(false)
      await page.waitForTimeout(k === 0 ? 1200 : 300)
      const s = await stats(page)
      ok(s.compiling <= 32, `hide #${k + 1}: compiles in flight stay within one queue's limit (${s.compiling})`)
      if (k === 0) ok(s.pending > 0, `hide: still warming when hidden the second time (${s.pending} pending)`)
    }
    await page.waitForFunction('window.__warm.stats.done', null, { timeout: 180000, polling: 250 })
    const fs = await frames(page), after = fs.filter((f) => f.tag.startsWith('back')), w = sumWork(after)
    const pos1 = await page.evaluate('window.__journey.current')
    ok(after.length > 10, `hide: frames keep coming after coming back (${after.length})`)
    ok(w.p + w.t + w.g === 0, `hide: no compile / upload inside a frame after coming back (${fmtWork(w)})`)
    ok(Math.abs(pos1 - pos0) < 1e-6, `hide: bike position kept (${pos0.toFixed(5)} → ${pos1.toFixed(5)})`)
    await finish(page, 'hide', s0.generation, 0, errs)
    await ctx.close()
  }
})
done()
