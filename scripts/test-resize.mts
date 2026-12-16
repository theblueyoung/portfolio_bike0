/**
 * RESIZE ① mobile rotation (portrait ↔ landscape: resize + orientationchange) regression:
 * - works list: the focused card keeps focus and stays in view at about the same place; filter kept
 * - works detail: same project, the block being read stays at the top (also through a portrait layout that fits
 *   without scrolling), focus kept
 * - works list scrolled without focus: the card at the top stays at the top
 * - menu: stays open, focus kept
 * - ride: progress unchanged and the camera doesn't jump (position follows the bike, no snap)
 *   npx tsx scripts/test-resize.mts                (PORT=5187 to use a running dev server)
 */
import { anchoredScrollTop } from '../src/hooks/useScrollAnchor.ts'
import { ok, done, withBrowser, BASE, activeDesc } from './a11y-harness.mts'

// ---- pure: anchoredScrollTop(scrollTop, anchorTop, anchorHeight, viewTop, viewHeight, offset, maxScroll)
ok(anchoredScrollTop(100, 300, 50, 0, 400, 120, 1000) === 280, 'anchor goes back to its offset')
ok(anchoredScrollTop(100, 300, 300, 0, 390, 200, 1000) === 310, 'shorter view: pulled up so the anchor shows whole')
ok(anchoredScrollTop(100, 300, 500, 0, 390, 200, 1000) === 400, 'anchor taller than the view: top-aligned')
ok(anchoredScrollTop(0, 900, 50, 0, 400, 0, 300) === 300 && anchoredScrollTop(500, -900, 50, 0, 400, 0, 300) === 0, 'clamped to the scroll range')

const P = { width: 390, height: 844 }, L = { width: 844, height: 390 }

await withBrowser(async (b) => {
  const ctx = await b.newContext({ viewport: P, hasTouch: true, isMobile: true, deviceScaleFactor: 1 })
  const pg = await ctx.newPage(); const errs: string[] = []; pg.on('pageerror', (e: Error) => errs.push(e.message))
  const act = () => pg.evaluate(activeDesc)
  const rotate = async (to: { width: number; height: number }) => {
    await pg.setViewportSize(to)
    await pg.evaluate(() => { window.dispatchEvent(new Event('orientationchange')) })
    await pg.waitForTimeout(700)
  }
  // where an element sits in the overlay's viewport (0 = top edge, 1 = bottom edge); null if not visible
  const place = (sel: string) => pg.evaluate((s: string) => {
    const el = document.querySelector(s), w = document.querySelector('.works'); if (!el || !w) return null
    const r = el.getBoundingClientRect(), v = w.getBoundingClientRect()
    if (r.bottom < v.top || r.top > v.bottom) return null
    return (r.top + r.height / 2 - v.top) / v.height
  }, sel)
  await pg.goto(BASE + '?debug'); await pg.waitForSelector('.intro .link'); await pg.waitForTimeout(600)

  // ---- works list
  await pg.tap('.intro .link'); await pg.waitForTimeout(400)
  await pg.focus('.card:nth-of-type(3)'); await pg.evaluate(() => document.querySelector('.card:nth-of-type(3)')!.scrollIntoView({ block: 'center' })); await pg.waitForTimeout(200)
  const p0 = await place('.card:nth-of-type(3)')
  for (const [name, to] of [['landscape', L], ['portrait', P]] as const) {
    await rotate(to)
    ok((await act()).includes('Sample Project Three'), `list → ${name}: focus stays on the card (${await act()})`)
    const p = await place('.card:nth-of-type(3)')
    ok(p !== null, `list → ${name}: the focused card is still on screen (at ${p === null ? 'off-screen' : (p * 100).toFixed(0) + ' %'})`)
    const whole = await pg.evaluate(() => { const r = document.activeElement!.getBoundingClientRect(), v = document.querySelector('.works')!.getBoundingClientRect(); return r.top >= v.top - 1 && (r.bottom <= v.bottom + 1 || r.top <= v.top + 1) })
    ok(whole, `list → ${name}: the focused card is shown whole (not cut off)`)
  }
  const p1 = await place('.card:nth-of-type(3)')
  ok(p0 !== null && p1 !== null && Math.abs(p1 - p0) < 0.2, `list, round trip: card back near where it was (${((p0 ?? 0) * 100).toFixed(0)} % → ${((p1 ?? 0) * 100).toFixed(0)} %)`)

  // ---- works detail: reading position = the block at the top of the view stays at the top of the view
  await pg.keyboard.press('Enter'); await pg.waitForTimeout(400)
  await rotate(L) // landscape first: the detail scrolls there (a short one fits a portrait screen)
  const hd = await pg.evaluate(() => location.hash)
  await pg.evaluate(() => { const w = document.querySelector('.works')!; w.scrollTop = (w.scrollHeight - w.clientHeight) * 0.6 }); await pg.waitForTimeout(250)
  const topBlock = () => pg.evaluate(() => {
    const w = document.querySelector('.works')!, v = w.getBoundingClientRect()
    const blocks = [...document.querySelectorAll('.detail > *, .gallery > *')].filter((e) => !e.classList.contains('gallery'))
    const i = blocks.findIndex((e) => { const r = e.getBoundingClientRect(); return r.bottom - v.top >= r.height / 2 })
    return { i, scrolled: w.scrollTop > 0 }
  })
  const t0 = await topBlock()
  ok(t0.scrolled && t0.i > 0, `(detail scrolled down to block #${t0.i})`)
  for (const [name, to] of [['portrait', P], ['landscape', L]] as const) {
    await rotate(to)
    ok((await pg.evaluate(() => location.hash)) === hd, `detail → ${name}: same project (${hd})`)
    const vis = await pg.evaluate((i: number) => {
      const w = document.querySelector('.works')!, v = w.getBoundingClientRect()
      const blocks = [...document.querySelectorAll('.detail > *, .gallery > *')].filter((e) => !e.classList.contains('gallery'))
      const r = blocks[i].getBoundingClientRect()
      const atEnd = w.scrollTop >= w.scrollHeight - w.clientHeight - 1 // can't scroll further: being in view is all it can do
      return r.bottom > v.top && (r.top < v.top + v.height * 0.5 || (atEnd && r.top < v.bottom))
    }, t0.i)
    ok(vis, `detail → ${name}: the block you were reading (#${t0.i}) is still at the top of the view (or in view, when the view can't scroll that far)`)
    ok((await act()).startsWith('div.works'), `detail → ${name}: focus stays in the dialog`)
  }
  await rotate(P)
  await pg.keyboard.press('Escape'); await pg.waitForTimeout(400)

  // ---- works list without a focused card (pointer user who scrolled): the card at the top stays at the top
  await pg.tap('.intro .link'); await pg.waitForTimeout(400)
  await pg.evaluate(() => { document.querySelector('.card:nth-of-type(2)')!.scrollIntoView({ block: 'start' }); (document.activeElement as HTMLElement)?.blur() }); await pg.waitForTimeout(250)
  const pos = () => pg.evaluate(() => {
    const c = document.querySelector('.card:nth-of-type(2)')!.getBoundingClientRect(), w = document.querySelector('.works')!, v = w.getBoundingClientRect()
    return { top: c.top - v.top, bottom: c.bottom - v.top, h: w.clientHeight, atEnd: w.scrollTop >= w.scrollHeight - w.clientHeight - 1 }
  })
  const q0 = await pos()
  for (const [name, to] of [['landscape', L], ['portrait', P]] as const) {
    await rotate(to)
    const q = await pos()
    // same place if it still fits; otherwise pulled up just enough to show it whole (or top-aligned if taller than the view)
    const want = Math.max(0, Math.min(q0.top, q.h - (q.bottom - q.top)))
    ok(Math.abs(q.top - want) < 24 || (q.atEnd && q.top <= want + 1), `list scrolled to card 2 → ${name}: card 2 where it was / fully in view (top ${q0.top.toFixed(0)} → ${q.top.toFixed(0)} px, expected ≈ ${want.toFixed(0)})`)
  }
  await pg.keyboard.press('Escape'); await pg.waitForTimeout(400)

  // ---- ride: progress + camera
  await pg.tap('.cta'); await pg.waitForTimeout(500)
  await pg.evaluate(() => { const c = document.querySelector('canvas')!; for (let i = 0; i < 4; i++) c.dispatchEvent(new WheelEvent('wheel', { deltaY: 300, bubbles: true, cancelable: true })) })
  let a = await pg.evaluate('window.__journey.current'), c: number
  for (let i = 0; i < 60; i++) { await pg.waitForTimeout(200); c = await pg.evaluate('window.__journey.current') as number; if (Math.abs(c - (a as number)) < 1e-7) break; a = c }
  const cam = () => pg.evaluate('[window.__journey.current, ...window.__cam.position.toArray(), window.__cam.fov, window.__cam.aspect]') as Promise<number[]>
  for (const [name, to] of [['landscape', L], ['portrait', P]] as const) {
    const before = await cam()
    // sample the camera every frame across the rotation: the largest frame-to-frame move must stay small
    await pg.evaluate(`(() => { window.__camLog = []; const f = () => { window.__camLog.push(window.__cam.position.toArray()); if (window.__camLog.length < 40) requestAnimationFrame(f) }; requestAnimationFrame(f) })()`)
    await rotate(to); await pg.waitForTimeout(1500)
    const after = await cam(), log = await pg.evaluate('window.__camLog') as number[][]
    let jump = 0; for (let i = 1; i < log.length; i++) jump = Math.max(jump, Math.hypot(log[i][0] - log[i - 1][0], log[i][1] - log[i - 1][1], log[i][2] - log[i - 1][2]))
    ok(Math.abs(after[0] - before[0]) < 1e-6, `ride → ${name}: progress unchanged (${before[0].toFixed(5)} → ${after[0].toFixed(5)})`)
    const moved = Math.hypot(after[1] - before[1], after[2] - before[2], after[3] - before[3])
    ok(moved < 0.6, `ride → ${name}: camera settles where it was (moved ${moved.toFixed(3)})`)
    ok(jump < 0.3, `ride → ${name}: no camera snap during the rotation (largest frame step ${jump.toFixed(3)})`)
    ok(Math.abs(after[5] - to.width / to.height) < 0.02, `ride → ${name}: aspect follows the screen (${after[5].toFixed(2)})`)
  }

  // ---- menu open across a rotation
  await pg.tap('.burger'); await pg.waitForTimeout(400); await pg.focus('#main-menu button:nth-of-type(1)')
  const m0 = await act()
  await rotate(L)
  ok((await pg.evaluate(() => !!document.querySelector('#main-menu'))) && (await act()) === m0, `menu → landscape: stays open, focus kept (${await act()})`)
  await rotate(P)
  ok((await pg.evaluate(() => !!document.querySelector('#main-menu'))) && (await act()) === m0, 'menu → portrait: stays open, focus kept')
  ok(errs.length === 0, `no page errors ${errs.join(' | ')}`)
  await ctx.close()
})
done()
