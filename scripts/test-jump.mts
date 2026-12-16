/**
 * PM-JUMP-L: long frames on chapter jumps / Skip / the Seoul → Sydney flight.
 *
 * A rAF logger in the page records, per frame: frame time, renderer.info.programs (shader programs compiled),
 * info.memory.textures / .geometries (GPU uploads) and resource requests (lazy JS chunks, GLB, images).
 * Each transition (menu jumps to every chapter in both directions, Skip, the flight window) is a segment; for each
 * segment the longest frame is printed with what happened in it, so a spike reads as compile / upload / chunk.
 *
 * Gate: no new shader program, texture upload, geometry upload or chunk/asset request during any transition once the
 * progressive warm-up has finished (scene/warmup.ts; interrupted warm-ups: test-warm-interrupt.mts). Frame times under SwiftShader (~100–300 ms per frame) can't show
 * the 100 ms target itself; the counts are what make a transition stall on a real GPU (5187: 720 ms / 605 ms).
 *
 *   npx tsx scripts/test-jump.mts            (PORT=5187 to use a running server)
 */
import { ok, done, withBrowser, BASE } from './a11y-harness.mts'

const LOGGER = `(() => {
  const w = window
  w.__log = []; w.__seg = 'load'
  let last = performance.now()
  const res = []
  new PerformanceObserver((l) => { for (const e of l.getEntries()) res.push({ at: e.startTime, name: e.name }) }).observe({ type: 'resource', buffered: true })
  w.__res = res
  let rend = 0, wrapped = null
  const lt = []; w.__lt = lt
  try { new PerformanceObserver((l) => { for (const e of l.getEntries()) lt.push({ at: e.startTime, d: e.duration }) }).observe({ type: 'longtask', buffered: true }) } catch {}
  const tick = (now) => {
    const gl = w.__gl, j = w.__journey
    if (gl && wrapped !== gl) { wrapped = gl; const r0 = gl.render.bind(gl); gl.render = (a, b) => { const t0 = performance.now(); r0(a, b); rend += performance.now() - t0 } }
    w.__log.push({ now, dt: now - last, seg: w.__seg, cur: j ? j.current : -1,
      prog: gl ? gl.info.programs.length : -1, tex: gl ? gl.info.memory.textures : -1, geo: gl ? gl.info.memory.geometries : -1, rend })
    rend = 0
    last = now
    requestAnimationFrame(tick)
  }
  requestAnimationFrame(tick)
})()`

type Row = { now: number; dt: number; seg: string; cur: number; prog: number; tex: number; geo: number; rend: number }

await withBrowser(async (browser) => {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } })
  await page.addInitScript(LOGGER)
  await page.goto(BASE + '?debug')
  await page.waitForFunction('!!window.__gl && !!window.__journey', null, { timeout: 60000 })
  await page.waitForSelector('.burger', { timeout: 60000 })
  await page.waitForFunction('!document.querySelector(".loading")', null, { timeout: 60000 }) // loading screen gone (start area warm)
  await page.waitForFunction('window.__warm && window.__warm.stats.done', null, { timeout: 120000, polling: 200 }) // rest of the journey warmed per frame (PM-WARM-R)
  await page.waitForTimeout(1000) // intro idles

  const settle = async () => {
    await page.waitForFunction('!window.__journey.fast', null, { timeout: 90000, polling: 200 })
    await page.waitForTimeout(1200)
  }
  const seg = (name: string) => page.evaluate(`window.__seg = ${JSON.stringify(name)}`)
  const menuJump = async (i: number) => {
    await page.evaluate(`document.querySelector('.burger').click()`)
    await page.waitForSelector('#main-menu')
    await page.evaluate(`document.querySelectorAll('#main-menu ol button')[${i}].click()`)
  }
  const plan: [string, () => Promise<void>][] = []
  for (const i of [1, 2, 3, 4, 5, 6, 7]) plan.push([`menu→${String(i + 1).padStart(2, '0')}`, () => menuJump(i)])
  plan.push(['skip→09', () => page.evaluate(`document.querySelector('.hud-actions .ghost').click()`)])
  plan.push(['menu→01 (reverse, full)', () => menuJump(0)])
  plan.push(['menu→08 (forward through flight)', () => menuJump(7)])
  plan.push(['menu→05 (reverse through flight)', () => menuJump(4)])

  await seg('idle')
  await page.waitForTimeout(1500)
  for (const [name, run] of plan) {
    await seg(name)
    await run()
    await settle()
  }
  await seg('end')
  const log: Row[] = await page.evaluate('window.__log')
  const res: { at: number; name: string }[] = await page.evaluate('window.__res')

  const idle = log.filter((r) => r.seg === 'idle').map((r) => r.dt).sort((a, b) => a - b)
  const med = idle[Math.floor(idle.length / 2)] ?? 0
  console.log(`idle frame median ${med.toFixed(0)} ms (SwiftShader)`)
  const load = log.filter((r) => r.seg === 'load' && r.prog >= 0)
  if (load.length) console.log(`after load: ${load.at(-1)!.prog} programs, ${load.at(-1)!.tex} textures, ${load.at(-1)!.geo} geometries`)

  for (const [name] of plan) {
    const rows = log.filter((r) => r.seg === name)
    if (rows.length < 2) { ok(false, `${name}: no frames logged`); continue }
    const i0 = log.indexOf(rows[0]), prev = log[i0 - 1] ?? rows[0], end = rows.at(-1)!
    const dP = end.prog - prev.prog, dT = end.tex - prev.tex, dG = end.geo - prev.geo
    const chunks = res.filter((e) => e.at >= rows[0].now - 50 && e.at <= end.now && /\.(js|glb|gltf|bin|png|jpe?g|webp|ktx2|hdr)(\?|$)/.test(e.name))
    const top = [...rows].sort((a, b) => b.dt - a.dt).slice(0, 3).map((r) => {
      const b = log[log.indexOf(r) - 1] ?? r
      const why = [r.prog > b.prog && `compile +${r.prog - b.prog}`, r.tex > b.tex && `texture +${r.tex - b.tex}`, r.geo > b.geo && `geometry +${r.geo - b.geo}`].filter(Boolean).join(', ')
      return `${r.dt.toFixed(0)} ms @p=${r.cur.toFixed(3)} [render ${r.rend.toFixed(0)} / other ${(r.dt - r.rend).toFixed(0)}${why ? '; ' + why : ''}]`
    })
    console.log(`  ${name.padEnd(34)} programs +${dP}, textures +${dT}, geometries +${dG}, requests ${chunks.length} · longest: ${top.join(' · ')}`)
    ok(dP === 0, `${name}: no shader compile during the transition (programs +${dP})`)
    ok(dT === 0 && dG === 0, `${name}: no GPU upload during the transition (textures +${dT}, geometries +${dG})`)
    ok(chunks.length === 0, `${name}: no chunk/asset request during the transition${chunks.length ? ' (' + chunks.map((c) => c.name.split('/').pop()).join(', ') + ')' : ''}`)
  }
})
done()
