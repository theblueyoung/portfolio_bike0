/**
 * PM-WARM-R ②: landmark GLBs that arrive AFTER the warm-up / loading screen (slow network, emulated with a delayed route).
 *
 * A. far: GLBs held back 8 s while the intro idles at the start. Checks: the loading screen does not wait for them;
 *    when they arrive, nothing is compiled / uploaded inside a normal frame (they are warmed in the warm-up's own pass
 *    first, then shown); afterwards jumps to their chapters (04 06 07 08) do no GPU work in the frame either.
 * B. near: the bike is already at chapter 04 (Itaewon shop GLB) when that GLB arrives. Checks: the placeholder stays
 *    until the GLB is warm, the GLB's first visible frame does no compile / upload, and it does show up.
 *   npx tsx scripts/test-warm-late-glb.mts
 */
import { ok, done, withBrowser, BASE } from './a11y-harness.mts'
import { MONITOR, sumWork, fmtWork, type Frame } from './warm-monitor.mts'

const route = (delay: number) => async (r: { continue: () => Promise<void> }) => { await new Promise((res) => setTimeout(res, delay)); await r.continue() }
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const frames = async (page: any): Promise<Frame[]> => page.evaluate('window.__mon.frames')
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const jump = async (page: any, i: number) => {
  await page.evaluate(`document.querySelector('.burger').click()`); await page.waitForSelector('#main-menu')
  await page.evaluate(`document.querySelectorAll('#main-menu ol button')[${i}].click()`)
  await page.waitForFunction('!window.__journey.fast', null, { timeout: 120000, polling: 200 })
  await page.waitForTimeout(800)
}

await withBrowser(async (browser) => {
  // ---------- A. far
  {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } })
    const page = await ctx.newPage()
    const errs: string[] = []; page.on('pageerror', (e: Error) => errs.push(e.message))
    let arrived = 0
    await page.route('**/models/landmark_*.glb', async (r: { continue: () => Promise<void> }) => { await route(8000)(r); arrived++ })
    await page.addInitScript(MONITOR)
    const t0 = Date.now()
    await page.goto(BASE + '?debug')
    await page.waitForFunction('!!window.__gl && !document.querySelector(".loading")', null, { timeout: 120000 })
    const liftMs = Date.now() - t0, before = arrived
    await page.evaluate(`window.__mon.tag = 'after-loading'`)
    console.log(`A: loading screen gone after ${liftMs} ms, GLBs delivered by then: ${before}`)
    ok(before === 0, `A: the loading screen does not wait for late GLBs (lifted with ${before} delivered)`)
    await page.waitForFunction(`(() => { let n = 0; window.__scene.traverse((o) => { if (/^Landmark_/.test(o.name || '')) n++ }); return n >= 4 })()`, null, { timeout: 60000, polling: 250 })
    await page.evaluate(`window.__mon.tag = 'arrived'`)
    await page.waitForFunction('window.__warm.stats.done && window.__warm.requests.length === 0', null, { timeout: 120000, polling: 200 })
    await page.waitForTimeout(500)
    let fs = await frames(page)
    const late = sumWork(fs.filter((f) => f.tag === 'after-loading' || f.tag === 'arrived'))
    console.log(`A: frames after the loading screen until all GLBs warm: ${fs.filter((f) => f.tag !== '').length}, main-render work ${fmtWork(late)}`)
    ok(late.p + late.t + late.g === 0, `A: GLB arrival / warm-up causes no compile or upload inside a frame (${fmtWork(late)})`)
    for (const [i, label] of [[3, '04 Diversity'], [5, '06 Connection'], [6, '07 Identity'], [7, '08 Beyond Borders']] as const) {
      await page.evaluate(`window.__mon.tag = 'jump ${label}'`)
      await jump(page, i)
      fs = await frames(page)
      const seg = fs.filter((f) => f.tag === `jump ${label}`), w = sumWork(seg), glb = [...new Set(seg.flatMap((f) => f.glb.split(',').filter(Boolean)))]
      ok(w.p + w.t + w.g === 0, `A: jump → ${label}: no compile / upload in any frame (${fmtWork(w)}; GLBs on screen: ${glb.join(' ') || 'none'})`)
    }
    ok(errs.length === 0, `A: no page errors ${errs.join(' | ')}`)
    await ctx.close()
  }

  // ---------- B. near: the bike waits at 04 when its GLB arrives
  {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } })
    const page = await ctx.newPage()
    const errs: string[] = []; page.on('pageerror', (e: Error) => errs.push(e.message))
    // held until the bike stands at 04 (a fixed delay raced the load + jump on a slow machine)
    let release!: () => void; const gate = new Promise<void>((r) => { release = r })
    await page.route('**/models/landmark_*.glb', async (r: { continue: () => Promise<void> }) => { await gate; await r.continue() })
    await page.addInitScript(MONITOR)
    await page.goto(BASE + '?debug')
    await page.waitForFunction('!!window.__gl && !document.querySelector(".loading")', null, { timeout: 120000 })
    await page.waitForFunction('window.__warm.stats.done', null, { timeout: 120000, polling: 200 }) // everything but the GLBs warm
    await jump(page, 3) // 04 Diversity: the shop placeholder is on screen
    const glbIn = `(() => { let n = 0; window.__scene.traverse((o) => { if (/^Landmark_/.test(o.name || '')) n++ }); return n })()`
    const early = await page.evaluate(glbIn)
    ok(early === 0, `B: at 04 before the GLBs arrive (${early} in the scene)`)
    await page.evaluate(`window.__mon.tag = 'waiting'`)
    await page.waitForTimeout(500); release()
    await page.waitForFunction(`${glbIn} >= 1`, null, { timeout: 60000, polling: 100 })
    await page.evaluate(`window.__mon.tag = 'arrived'`)
    await page.waitForFunction(`window.__mon.frames.some((f) => f.glb.includes('Landmark_itaewon') || f.glb.includes('Landmark_Itaewon'))`, null, { timeout: 60000, polling: 100 }).catch(() => {})
    await page.waitForTimeout(800)
    const fs = await frames(page)
    const seg = fs.filter((f) => f.tag === 'arrived')
    const firstShown = seg.findIndex((f) => /Landmark_itaewon/i.test(f.glb))
    const shownNames = [...new Set(seg.flatMap((f) => f.glb.split(',').filter(Boolean)))]
    console.log(`B: frames after arrival ${seg.length}, GLB first on screen at frame ${firstShown} (${shownNames.join(' ') || 'none'})`)
    ok(firstShown > 0, `B: the Itaewon GLB shows up after it is warm (first visible ${firstShown} frame(s) after arriving, placeholder until then)`)
    const atFirst = firstShown >= 0 ? seg[firstShown] : null
    ok(!!atFirst && atFirst.mp + atFirst.mt + atFirst.mg === 0, `B: its first visible frame does no compile / upload (${atFirst ? fmtWork({ p: atFirst.mp, t: atFirst.mt, g: atFirst.mg }) : 'never shown'})`)
    const all = sumWork(seg)
    ok(all.p + all.t + all.g === 0, `B: no compile / upload in any frame from arrival on (${fmtWork(all)})`)
    ok(errs.length === 0, `B: no page errors ${errs.join(' | ')}`)
    await ctx.close()
  }
})
done()
