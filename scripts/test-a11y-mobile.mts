/**
 * A11Y ③ mobile: touch targets ≥ 44 × 44 px, visible keyboard focus, accessible names / alt text, Reduced Motion and
 * pinch-zoom, at 360 / 390 px in EN and KO, across intro / ride / last chapter / menu / works list / detail / sections.
 * Exception (documented in styles.css): progress dots are 24 × 44 — chapters sit 25 px apart at 360 px; the menu offers
 * the same jumps with full-size targets.
 *   npx tsx scripts/test-a11y-mobile.mts           (PORT=5187 to use a running dev server)
 */
import { readFileSync } from 'node:fs'
import { ok, done, withBrowser, BASE } from './a11y-harness.mts'

// ---- static
const html = readFileSync('index.html', 'utf8'), vp = /name="viewport" content="([^"]+)"/.exec(html)?.[1] ?? ''
ok(!!vp && !/user-scalable\s*=\s*(no|0)/.test(vp) && !/maximum-scale\s*=\s*[0-4](\.\d+)?\b/.test(vp), `zoom allowed by the viewport meta (${vp})`)
const css = readFileSync('src/styles.css', 'utf8')
ok(/@media \(prefers-reduced-motion: reduce\)/.test(css), 'Reduced Motion CSS rule present')
const en = JSON.parse(readFileSync('src/locales/en/ui.json', 'utf8')), ko = JSON.parse(readFileSync('src/locales/ko/ui.json', 'utf8'))
ok(['coverAlt', 'galleryAlt', 'newTab'].every((k) => en[k] && ko[k]), 'alt / "opens in a new tab" strings exist in EN and KO')

// in-page audit (a string: tsx would add `__name` helpers that don't exist in the page)
const AUDIT = `(() => {
  const out = { small: [], noname: [], noalt: [], newtab: [], overflow: false }
  const dlg = document.querySelector('[role="dialog"]'), menu = document.querySelector('.menu-scrim')
  const top = (el) => { const r = el.getBoundingClientRect(); const x = Math.min(innerWidth - 1, Math.max(0, r.left + r.width / 2)), y = Math.min(innerHeight - 1, Math.max(0, r.top + r.height / 2)); const h = document.elementFromPoint(x, y); return h && (h === el || el.contains(h) || h.contains(el)) }
  for (const el of document.querySelectorAll('button, a[href], [role="button"], video[controls]')) {
    const r = el.getBoundingClientRect(), cs = getComputedStyle(el)
    if (!r.width || !r.height || cs.visibility === 'hidden' || cs.display === 'none') continue
    const inLayer = (dlg && dlg.contains(el)) || (menu && menu.contains(el))
    if ((dlg || menu) && !inLayer && !el.closest('.lang')) continue            // covered by the overlay
    if (!inLayer && (r.bottom < 0 || r.top > innerHeight || !top(el))) continue // off screen / underneath something
    const dot = el.classList.contains('dot')
    const minW = dot ? 24 : 44
    const id = el.tagName.toLowerCase() + '.' + [...el.classList].join('.') + ' "' + (el.getAttribute('aria-label') || el.textContent || '').trim().slice(0, 18) + '"'
    if (r.width < minW - 0.5 || r.height < 43.5) out.small.push(id + ' ' + Math.round(r.width) + 'x' + Math.round(r.height))
    if (!(el.getAttribute('aria-label') || el.textContent || '').trim()) out.noname.push(id)
    if (el.matches('a[target="_blank"]') && !el.querySelector('.sr')) out.newtab.push(id)
  }
  for (const img of document.querySelectorAll('[role="dialog"] img')) if (!img.closest('.card') && !img.alt.trim()) out.noalt.push(img.getAttribute('src'))
  out.overflow = !!dlg && dlg.scrollWidth > dlg.clientWidth + 1
  return out
})()`
const RING = `(() => { const a = document.activeElement; if (!a || a === document.body) return 'body'; if (a.matches('[role="dialog"]')) return 'dialog'; const cs = getComputedStyle(a); return cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) >= 2 ? 'ok' : 'none:' + a.tagName + '.' + a.className })()`

await withBrowser(async (b) => {
  for (const width of [360, 390]) for (const lang of ['en', 'ko']) {
    const ctx = await b.newContext({ viewport: { width, height: 780 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 })
    await ctx.addInitScript((l: string) => localStorage.setItem('lang', l), lang)
    const pg = await ctx.newPage(); const errs: string[] = []; pg.on('pageerror', (e: Error) => errs.push(e.message))
    const tag = `${width}px ${lang.toUpperCase()}`
    const audit = async (state: string) => {
      const r = await pg.evaluate(AUDIT)
      ok(r.small.length === 0, `${tag} ${state}: touch targets ≥ 44 px ${r.small.join(' | ')}`)
      ok(r.noname.length === 0, `${tag} ${state}: every control has a name ${r.noname.join(' | ')}`)
      if (r.noalt.length || r.newtab.length) ok(false, `${tag} ${state}: alt text ${r.noalt.join(',')} / new-tab note ${r.newtab.join(',')}`)
      if (r.overflow) ok(false, `${tag} ${state}: overlay scrolls sideways`)
      const rings: string[] = []
      for (let i = 0; i < 6; i++) { await pg.keyboard.press('Tab'); rings.push(await pg.evaluate(RING)) }
      const bad = rings.filter((x) => x.startsWith('none'))
      ok(bad.length === 0, `${tag} ${state}: visible keyboard focus ${bad.join(' ')}`)
    }
    const hash = async (h: string) => { await pg.evaluate((x: string) => { location.hash = x }, h); await pg.waitForTimeout(450) }
    await pg.goto(BASE + '?debug'); await pg.waitForSelector('.cta'); await pg.waitForTimeout(800)
    ok((await pg.evaluate(() => document.documentElement.lang)).startsWith(lang), `${tag}: <html lang> = ${lang}`)
    await audit('intro')
    await pg.tap('.cta'); await pg.waitForTimeout(900); await audit('ride')
    await pg.tap('.burger'); await pg.waitForTimeout(400); await audit('menu'); await pg.tap('.burger'); await pg.waitForTimeout(400)
    await pg.tap('.hud-actions .ghost'); await pg.waitForSelector('.portfolio-nav', { timeout: 60000 }); await pg.waitForTimeout(400)
    await audit('last chapter')
    await hash('#works'); await audit('works list')
    await hash('#works-sample-1'); await audit('works detail')
    await pg.evaluate(() => document.querySelector('.works')!.scrollTo(0, 1e5)); await pg.waitForTimeout(200); await audit('works detail (bottom)')
    await hash('#about'); await audit('about')
    await hash('#contact'); await audit('contact')
    await hash('')
    const ta = await pg.evaluate(() => getComputedStyle(document.body).touchAction)
    ok(ta.includes('pinch-zoom') || ta === 'auto', `${tag}: pinch-zoom allowed on the page (touch-action: ${ta})`)
    await hash('#works-sample-1')
    const wa = await pg.evaluate(() => getComputedStyle(document.querySelector('.works')!).touchAction)
    ok(wa.includes('pinch-zoom') || wa === 'auto', `${tag}: pinch-zoom allowed in the gallery (touch-action: ${wa})`)
    ok(errs.length === 0, `${tag}: no page errors ${errs.join(' | ')}`)
    await ctx.close()
  }
  // Reduced Motion: overlays and chrome don't animate
  const ctx = await b.newContext({ viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true, reducedMotion: 'reduce' })
  const pg = await ctx.newPage(); await pg.goto(BASE + '?debug'); await pg.waitForSelector('.cta'); await pg.waitForTimeout(800)
  await pg.tap('.cta'); await pg.waitForTimeout(500); await pg.evaluate(() => { location.hash = '#works' }); await pg.waitForTimeout(100)
  const running = await pg.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running').length)
  ok(running === 0, `Reduced Motion: no running CSS animations with the gallery open (${running})`)
  await ctx.close()
})
done()
