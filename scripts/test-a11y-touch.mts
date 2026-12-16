/**
 * A11Y ② touch inside the gallery: the works / sections overlays and the menu scroll natively; the ride's touch input
 * (useInput) must not move the bike or block that scroll. A two-finger pinch is left to the browser (zoom) everywhere.
 *   npx tsx scripts/test-a11y-touch.mts            (PORT=5187 to use a running dev server)
 */
import { isOverlayTarget, OVERLAY_SELECTOR } from '../src/ui/a11y.ts'
import { ok, done, withBrowser, BASE } from './a11y-harness.mts'

// ---- pure: the guard useInput applies to wheel / touch / keys
const el = (hit: boolean) => ({ closest: (s: string) => (s === OVERLAY_SELECTOR && hit ? {} : null) })
ok(isOverlayTarget(el(true)), 'event inside works / sections / menu → overlay')
ok(!isOverlayTarget(el(false)), 'event on the 3D stage → ride')
ok(!isOverlayTarget(null) && !isOverlayTarget(globalThis) && !isOverlayTarget({}), 'null / window / non-element targets → ride (no throw)')

// ---- browser (mobile, real touch via CDP)
await withBrowser(async (b) => {
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 })
  const pg = await ctx.newPage(); const cdp = await ctx.newCDPSession(pg)
  const errs: string[] = []; pg.on('pageerror', (e: Error) => errs.push(e.message))
  const swipe = async (x: number, y0: number, y1: number, n = 8) => {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y: y0 }] })
    for (let i = 1; i <= n; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y0 + ((y1 - y0) * i) / n }] })
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  }
  const J = () => pg.evaluate(() => (window as unknown as { __journey: { current: number } }).__journey.current)
  const settle = async () => { // wait for the bike to stop (coast / flick feed)
    let a = await J(); for (let i = 0; i < 40; i++) { await pg.waitForTimeout(250); const c = await J(); if (Math.abs(c - a) < 1e-6) return c; a = c } return a
  }
  await pg.goto(BASE + '?debug'); await pg.waitForSelector('.cta'); await pg.waitForTimeout(800)
  await pg.tap('.cta'); await pg.waitForTimeout(800)
  const r0 = await settle(); await swipe(200, 600, 300); const r1 = await settle()
  ok(r1 - r0 > 1e-3, `ride: swipe up moves the bike (+${(r1 - r0).toFixed(4)})`)

  for (const [label, hash] of [['works detail', '#works-sample-1'], ['works list', '#works'], ['about', '#about']] as const) {
    await pg.evaluate((h: string) => { location.hash = h }, hash); await pg.waitForTimeout(500)
    const before = await pg.evaluate(() => document.querySelector('.works')!.scrollTop), j0 = await J()
    await swipe(200, 700, 250); await pg.waitForTimeout(700)
    const after = await pg.evaluate(() => { const w = document.querySelector('.works')!; return [w.scrollTop, w.scrollHeight - w.clientHeight] })
    const j1 = await settle()
    ok(after[0] > before || after[1] <= 0, `${label}: swipe scrolls the overlay (${before} → ${after[0]} of ${after[1]})`)
    ok(Math.abs(j1 - j0) < 1e-6, `${label}: bike does not move (${j0.toFixed(4)} → ${j1.toFixed(4)})`)
  }
  await pg.evaluate(() => { location.hash = '' }); await pg.waitForTimeout(500)

  await pg.tap('.burger'); await pg.waitForTimeout(400)
  const m0 = await J(); await swipe(200, 800, 450); await pg.waitForTimeout(600)
  const m = await pg.evaluate(() => { const e = document.querySelector('.menu')!; return [e.scrollTop, e.scrollHeight - e.clientHeight] })
  ok(m[0] > 0 || m[1] <= 0, `menu: swipe scrolls the menu (${m[0]} of ${m[1]})`)
  ok(Math.abs((await settle()) - m0) < 1e-6, 'menu: bike does not move')
  await pg.tap('.burger'); await pg.waitForTimeout(400)

  const c0 = await settle(); await swipe(200, 600, 300); const c1 = await settle()
  ok(c1 - c0 > 1e-3, `after closing: ride swipe works again (+${(c1 - c0).toFixed(4)})`)

  // two-finger pinch on the stage: not preventDefault-ed (browser may zoom), no ride movement
  const p0 = await settle()
  // (a string, not a function: tsx would wrap the inner helpers in a `__name` call that doesn't exist in the page)
  const pinch = await pg.evaluate(`(() => {
    const t = document.querySelector('canvas')
    const mk = (id, x, y) => new Touch({ identifier: id, target: t, clientX: x, clientY: y })
    const fire = (type, touches) => { const e = new TouchEvent(type, { touches, targetTouches: touches, changedTouches: touches, cancelable: true, bubbles: true }); t.dispatchEvent(e); return e.defaultPrevented }
    fire('touchstart', [mk(1, 150, 500)])
    const prevented = [fire('touchstart', [mk(1, 150, 500), mk(2, 250, 400)])]
    for (let i = 1; i <= 6; i++) prevented.push(fire('touchmove', [mk(1, 150 - i * 10, 500 + i * 10), mk(2, 250 + i * 10, 400 - i * 10)]))
    fire('touchend', [])
    return prevented.some(Boolean)
  })()`)
  ok(!pinch, 'pinch on the stage is not blocked by the ride (browser zoom allowed)')
  ok(Math.abs((await settle()) - p0) < 1e-6, 'pinch does not move the bike')
  ok(errs.length === 0, `no page errors ${errs.join(' | ')}`)
  await ctx.close()
})
done()
