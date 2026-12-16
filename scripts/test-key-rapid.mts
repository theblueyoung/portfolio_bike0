/**
 * KEY ② rapid / leftover input regression:
 * - the same overlay / detail never opens twice (double activation, open ↔ close mashing, double Esc)
 * - after closing, nothing left over moves the bike or re-opens the overlay: coasting velocity, a trackpad momentum
 *   wheel stream, an auto-repeating key, a finger that was already down, a held Enter on the restored focus,
 *   the browser Back button
 * - fast direction reversals on the ride
 *   npx tsx scripts/test-key-rapid.mts             (PORT=5187 to use a running dev server)
 * Timed streams run inside the page (setTimeout + real timestamps) on a small viewport, so a slow software GPU doesn't
 * stretch them; each such check also asserts its own timing was valid.
 */
import { continuesStream, WHEEL_STREAM_GAP } from '../src/hooks/useInput.ts'
import { ok, done, withBrowser, BASE } from './a11y-harness.mts'

// ---- pure
ok(continuesStream(1000, 900) && !continuesStream(1000, 1000 - WHEEL_STREAM_GAP), `momentum stream = events < ${WHEEL_STREAM_GAP} ms apart`)

// in-page helpers (strings: tsx would add `__name` helpers that don't exist in the page)
const STREAM = `(async ({ sel, ms, every, closeAt, dy }) => {
  const t = document.querySelector(sel) || document.querySelector('canvas'); const out = { gaps: 0, closedAt: -1 }
  const t0 = performance.now(); let last = t0
  while (performance.now() - t0 < ms) {
    const now = performance.now(); out.gaps = Math.max(out.gaps, now - last); last = now
    if (closeAt >= 0 && out.closedAt < 0 && now - t0 >= closeAt) { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); out.closedAt = now - t0 }
    const target = document.querySelector('[role="dialog"]') ? t : document.querySelector('canvas')
    target.dispatchEvent(new WheelEvent('wheel', { deltaY: dy, bubbles: true, cancelable: true }))
    await new Promise((r) => setTimeout(r, every))
  }
  return out
})`
const J = 'window.__journey.current'

await withBrowser(async (b) => {
  const ctx = await b.newContext({ viewport: { width: 400, height: 300 }, hasTouch: true })
  const pg = await ctx.newPage(); const cdp = await ctx.newCDPSession(pg)
  const errs: string[] = []; pg.on('pageerror', (e: Error) => errs.push(e.message))
  const j = (): Promise<number> => pg.evaluate(J)
  const dialogs = () => pg.evaluate(() => document.querySelectorAll('[role="dialog"]').length)
  const hash = () => pg.evaluate(() => location.hash)
  const settle = async () => { let a = await j(); for (let i = 0; i < 60; i++) { await pg.waitForTimeout(200); const c = await j(); if (Math.abs(c - a) < 1e-7) return c; a = c } return a }
  const still = async (label: string, ms = 1500) => { const a = await j(); await pg.waitForTimeout(ms); const c = await j(); ok(Math.abs(c - a) < 1e-6, `${label} (${a.toFixed(5)} → ${c.toFixed(5)})`) }
  await pg.goto(BASE + '?debug'); await pg.waitForSelector('.intro .link'); await pg.waitForTimeout(600)
  const h0 = await pg.evaluate(() => history.length)

  // double activation → one overlay, one history entry
  await pg.evaluate(() => { const l = document.querySelector<HTMLElement>('.intro .link')!; l.click(); l.click(); l.click() }); await pg.waitForTimeout(250)
  ok((await dialogs()) === 1 && (await hash()) === '#works', 'triple click → one gallery')
  ok((await pg.evaluate(() => history.length)) === h0 + 1, 'triple click → one history entry')
  await pg.evaluate(() => { const c = document.querySelector<HTMLElement>('.card')!; c.click(); c.click() }); await pg.waitForTimeout(250)
  ok((await hash()) === '#works-sample-1' && (await pg.evaluate(() => history.length)) === h0 + 2, 'double click on a card → one detail entry')

  // Back after closing (✕ / Esc once) must not re-open
  await pg.keyboard.press('Escape'); await pg.waitForTimeout(400)
  ok((await hash()) === '' && (await dialogs()) === 0, 'Esc closes the detail')
  await pg.goBack().catch(() => {}); await pg.waitForTimeout(400)
  ok(!pg.url().includes('#works'), `browser Back after closing does not re-open the gallery (${pg.url() || 'left the page'})`)
  await pg.goto(BASE + '?debug'); await pg.waitForSelector('.intro .link'); await pg.waitForTimeout(600)

  // triple Esc while the close is in flight: must not walk back past the page
  await pg.evaluate(() => { document.querySelector<HTMLElement>('.intro .link')!.click() }); await pg.waitForTimeout(250)
  await pg.evaluate(() => { document.querySelector<HTMLElement>('.card')!.click() }); await pg.waitForTimeout(250)
  await pg.evaluate(() => { for (let i = 0; i < 3; i++) window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })) }); await pg.waitForTimeout(500)
  ok(pg.url().startsWith(BASE) && (await hash()) === '' && (await dialogs()) === 0, `triple Esc → closed, still on the page (${pg.url()})`)

  // open ↔ close mashing
  for (let i = 0; i < 8; i++) { await pg.focus('.intro .link').catch(() => {}); await pg.keyboard.press('Enter'); await pg.keyboard.press('Escape') }
  await pg.waitForTimeout(700)
  ok((await dialogs()) === 0 && (await hash()) === '', 'Enter/Esc ×8 → ends closed')
  ok((await pg.evaluate(() => document.activeElement?.className)) === 'link', 'Enter/Esc ×8 → focus back on "Explore works"')

  // held Enter on the restored focus: auto-repeat must not re-open what was just closed
  await pg.focus('.intro .link'); await pg.keyboard.press('Enter'); await pg.waitForTimeout(250)
  await pg.focus('.works-top .ghost:last-child'); await pg.keyboard.down('Enter'); await pg.waitForTimeout(300) // closes; focus → link
  for (let i = 0; i < 4; i++) { await pg.keyboard.down('Enter'); await pg.waitForTimeout(60) } // repeat: true
  await pg.keyboard.up('Enter'); await pg.waitForTimeout(300)
  ok((await dialogs()) === 0, 'held Enter after closing does not re-open the gallery')
  await pg.keyboard.press('Enter'); await pg.waitForTimeout(250)
  ok((await dialogs()) === 1, '…a fresh Enter still opens it'); await pg.keyboard.press('Escape'); await pg.waitForTimeout(300)

  // ---- ride
  await pg.click('.cta'); await pg.waitForTimeout(600); await settle()
  const go = (h: string) => pg.evaluate((x: string) => { history.pushState({ ov: 1 }, '', x); dispatchEvent(new HashChangeEvent('hashchange')) }, h)

  // coasting velocity: fling, open the gallery mid-coast, close → bike must be at rest
  await pg.evaluate(`(() => { const c = document.querySelector('canvas'); for (let i = 0; i < 4; i++) c.dispatchEvent(new WheelEvent('wheel', { deltaY: 300, bubbles: true, cancelable: true })) })()`)
  await pg.waitForTimeout(250); const v0 = await pg.evaluate(() => (window as unknown as { __journey: { velocity: number } }).__journey.velocity)
  await go('#works'); await pg.waitForTimeout(300); await pg.keyboard.press('Escape'); await pg.waitForTimeout(200)
  ok(v0 > 0, `(the bike was coasting when the gallery opened: v=${v0.toFixed(4)})`)
  await still('no coasting after closing')

  // momentum wheel stream that was scrolling the gallery, still running when it closes
  await go('#works'); await pg.waitForTimeout(300); const m0 = await j()
  const s = await pg.evaluate(`${STREAM}({ sel: '.works', ms: 900, every: 20, closeAt: 250, dy: 40 })`) as { gaps: number; closedAt: number }
  ok(s.gaps < WHEEL_STREAM_GAP && s.closedAt > 0, `(stream timing valid: max gap ${s.gaps.toFixed(0)} ms, closed at ${s.closedAt.toFixed(0)} ms)`)
  ok((await dialogs()) === 0, '(gallery closed mid-stream)')
  const m1 = await settle()
  ok(Math.abs(m1 - m0) < 1e-6, `rest of the momentum stream after closing is dropped (${m0.toFixed(5)} → ${m1.toFixed(5)})`)
  await pg.waitForTimeout(WHEEL_STREAM_GAP + 100)
  const w0 = await j(); await pg.evaluate(`${STREAM}({ sel: 'canvas', ms: 200, every: 20, closeAt: -1, dy: 60 })`); const w1 = await settle()
  ok(w1 - w0 > 1e-4, `a new wheel gesture after a pause rides again (+${(w1 - w0).toFixed(4)})`)

  // auto-repeating ↓ held across the close
  await go('#works'); await pg.waitForTimeout(300); await pg.focus('.works')
  await pg.keyboard.down('ArrowDown'); await pg.keyboard.press('Escape'); await pg.waitForTimeout(300)
  const k0 = await j(); for (let i = 0; i < 6; i++) { await pg.keyboard.down('ArrowDown'); await pg.waitForTimeout(50) } // repeat: true
  await pg.keyboard.up('ArrowDown'); const k1 = await settle()
  ok(Math.abs(k1 - k0) < 1e-6, `held ↓ from the gallery does not ride after closing (${k0.toFixed(5)} → ${k1.toFixed(5)})`)
  await pg.keyboard.press('ArrowDown'); const k2 = await settle()
  ok(k2 - k1 > 1e-4, `…a fresh ↓ rides (+${(k2 - k1).toFixed(4)})`)

  // finger already down on the gallery when it closes, then moves
  await go('#works'); await pg.waitForTimeout(300)
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 200, y: 250 }] })
  await pg.keyboard.press('Escape'); await pg.waitForTimeout(300)
  const t0 = await j()
  for (let i = 1; i <= 6; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 200, y: 250 - i * 25 }] })
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); const t1 = await settle()
  ok(Math.abs(t1 - t0) < 1e-6, `a finger that was down before closing does not ride / jump (${t0.toFixed(5)} → ${t1.toFixed(5)})`)

  // fast direction reversals on the ride: stays sane, nothing opens
  const r0 = await j()
  await pg.evaluate(`(async () => { const c = document.querySelector('canvas'); for (let i = 0; i < 24; i++) { c.dispatchEvent(new WheelEvent('wheel', { deltaY: i % 2 ? -200 : 200, bubbles: true, cancelable: true })); await new Promise((r) => setTimeout(r, 15)) } })()`)
  const r1 = await settle()
  ok(Number.isFinite(r1) && r1 >= 0 && Math.abs(r1 - r0) < 0.01, `±wheel ×24 → bike settles near where it was (${r0.toFixed(4)} → ${r1.toFixed(4)})`)
  ok((await dialogs()) === 0 && (await hash()) === '', 'nothing opened by the mashing')
  ok(errs.length === 0, `no page errors ${errs.join(' | ')}`)
  await ctx.close()
})
done()
