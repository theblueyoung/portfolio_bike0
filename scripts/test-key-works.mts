/**
 * KEY ① works gallery keyboard regression: ← / → previous / next (list: card focus, detail: project in place), Enter
 * opens, Esc closes with focus return, first / last boundaries (no wrap), history stays flat while stepping.
 *   npx tsx scripts/test-key-works.mts             (PORT=5187 to use a running dev server)
 */
import { stepIndex, ownsArrows } from '../src/ui/a11y.ts'
import { ok, done, withBrowser, BASE, activeDesc } from './a11y-harness.mts'

// ---- pure
ok(stepIndex(0, 1, 3) === 1 && stepIndex(1, -1, 3) === 0, 'step: next / previous')
ok(stepIndex(2, 1, 3) === 2 && stepIndex(0, -1, 3) === 0, 'step: bounded at last / first (no wrap)')
ok(stepIndex(-1, 1, 3) === 0 && stepIndex(-1, -1, 3) === 2, 'step: from nothing selected → first / last')
ok(stepIndex(0, 1, 0) === -1, 'step: empty list → none')
const tag = (hit: boolean) => ({ closest: () => (hit ? {} : null) })
ok(ownsArrows(tag(true)) && !ownsArrows(tag(false)) && !ownsArrows(null), 'arrows on video / inputs belong to them')

// ---- browser
await withBrowser(async (b) => {
  const ctx = await b.newContext({ viewport: { width: 1024, height: 640 } })
  const pg = await ctx.newPage(); const errs: string[] = []; pg.on('pageerror', (e: Error) => errs.push(e.message))
  const act = () => pg.evaluate(activeDesc)
  const hash = () => pg.evaluate(() => location.hash)
  const key = async (k: string) => { await pg.keyboard.press(k); await pg.waitForTimeout(200) }
  await pg.goto(BASE + '?debug'); await pg.waitForSelector('.intro .link'); await pg.waitForTimeout(600)
  const h0 = await pg.evaluate(() => history.length)

  await pg.focus('.intro .link'); await key('Enter')
  ok((await hash()) === '#works' && (await act()).startsWith('div.works'), 'Enter on "Explore works" opens the gallery')
  await key('ArrowRight'); ok((await act()).includes('Sample Project One'), '→ from the dialog: first card')
  await key('ArrowRight'); ok((await act()).includes('Sample Project Two'), '→ next card')
  await key('ArrowRight'); ok((await act()).includes('Sample Project Three'), '→ last card')
  await key('ArrowRight'); ok((await act()).includes('Sample Project Three'), '→ at the last card stays (no wrap)')
  await key('ArrowLeft'); await key('ArrowLeft'); ok((await act()).includes('Sample Project One'), '← back to the first card')
  await key('ArrowLeft'); ok((await act()).includes('Sample Project One'), '← at the first card stays (no wrap)')
  ok((await hash()) === '#works', 'stepping through cards does not open anything')

  await key('ArrowRight'); await key('Enter')
  ok((await hash()) === '#works-sample-2', 'Enter on a card opens its detail')
  const hd = await pg.evaluate(() => history.length)
  await key('ArrowRight'); ok((await hash()) === '#works-sample-3', 'detail → : next project')
  await key('ArrowRight'); ok((await hash()) === '#works-sample-3', 'detail → at the last project stays')
  await key('ArrowLeft'); await key('ArrowLeft'); ok((await hash()) === '#works-sample-1', 'detail ← ← : first project')
  await key('ArrowLeft'); ok((await hash()) === '#works-sample-1', 'detail ← at the first project stays')
  ok((await pg.evaluate(() => history.length)) === hd, 'stepping in the detail adds no history entries')
  ok((await act()).startsWith('div.works'), 'after stepping, focus is on the dialog (announced with the new title)')
  ok((await pg.evaluate(() => document.querySelector('.works')!.getAttribute('aria-label'))) === 'Sample Project One', 'dialog name follows the project')

  await pg.focus('.works-top .ghost:first-child'); await key('Enter')
  ok((await hash()) === '#works' && (await act()).includes('Sample Project One'), 'Back → list, focus on the card last viewed')

  // category filter: arrows walk only the cards shown
  await pg.click('.chip:nth-of-type(3)'); await pg.waitForTimeout(150)
  const shown = await pg.evaluate(() => document.querySelectorAll('.card').length)
  await pg.focus('.card'); await key('ArrowRight')
  ok(shown === 1 ? (await act()).startsWith('button.card') : true, `filtered (${shown} card): arrows stay within it`)
  await pg.focus('.chip'); await key('ArrowRight')
  ok((await act()).startsWith('button.chip'), 'arrows on a filter chip are left alone')
  await pg.click('.chip'); await pg.waitForTimeout(150)

  await pg.focus('.card:nth-of-type(3)'); await key('Enter'); await key('Escape')
  ok((await hash()) === '' && (await pg.evaluate(() => document.querySelectorAll('[role="dialog"]').length)) === 0, 'Esc in the detail closes the gallery')
  ok((await act()).startsWith('button.link'), `…and focus returns to "Explore works" (${await act()})`)
  ok((await pg.evaluate(() => history.length)) <= h0 + 2, `history did not pile up (${h0} → ${await pg.evaluate(() => history.length)})`)
  await key('Escape'); ok((await hash()) === '', 'a second Esc does nothing')
  ok(errs.length === 0, `no page errors ${errs.join(' | ')}`)
  await ctx.close()
})
done()
