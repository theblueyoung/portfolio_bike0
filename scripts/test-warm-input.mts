/**
 * PM-0754: first-input latency right after the loading screen. Local measured on the MacBook: wheel right after the
 * loading screen answered in 270 ms with the warm-up (66 ms without), 3 s max frame 158 ms (44 ms).
 *
 * The page loads, the intro is started (.cta), and as soon as the camera has settled the wheel is turned; latency = from the wheel event to the
 * first frame where the bike has moved (journey position). Then 3 s of wheel input: max / p95 frame. Checks (this build, ?debug):
 * - the warm-up does nothing but on-screen units right after an input (quiet window), so no warm-up pass longer than
 *   the budget lands in the input window
 * - no compile / upload inside a normal frame in the window
 * With COMPARE_PORT=<port of another build> the same latency numbers are printed for that build too (any build, it
 * needs no __warm), e.g. the build before the warm-up. SwiftShader numbers are relative only.
 *   npx tsx scripts/test-warm-input.mts
 */
import { ok, done, withBrowser, BASE } from './a11y-harness.mts'
import { MONITOR, sumWork, fmtWork, type Frame } from './warm-monitor.mts'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Page = any
const q = (xs: number[], p: number) => { const s = [...xs].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(s.length * p))] }

async function measure(browser: Page, base: string, query: string) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } })
  const page = await ctx.newPage()
  const errs: string[] = []; page.on('pageerror', (e: Error) => errs.push(e.message))
  await page.addInitScript(MONITOR)
  // camera movement probe (works without __cam too: falls back to the journey position)
  await page.addInitScript(`(() => { window.__moved = 0; let last = null; const f = (now) => { const c = window.__cam, j = window.__journey; const k = c ? c.position.x.toFixed(4) + ',' + c.position.z.toFixed(4) : ''; const jk = j ? j.current : 0; if (window.__wheelAt && !window.__rode && jk !== window.__j0) window.__rode = now; if (last !== null && k !== last) { window.__changedAt = now; if (window.__wheelAt && !window.__moved) window.__moved = now } last = k; requestAnimationFrame(f) }; requestAnimationFrame(f) })()`)
  await page.goto(base + query)
  await page.waitForFunction('document.querySelector(".loading")', null, { timeout: 60000, polling: 20 }).catch(() => {})
  await page.waitForFunction('!document.querySelector(".loading") && document.querySelector(".cta")', null, { timeout: 120000, polling: 20 })
  await page.evaluate(`document.querySelector('.cta').click()`)
  // intro → ride hand-off: wait until the camera has settled (else its tween counts as the answer)
  await page.waitForFunction('window.__changedAt && performance.now() - window.__changedAt > 500', null, { timeout: 60000, polling: 50 })
  await page.mouse.move(640, 360)
  await page.evaluate(`window.__mon.tag = 'input'; window.__j0 = window.__journey.current; window.__wheelAt = performance.now()`)
  await page.mouse.wheel(0, 300)
  await page.waitForFunction('window.__rode > 0', null, { timeout: 30000, polling: 20 })
  const latency: number = await page.evaluate('window.__rode - window.__wheelAt')
  for (let i = 0; i < 15; i++) { await page.mouse.wheel(0, 200); await page.waitForTimeout(200) }
  await page.evaluate(`window.__mon.tag = 'after'`)
  const fs: Frame[] = (await page.evaluate('window.__mon.frames')).filter((f: Frame) => f.tag === 'input')
  const dt = fs.slice(1).map((f) => f.dt)
  const passes = fs.slice(1).map((f, i) => f.pm - fs[i].pm)
  await ctx.close()
  return { latency, max: Math.max(...dt), p95: q(dt, 0.95), med: q(dt, 0.5), maxPass: Math.max(0, ...passes), w: sumWork(fs), errs, n: dt.length }
}

await withBrowser(async (browser) => {
  const rs = []
  for (let i = 0; i < 2; i++) {
    const r = await measure(browser, BASE, '?debug')
    console.log(`this build: first wheel → bike moves ${r.latency.toFixed(0)} ms | 3 s of wheel: frame median ${r.med.toFixed(0)} / p95 ${r.p95.toFixed(0)} / max ${r.max.toFixed(0)} ms | longest warm-up pass ${r.maxPass.toFixed(1)} ms | ${fmtWork(r.w)}`)
    rs.push(r)
  }
  const cmp = process.env.COMPARE_PORT
  if (cmp) for (let i = 0; i < 2; i++) {
    const r = await measure(browser, `http://localhost:${cmp}/`, '?debug')
    console.log(`port ${cmp}: first wheel → bike moves ${r.latency.toFixed(0)} ms | 3 s of wheel: frame median ${r.med.toFixed(0)} / p95 ${r.p95.toFixed(0)} / max ${r.max.toFixed(0)} ms`)
  }
  for (const [i, r] of rs.entries()) {
    ok(r.w.p + r.w.t + r.w.g === 0, `run ${i + 1}: no compile / upload inside a normal frame while answering input (${fmtWork(r.w)})`)
    ok(r.maxPass <= 8, `run ${i + 1}: no long warm-up pass in the input window (longest ${r.maxPass.toFixed(1)} ms)`)
    ok(r.errs.length === 0, `run ${i + 1}: no page errors ${r.errs.join(' | ')}`)
  }
})
done()
