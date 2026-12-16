/**
 * RETURN ① coming back to a background tab (visibilitychange hidden → visible after seconds / minutes): no time jump.
 * The first frame back carries the whole time away as its delta; nothing may skip ahead because of it:
 * ride progress, camera (intro sway, intro GSAP move, riding), water animation, a touch flick being fed in.
 * (No skinned rider in the Cloud tree — MODELS is null — and its mixer is scrubbed by distance, not time; there is no
 * intro walk timer here. Those are covered through ride progress.)
 *   npx tsx scripts/test-return-visibility.mts     (PORT=5187 to use a running dev server)
 * "Away" = the main thread held for AWAY ms after a hidden visibilitychange (no frames run, the clock keeps going),
 * then a visible one: exactly what the first frame back sees. Measured in frames, so a slow software GPU is fine.
 */
import { stepClock, MAX_STEP } from '../src/scene/animClock.ts'
import { feedElapsed } from '../src/hooks/useInput.ts'
import { ok, done, withBrowser, BASE } from './a11y-harness.mts'

// ---- pure
ok(stepClock(1, 0.016) === 1.016 && stepClock(1, 240) === 1 + MAX_STEP, `animation clock: normal frames advance, a 4-minute gap advances ${MAX_STEP} s`)
ok(stepClock(1, -5) === 1 && stepClock(1, NaN) === 1, 'animation clock: bad deltas don\'t move it')
ok(feedElapsed(100, 16) === 116 && feedElapsed(100, 60000) === 150, 'flick feed: a minute away counts as one 50 ms frame (the rest is fed afterwards)')

const AWAY = Number(process.env.AWAY || 4000)
// per-frame log: [t, progress, camX, camY, camZ, waterTime]. Where the return lands relative to the sample varies by a
// row or two, so jumps are measured over the frames around it (return − 2 … return + 3) against the frames before that
const LOG = `(() => { window.__log = []; const u = []; window.__scene.traverse((o) => { const m = o.material; if (m && m.uniforms && m.uniforms.uTime) u.push(m.uniforms.uTime) })
  const f = (t) => { const c = window.__cam.position; window.__log.push([t, window.__journey.current, c.x, c.y, c.z, u.length ? u[0].value : NaN]); if (window.__logOn) requestAnimationFrame(f) }
  window.__logOn = true; requestAnimationFrame(f) })()`
const AWAY_JS = (ms: number) => `(() => {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' }); document.dispatchEvent(new Event('visibilitychange'))
  const t = performance.now(); while (performance.now() - t < ${ms}) {}
  setTimeout(() => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' }); document.dispatchEvent(new Event('visibilitychange')) }, 0)
})()`
type Row = number[]
const steps = (log: Row[], from: number, to: number, f: (a: Row, b: Row) => number) => { let m = 0; for (let i = Math.max(1, from); i < Math.min(to, log.length); i++) m = Math.max(m, f(log[i - 1], log[i])); return m }
const camStep = (a: Row, b: Row) => Math.hypot(b[2] - a[2], b[3] - a[3], b[4] - a[4])

await withBrowser(async (b) => {
  const ctx = await b.newContext({ viewport: { width: 480, height: 320 } })
  const pg = await ctx.newPage(); const errs: string[] = []; pg.on('pageerror', (e: Error) => errs.push(e.message))
  await pg.goto(BASE + '?debug'); await pg.waitForSelector('.cta'); await pg.waitForTimeout(1500)
  const frames = async (n: number) => { const s = await pg.evaluate('window.__log.length') as number; for (let i = 0; i < 200; i++) { if ((await pg.evaluate('window.__log.length') as number) >= s + n) return; await pg.waitForTimeout(50) } }
  const run = async (label: string, setup?: () => Promise<void>) => {
    await pg.evaluate(LOG); if (setup) await setup(); await frames(12)
    await pg.evaluate(AWAY_JS(AWAY)); await frames(14)
    const log = await pg.evaluate('(window.__logOn = false, window.__log)') as Row[]
    let at = 1; for (let i = 1; i < log.length; i++) if (log[i][0] - log[i - 1][0] > log[at][0] - log[at - 1][0]) at = i // the first frame back
    const gap = log[at][0] - log[at - 1][0]
    ok(gap >= AWAY * 0.9, `${label}: (the first frame back saw ${Math.round(gap)} ms)`)
    return { log, at }
  }

  // intro screen: slow camera sway
  {
    const { log, at } = await run('intro sway')
    const before = steps(log, 1, at - 2, camStep), back = steps(log, at - 2, at + 3, camStep), after = steps(log, at + 3, log.length, camStep)
    ok(back <= Math.max(before * 2, 0.01), `intro sway: no camera jump on return (${back.toFixed(4)} vs per-frame ${before.toFixed(4)})`)
    ok(after <= Math.max(before * 2, 0.01), 'intro sway: carries on at the same pace')
    const wj = steps(log, 1, log.length, (a, c) => c[5] - a[5]) // any frame, the return included
    ok(Number.isFinite(wj), '(water animation found)')
    ok(wj <= MAX_STEP + 1e-6 && wj >= 0, `water: never advances more than ${MAX_STEP} s in a frame, the return included (largest ${wj.toFixed(3)} s)`)
  }

  // intro → ride camera move (GSAP) interrupted by a background tab
  {
    const { log, at } = await run('intro move', async () => { await pg.click('.cta'); await pg.waitForTimeout(150) })
    const before = steps(log, 1, at - 2, camStep), back = steps(log, at - 2, at + 3, camStep)
    ok(back <= before * 2.5 + 0.02, `intro move: no skip on return (${back.toFixed(3)} vs largest step before ${before.toFixed(3)})`)
    const still = log.slice(at + 1).filter((r, i, a) => i > 0 && camStep(a[i - 1], r) > 1e-4).length
    ok(still >= 3, `intro move: continues after return instead of having finished while away (${still} moving frames)`)
  }
  await pg.waitForTimeout(2500) // intro move done

  // riding (coasting)
  {
    const { log, at } = await run('ride', async () => {
      await pg.evaluate(() => { const c = document.querySelector('canvas')!; for (let i = 0; i < 4; i++) c.dispatchEvent(new WheelEvent('wheel', { deltaY: 300, bubbles: true, cancelable: true })) })
      await pg.waitForTimeout(200)
    })
    const pb = steps(log, 1, at - 2, (a, c) => Math.abs(c[1] - a[1])), pj = steps(log, at - 2, at + 3, (a, c) => Math.abs(c[1] - a[1]))
    ok(pb > 0, `(the bike was moving: ${pb.toFixed(5)} per frame)`)
    ok(pj <= pb * 1.2 + 1e-6, `ride: progress does not leap on return (${pj.toFixed(5)} vs ${pb.toFixed(5)} per frame)`)
    const cb = steps(log, 1, at - 2, camStep), cj = steps(log, at - 2, at + 3, camStep)
    ok(cj <= cb * 1.5 + 0.01, `ride: camera follows without a snap (${cj.toFixed(3)} vs ${cb.toFixed(3)})`)
  }
  ok(errs.length === 0, `no page errors ${errs.join(' | ')}`)
  await ctx.close()
})
done()
