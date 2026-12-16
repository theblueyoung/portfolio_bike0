/**
 * RESIZE ② browser Back / Forward regression for the works gallery:
 * - detail → Back → list: the list is where you left it (same card at the same place), focus on the card you opened
 * - after stepping ← / → in the detail, Back lands on (and focuses) the card you ended on
 * - Forward → the detail again, announced (dialog focused)
 * - Back out of the list → closed; nothing left over: reopening starts fresh (All filter, top of the list, dialog
 *   focused — not an old card), the ride didn't move, and the same holds for detail → list → ✕
 *   npx tsx scripts/test-history.mts               (PORT=5187 to use a running dev server)
 */
import { ok, done, withBrowser, BASE, activeDesc } from './a11y-harness.mts'

await withBrowser(async (b) => {
  const ctx = await b.newContext({ viewport: { width: 390, height: 640 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 })
  const pg = await ctx.newPage(); const errs: string[] = []; pg.on('pageerror', (e: Error) => errs.push(e.message))
  const act = () => pg.evaluate(activeDesc)
  const hash = () => pg.evaluate(() => location.hash)
  const back = async () => { await pg.goBack(); await pg.waitForTimeout(450) }
  const fwd = async () => { await pg.goForward(); await pg.waitForTimeout(450) }
  const cardTop = (n: number) => pg.evaluate((i: number) => {
    const c = document.querySelector(`.card:nth-of-type(${i})`), w = document.querySelector('.works')
    return c && w ? c.getBoundingClientRect().top - w.getBoundingClientRect().top : null
  }, n)
  const state = () => pg.evaluate(() => ({
    chip: document.querySelector('.chip.on')?.textContent, top: document.querySelector('.works')?.scrollTop, cards: document.querySelectorAll('.card').length,
  }))
  await pg.goto(BASE + '?debug'); await pg.waitForSelector('.intro .link'); await pg.waitForTimeout(600)
  await pg.tap('.cta'); await pg.waitForTimeout(500)
  const j0 = await pg.evaluate('window.__journey.current') as number
  const openWorks = () => pg.evaluate(() => { history.pushState({ ov: 1 }, '', '#works'); dispatchEvent(new HashChangeEvent('hashchange')) })

  // ---- list position + focus through detail → Back
  await openWorks(); await pg.waitForTimeout(400)
  await pg.evaluate(() => { const w = document.querySelector('.works')!; w.scrollTop = 420 }); await pg.waitForTimeout(200)
  const top0 = await pg.evaluate(() => document.querySelector('.works')!.scrollTop), c3 = await cardTop(3)
  // tap where the card shows (pg.tap would first scroll the whole card into view and move the list itself)
  const box = await pg.evaluate(() => { const r = document.querySelector('.card:nth-of-type(3)')!.getBoundingClientRect(); return [r.left + r.width / 2, r.top + 40] })
  await pg.touchscreen.tap(box[0], box[1]); await pg.waitForTimeout(400)
  ok((await hash()) === '#works-sample-3', 'card → detail')
  await back()
  ok((await hash()) === '#works', 'Back → list')
  ok((await act()).includes('Sample Project Three'), `Back → focus on the card you opened (${await act()})`)
  const top1 = await pg.evaluate(() => document.querySelector('.works')!.scrollTop), c3b = await cardTop(3)
  ok(Math.abs(top1 - top0) < 4 && c3 !== null && c3b !== null && Math.abs(c3b - c3) < 4, `Back → the list is where you left it (scrollTop ${top0} → ${top1}, card 3 at ${c3?.toFixed(0)} → ${c3b?.toFixed(0)} px)`)

  // ---- Forward → detail again
  await fwd()
  ok((await hash()) === '#works-sample-3' && (await act()).startsWith('div.works'), 'Forward → the detail again, dialog focused')
  ok((await pg.evaluate(() => document.querySelector('.works')!.scrollTop)) === 0, 'Forward → detail starts at its top')

  // ---- step ← in the detail, then Back
  await pg.keyboard.press('ArrowLeft'); await pg.waitForTimeout(250)
  ok((await hash()) === '#works-sample-2', '← in the detail → previous project')
  await back()
  ok((await hash()) === '#works' && (await act()).includes('Sample Project Two'), `Back after stepping → list, focus on the card you ended on (${await act()})`)
  const c2 = await cardTop(2), h = await pg.evaluate(() => document.querySelector('.works')!.clientHeight)
  ok(c2 !== null && c2 >= -1 && c2 < h, `…and that card is on screen (top ${c2?.toFixed(0)} px of ${h})`)

  // ---- filter while open, detail → Back keeps it
  await pg.tap('.chip:nth-of-type(2)'); await pg.waitForTimeout(200)
  const filtered = (await state()).cards
  await pg.tap('.card'); await pg.waitForTimeout(350); await back()
  ok((await state()).cards === filtered, `Back → the filter you picked is kept while the gallery is open (${filtered} card)`)

  // ---- Back out of the list → closed, then reopen fresh
  await back()
  ok((await hash()) === '' && (await pg.evaluate(() => document.querySelectorAll('[role="dialog"]').length)) === 0, 'Back from the list → gallery closed')
  ok(Math.abs((await pg.evaluate('window.__journey.current') as number) - j0) < 1e-6, 'the ride did not move while browsing the gallery')
  await openWorks(); await pg.waitForTimeout(400)
  const s1 = await state()
  ok(s1.chip === 'All' && s1.top === 0, `reopen after Back → fresh list (filter "${s1.chip}", scrollTop ${s1.top})`)
  ok((await act()).startsWith('div.works'), `reopen → the dialog is focused, not an old card (${await act()})`)

  // ---- detail → list (Back button) → ✕, then reopen fresh
  await pg.tap('.chip:nth-of-type(3)'); await pg.waitForTimeout(200)
  await pg.tap('.card'); await pg.waitForTimeout(350)
  await pg.tap('.works-top .ghost:first-child'); await pg.waitForTimeout(450)
  ok((await hash()) === '#works', 'detail → "All works" → list')
  await pg.evaluate(() => { document.querySelector('.works')!.scrollTop = 200 })
  await pg.tap('.works-top .ghost:last-child'); await pg.waitForTimeout(450)
  ok((await hash()) === '', '✕ → closed')
  await openWorks(); await pg.waitForTimeout(400)
  const s2 = await state()
  ok(s2.chip === 'All' && s2.top === 0, `reopen after detail → list → ✕ → fresh list (filter "${s2.chip}", scrollTop ${s2.top})`)
  ok((await act()).startsWith('div.works'), 'reopen → dialog focused')
  ok(Math.abs((await pg.evaluate('window.__journey.current') as number) - j0) < 1e-6, 'the ride still has not moved')
  ok(errs.length === 0, `no page errors ${errs.join(' | ')}`)
  await ctx.close()
})
done()
