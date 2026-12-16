/**
 * A11Y ① focus return: closing / leaving the works gallery (and the sections that link into it) puts keyboard focus back
 * on the control that opened it. Pure helper checks + a keyboard-only browser run.
 *   npx tsx scripts/test-a11y-focus.mts            (PORT=5187 to use a running dev server)
 */
import { openerFor, returnTarget } from '../src/ui/a11y.ts'
import { ok, done, withBrowser, BASE, activeDesc } from './a11y-harness.mts'

// ---- pure
const body = { isConnected: true }, btn = { isConnected: true }, gone = { isConnected: false }, burger = { isConnected: true }
ok(openerFor(btn, body, null) === btn, 'opener = focused element')
ok(openerFor(body, body, btn) === btn, 'overlay hand-off (About → Works): inherits the previous opener')
ok(openerFor(gone, body, btn) === btn, 'hand-off while the removed button is still activeElement (focus fixup pending)')
ok(openerFor(btn, body, null, burger) === burger, 'opened from a button inside another overlay → that overlay\'s opener')
ok(openerFor(btn, body, null, null) === null, '…which itself had none (deep link) → none')
ok(openerFor(null, body, null) === null, 'deep link: no opener')
ok(returnTarget(btn, body, burger) === btn, 'close → opener')
ok(returnTarget(gone, body, burger) === burger, 'opener removed (menu item) → menu button')
ok(returnTarget(null, body, burger) === burger && returnTarget(body, body, burger) === burger, 'no opener / body → menu button')

// ---- browser (keyboard only)
await withBrowser(async (b) => {
  const ctx = await b.newContext({ viewport: { width: 1280, height: 720 } })
  const pg = await ctx.newPage(); const errs: string[] = []; pg.on('pageerror', (e: Error) => errs.push(e.message))
  const act = () => pg.evaluate(activeDesc)
  const press = async (sel: string, key = 'Enter') => { await pg.focus(sel); await pg.keyboard.press(key); await pg.waitForTimeout(250) }
  const esc = async () => { await pg.keyboard.press('Escape'); await pg.waitForTimeout(300) }
  await pg.goto(BASE + '?debug'); await pg.waitForSelector('.intro .link'); await pg.waitForTimeout(800)

  await press('.intro .link'); ok((await act()).startsWith('div.works'), 'intro "Explore works" → dialog focused')
  await esc(); ok((await act()).startsWith('button.link'), 'Esc → back on "Explore works"')

  await pg.click('.cta'); await pg.waitForTimeout(800); await pg.click('.hud-actions .ghost')
  await pg.waitForSelector('.portfolio-nav', { timeout: 60000 }); await pg.waitForTimeout(400)
  const WORKS = '.portfolio-nav .ghost.on'
  await press(WORKS); await press('.card:nth-of-type(2)')
  ok((await pg.evaluate(() => location.hash)) === '#works-sample-2', 'card → detail')
  await press('.works-top .ghost:first-child'); ok((await act()).includes('Sample Project Two'), `detail "Back" → focus on the card it came from (${await act()})`)
  await press('.card:nth-of-type(2)'); await pg.goBack(); await pg.waitForTimeout(300)
  ok((await act()).includes('Sample Project Two'), 'browser Back from detail → same card')
  await press('.card:nth-of-type(1)'); await esc()
  ok((await act()).startsWith('button.ghost.on'), `Esc in detail → HUD "Selected Works" button (${await act()})`)
  await press(WORKS); await press('.works-top .ghost:last-child')
  ok((await act()).startsWith('button.ghost.on'), 'Close button → HUD "Selected Works" button')

  await press('.portfolio-nav .ghost:first-child'); await press('.section .links button')
  ok((await pg.evaluate(() => location.hash)) === '#works', 'About → "Selected Works →" link')
  await esc(); ok((await act()).includes('About'), `…Esc → back on the HUD "About" button that started it (${await act()})`)

  await press('.burger'); await press('.menu-links .ghost.on'); await esc()
  ok((await act()).startsWith('button.burger'), 'menu item (gone after closing) → menu button')
  await ctx.close()

  const c2 = await b.newContext({ viewport: { width: 1280, height: 720 } }); const p2 = await c2.newPage()
  await p2.goto(BASE + '?debug#works-sample-1'); await p2.waitForSelector('.works'); await p2.waitForTimeout(800)
  ok((await p2.evaluate(activeDesc)).startsWith('div.works'), 'deep link → dialog focused')
  await p2.keyboard.press('Escape'); await p2.waitForTimeout(300)
  ok((await p2.evaluate(activeDesc)).startsWith('button.burger'), 'deep link closed → menu button (never <body>)')
  await c2.close()
  ok(errs.length === 0, `no page errors ${errs.join(' | ')}`)
})
done()
