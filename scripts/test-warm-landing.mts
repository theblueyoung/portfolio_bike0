/**
 * PM-0505 follow-up: frames in the first 3 s after a chapter jump lands (06 Connection), warm-up finished vs still
 * running. Local measured 06 re-entry p95 +10 ms on the MacBook, and the steady state at 06 is equal between builds, so
 * the difference has to sit in the landing window.
 *
 * Runs (each in a fresh page, jump → 06 through the menu, window = 3 s from the frame the jump ends):
 * - done:     the warm-up finished before the jump (the normal case after ~6 s on the MacBook)
 * - running:  jump right after the loading screen, jump boost off and 2 units per pass (?warmBoost=0&warmBudget=2), so
 *             the warm-up is still busy when the bike lands — the worst case for "warm-up work in the landing window"
 * - adaptive: jump right after the loading screen, jump boost off, normal adaptive budget
 * Per run: frame time median / p95 / max, warm-up passes and their ms inside the window, the warm-up's whole CPU time
 * per frame (tick: scan, priority sort, compile starts, passes, gating), units left out (gated) inside
 * the window, compile / upload inside a normal frame (must be 0 in every run).
 * SwiftShader frame times are only comparable between these runs, not with the MacBook.
 *   npx tsx scripts/test-warm-landing.mts
 */
import { ok, done, withBrowser, BASE } from './a11y-harness.mts'
import { MONITOR, sumWork, fmtWork, type Frame } from './warm-monitor.mts'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Page = any
const WINDOW_MS = 3000
const q = (xs: number[], p: number) => { const s = [...xs].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(s.length * p))] }

async function landing(browser: Page, name: string, query: string, waitDone: boolean) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } })
  const page = await ctx.newPage()
  const errs: string[] = []; page.on('pageerror', (e: Error) => errs.push(e.message))
  await page.addInitScript(MONITOR)
  await page.goto(BASE + '?debug' + query)
  await page.waitForFunction('!!window.__gl && !!window.__warm && !document.querySelector(".loading")', null, { timeout: 120000 })
  if (waitDone) await page.waitForFunction('window.__warm.stats.done', null, { timeout: 300000, polling: 250 })
  await page.evaluate(`document.querySelector('.burger').click()`); await page.waitForSelector('#main-menu')
  await page.evaluate(`window.__mon.tag = 'flight'`)
  await page.evaluate(`document.querySelectorAll('#main-menu ol button')[5].click()`) // 06 Connection
  await page.waitForFunction('window.__journey.fast', null, { timeout: 10000, polling: 50 })
  await page.waitForFunction('!window.__journey.fast', null, { timeout: 180000, polling: 50 })
  await page.evaluate(`window.__mon.tag = 'landed'`)
  const atLanding = await page.evaluate('({ ...window.__warm.stats })')
  await page.waitForTimeout(WINDOW_MS)
  await page.evaluate(`window.__mon.tag = 'after'`)
  const fs: Frame[] = await page.evaluate('window.__mon.frames')
  const win = fs.filter((f) => f.tag === 'landed'), before = fs.filter((f) => f.tag === 'flight').at(-1)
  const dt = win.map((f) => f.dt), w = sumWork(win)
  const prev = before ?? win[0]
  const passes = win.reduce((n, f, i) => n + ((i ? f.pm !== win[i - 1].pm : f.pm !== prev.pm) ? 1 : 0), 0)
  const passMs = win.at(-1)!.pm - prev.pm, gated = win.at(-1)!.gf - prev.gf
  const maxPass = Math.max(0, ...win.map((f, i) => f.pm - (i ? win[i - 1].pm : prev.pm)))
  const tickMs = win.at(-1)!.tm - prev.tm, maxTick = Math.max(0, ...win.map((f, i) => f.tm - (i ? win[i - 1].tm : prev.tm)))
  const r = { name, frames: win.length, med: q(dt, 0.5), p95: q(dt, 0.95), max: Math.max(...dt), passes, passMs, maxPass, tickMs, maxTick, gated, pendingAtLanding: atLanding.pending, doneAtLanding: atLanding.done, w, errs }
  console.log(`${name.padEnd(8)} pending at landing ${String(r.pendingAtLanding).padStart(3)} | frames ${r.frames} | dt median ${r.med.toFixed(0)} / p95 ${r.p95.toFixed(0)} / max ${r.max.toFixed(0)} ms | warm passes ${passes} (${passMs.toFixed(0)} ms, longest ${maxPass.toFixed(0)} ms) | warm-up CPU per frame avg ${(tickMs / Math.max(1, win.length)).toFixed(1)} / max ${maxTick.toFixed(1)} ms | gated unit-frames ${gated} | ${fmtWork(w)}`)
  await ctx.close()
  return r
}

await withBrowser(async (browser) => {
  const a = await landing(browser, 'done', '', true)
  const b = await landing(browser, 'running', '&warmBoost=0&warmBudget=2', false)
  const c = await landing(browser, 'adaptive', '&warmBoost=0', false)
  ok(a.doneAtLanding && a.passes === 0, `done: no warm-up pass in the landing window (${a.passes})`)
  ok(b.pendingAtLanding > 0 && b.passes > 0, `running: the warm-up is still busy in the landing window (${b.pendingAtLanding} pending, ${b.passes} passes) — the comparison is real`)
  for (const r of [a, b, c]) {
    ok(r.w.p + r.w.t + r.w.g === 0, `${r.name}: no compile / upload inside a normal frame after landing (${fmtWork(r.w)})`)
    ok(r.frames > 5, `${r.name}: frames keep coming after landing (${r.frames})`)
    ok(r.errs.length === 0, `${r.name}: no page errors ${r.errs.join(' | ')}`)
  }
  console.log(`landing window, warm-up running vs done: p95 ${(b.p95 - a.p95).toFixed(0)} ms, max ${(b.max - a.max).toFixed(0)} ms; adaptive vs done: p95 ${(c.p95 - a.p95).toFixed(0)} ms, max ${(c.max - a.max).toFixed(0)} ms`)
})
done()
