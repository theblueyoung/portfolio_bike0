/**
 * RETURN ② back/forward cache: leave for another page, come back with Back (pageshow persisted = true).
 * - state carries on: progress, chapter, started, language, open overlay
 * - time carries on: the first frames back don't leap (progress, camera, water)
 * - no listener is attached twice: live registrations per target / type are the same as before leaving, and one input
 *   still moves the ride exactly as much as one input did before (wheel, ↓ key, touch drag)
 *   npx tsx scripts/test-return-bfcache.mts        (PORT=5187 to use a running dev server)
 * Needs full Chromium (channel 'chromium') with Playwright's --disable-back-forward-cache removed; if the page is still
 * not restored from the cache the browser part reports SKIP (it can't test anything then).
 */
import { MAX_STEP } from '../src/scene/animClock.ts'
import { ok, done, withBrowser, BASE } from './a11y-harness.mts'

const AWAY = Number(process.env.AWAY || 3000)
// live listener registrations on window / document, by type (installed before the app runs)
const COUNT = `(() => {
  const live = new Map(); window.__listeners = () => { const o = {}; for (const [k, s] of live) if (s.size) o[k] = s.size; return o }
  const key = (t, type) => (t === window ? 'window:' + type : t === document ? 'document:' + type : null)
  const add = EventTarget.prototype.addEventListener, rem = EventTarget.prototype.removeEventListener
  EventTarget.prototype.addEventListener = function (type, fn, opt) { const k = key(this, type); if (k && fn) { if (!live.has(k)) live.set(k, new Set()); live.get(k).add(fn.__lid || (fn.__lid = Math.random()) ) } return add.call(this, type, fn, opt) }
  EventTarget.prototype.removeEventListener = function (type, fn, opt) { const k = key(this, type); if (k && fn && live.has(k)) live.get(k).delete(fn.__lid); return rem.call(this, type, fn, opt) }
  window.__shows = []; window.addEventListener('pageshow', (e) => window.__shows.push(e.persisted))
})()`
// one input of each kind → how much it added to the ride's impulse, read synchronously (before a frame consumes it)
const ONE = `(() => {
  const j = window.__journey, c = document.querySelector('canvas'), out = {}
  let a = j.impulse; c.dispatchEvent(new WheelEvent('wheel', { deltaY: 100, bubbles: true, cancelable: true })); out.wheel = j.impulse - a
  a = j.impulse; c.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true })); out.key = j.impulse - a
  const T = (id, y) => new Touch({ identifier: id, target: c, clientX: 100, clientY: y })
  c.dispatchEvent(new TouchEvent('touchstart', { touches: [T(1, 200)], changedTouches: [T(1, 200)], bubbles: true, cancelable: true }))
  a = j.impulse; c.dispatchEvent(new TouchEvent('touchmove', { touches: [T(1, 150)], changedTouches: [T(1, 150)], bubbles: true, cancelable: true })); out.touch = j.impulse - a
  // release slowly (no flick boost): last sample far in the past
  return out
})()`
const LOG = `(() => { window.__log = []; const u = []; window.__scene.traverse((o) => { const m = o.material; if (m && m.uniforms && m.uniforms.uTime) u.push(m.uniforms.uTime) })
  const f = (t) => { const c = window.__cam.position; window.__log.push([t, window.__journey.current, c.x, c.y, c.z, u.length ? u[0].value : NaN]); if (window.__log.length < 400) requestAnimationFrame(f) }
  requestAnimationFrame(f) })()`
type Row = number[]
const steps = (log: Row[], from: number, to: number, f: (a: Row, b: Row) => number) => { let m = 0; for (let i = Math.max(1, from); i < Math.min(to, log.length); i++) m = Math.max(m, f(log[i - 1], log[i])); return m }
const camStep = (a: Row, b: Row) => Math.hypot(b[2] - a[2], b[3] - a[3], b[4] - a[4])

await withBrowser(async (b) => {
  const ctx = await b.newContext({ viewport: { width: 480, height: 320 } })
  await ctx.addInitScript(COUNT)
  const pg = await ctx.newPage(); const errs: string[] = []; pg.on('pageerror', (e: Error) => errs.push(e.message))
  await pg.goto(BASE + '?debug'); await pg.waitForSelector('.cta'); await pg.waitForTimeout(1200)
  await pg.click('.cta'); await pg.waitForTimeout(2500)
  await pg.click('.lang button:nth-child(2)'); await pg.waitForTimeout(300) // KO, to see it survive
  await pg.evaluate(() => { const c = document.querySelector('canvas')!; for (let i = 0; i < 4; i++) c.dispatchEvent(new WheelEvent('wheel', { deltaY: 300, bubbles: true, cancelable: true })) })
  await pg.waitForTimeout(1500)
  const one0 = await pg.evaluate(ONE) as Record<string, number>
  await pg.evaluate(() => { const c = document.querySelector('canvas')!; c.dispatchEvent(new TouchEvent('touchend', { touches: [], changedTouches: [], bubbles: true })) })
  await pg.waitForTimeout(2500) // let those inputs play out
  const snap = () => pg.evaluate(() => ({ p: (window as unknown as { __journey: { current: number } }).__journey.current, lang: document.documentElement.lang, started: !document.querySelector('.intro'), chapter: document.querySelector('.hud-chapter .eyebrow')?.textContent, hash: location.hash }))
  const L0 = await pg.evaluate('window.__listeners()') as Record<string, number>, s0 = await snap()
  // moving when we leave, to see time carry on
  await pg.evaluate(() => { const c = document.querySelector('canvas')!; for (let i = 0; i < 3; i++) c.dispatchEvent(new WheelEvent('wheel', { deltaY: 300, bubbles: true, cancelable: true })) })
  await pg.waitForTimeout(300); await pg.evaluate(LOG); await pg.waitForTimeout(800)
  const before = await pg.evaluate('window.__log.length') as number

  await pg.goto(BASE + 'elsewhere.txt'); await pg.waitForTimeout(AWAY)
  await pg.goBack({ waitUntil: 'commit' }); await pg.waitForTimeout(2500)
  const shows = await pg.evaluate('window.__shows') as boolean[] | undefined
  if (!shows || !shows.includes(true)) { console.log('SKIP  browser part: this browser did not restore the page from the back/forward cache'); return }
  ok(true, `restored from the back/forward cache (pageshow persisted: ${JSON.stringify(shows)})`)

  // time
  const log = await pg.evaluate('window.__log') as Row[]
  let at = before; for (let i = before; i < log.length; i++) if (log[i][0] - log[i - 1][0] > log[at][0] - log[at - 1][0]) at = i
  ok(log[at][0] - log[at - 1][0] >= AWAY * 0.8, `(first frame back saw ${Math.round(log[at][0] - log[at - 1][0])} ms)`)
  const pb = steps(log, 1, at - 2, (a, c) => Math.abs(c[1] - a[1])), pj = steps(log, at - 2, at + 3, (a, c) => Math.abs(c[1] - a[1]))
  ok(pj <= pb * 1.2 + 1e-6, `progress does not leap on return (${pj.toFixed(5)} vs ${pb.toFixed(5)} per frame)`)
  const cb = steps(log, 1, at - 2, camStep), cj = steps(log, at - 2, at + 3, camStep)
  ok(cj <= cb * 1.5 + 0.01, `camera does not snap (${cj.toFixed(3)} vs ${cb.toFixed(3)})`)
  const wj = steps(log, 1, log.length, (a, c) => c[5] - a[5])
  ok(Number.isFinite(wj) && wj <= MAX_STEP + 1e-6, `water does not jump (${wj.toFixed(3)} s)`)

  // state
  await pg.waitForTimeout(2500)
  const s1 = await snap()
  ok(s1.lang === s0.lang && s1.started === s0.started && s1.hash === s0.hash, `state kept (lang ${s1.lang}, started ${s1.started}, hash "${s1.hash}")`)
  ok(s1.p >= s0.p && s1.chapter !== undefined, `progress carried on from where it was (${s0.p.toFixed(4)} → ${s1.p.toFixed(4)})`)

  // listeners: same registrations, one input = one move
  const L1 = await pg.evaluate('window.__listeners()') as Record<string, number>
  const types = ['wheel', 'touchstart', 'touchmove', 'touchend', 'keydown', 'resize', 'popstate', 'hashchange']
  for (const t of types) {
    const k = 'window:' + t
    ok((L1[k] ?? 0) === (L0[k] ?? 0), `${t}: ${L1[k] ?? 0} listener(s) after returning, ${L0[k] ?? 0} before`)
  }
  const one1 = await pg.evaluate(ONE) as Record<string, number>
  for (const k of ['wheel', 'key', 'touch']) ok(one0[k] > 0 && Math.abs(one1[k] - one0[k]) < 1e-9, `one ${k} input moves the ride once (${one1[k].toExponential(3)} vs ${one0[k].toExponential(3)} before)`)

  // an overlay open while leaving comes back open, and closes normally
  await pg.evaluate(() => { history.pushState({ ov: 1 }, '', '#works'); dispatchEvent(new HashChangeEvent('hashchange')) }); await pg.waitForTimeout(400)
  await pg.goto(BASE + 'elsewhere.txt'); await pg.waitForTimeout(800); await pg.goBack({ waitUntil: 'commit' }); await pg.waitForTimeout(1500)
  ok((await pg.evaluate(() => location.hash)) === '#works' && (await pg.evaluate(() => document.querySelectorAll('[role="dialog"]').length)) === 1, 'gallery open when leaving → open after returning (once)')
  await pg.keyboard.press('Escape'); await pg.waitForTimeout(500)
  ok((await pg.evaluate(() => location.hash)) === '' && (await pg.evaluate(() => document.querySelectorAll('[role="dialog"]').length)) === 0, '…and Esc closes it')
  ok(errs.length === 0, `no page errors ${errs.join(' | ')}`)
  await ctx.close()
}, { channel: 'chromium', ignoreDefaultArgs: ['--disable-back-forward-cache'], args: ['--enable-features=BackForwardCache'] })
done()
