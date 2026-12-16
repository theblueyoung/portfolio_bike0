/**
 * Browser check for Reduced Motion (needs a running preview: npx vite preview --port 4173 --strictPort).
 *   node scripts/check-reduced-motion.cjs
 * Compares no-preference vs reduce: intro camera tween, coast after the last wheel input, time-driven shaders, CSS
 * animations, and a live OS toggle (emulateMedia) mid-session. Exits 1 on failure.
 */
const { chromium } = require('playwright')
const URL = process.env.URL || 'http://localhost:4173/?debug'
;(async () => {
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
  let fail = 0
  const ok = (c, m) => { console.log((c ? 'PASS  ' : 'FAIL  ') + m); if (!c) fail++ }
  // after 3 wheel notches: rendered frames until 95 % of the final distance (frames, not wall time: a slow software GPU
  // stretches wall time but the Rig steps a clamped dt per frame), and the distance itself
  const coast = async (pg) => {
    await pg.evaluate(() => { if (!window.__fc) { window.__fc = 0; const f = () => { window.__fc++; requestAnimationFrame(f) }; requestAnimationFrame(f) } })
    const p0 = await pg.evaluate(() => window.__journey.current), f0 = await pg.evaluate(() => window.__fc)
    for (let i = 0; i < 3; i++) { await pg.mouse.wheel(0, 100); await pg.waitForTimeout(40) }
    const log = []; const t0 = Date.now()
    while (Date.now() - t0 < 9000) { log.push(await pg.evaluate(() => [window.__fc, window.__journey.current])); await pg.waitForTimeout(80) }
    const end = log[log.length - 1][1], d = end - p0
    const f95 = log.find(([, v]) => v - p0 >= 0.95 * d)[0] - f0, f99 = log.find(([, v]) => v - p0 >= 0.995 * d)[0] - f0
    return { f95, f99, d }
  }
  const run = async (mode) => {
    const ctx = await b.newContext({ viewport: { width: 1280, height: 720 }, reducedMotion: mode })
    const pg = await ctx.newPage(); const errs = []; pg.on('pageerror', (e) => errs.push(e.message))
    await pg.goto(URL); await pg.waitForTimeout(3000); await pg.mouse.move(640, 360)
    await pg.click('.cta'); await pg.waitForTimeout(150)
    const c1 = await pg.evaluate(() => window.__cam.position.toArray()); await pg.waitForTimeout(1200)
    const c2 = await pg.evaluate(() => window.__cam.position.toArray())
    const introMove = Math.hypot(c2[0] - c1[0], c2[1] - c1[1], c2[2] - c1[2])
    const sec = await coast(pg)
    const times = async () => pg.evaluate(() => { const t = []; window.__scene.traverse((o) => { const u = o.material && o.material.uniforms; if (u && u.uTime) t.push(u.uTime.value) }); return t })
    const t1 = await times(); await pg.waitForTimeout(500); const t2 = await times()
    const frozen = t1.length > 0 && t1.every((v, i) => v === t2[i])
    const anims = await pg.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running').length)
    return { pg, ctx, introMove, sec, frozen, nTime: t1.length, anims, errs }
  }
  const n = await run('no-preference'), r = await run('reduce')
  console.log(`no-preference: intro cam moved ${n.introMove.toFixed(2)} after 150 ms, 95 % / 99.5 % of travel in ${n.sec.f95} / ${n.sec.f99} frames (distance ${n.sec.d.toFixed(4)}), shader time frozen ${n.frozen} (${n.nTime}), running CSS anims ${n.anims}`)
  console.log(`reduce:        intro cam moved ${r.introMove.toFixed(2)} after 150 ms, 95 % / 99.5 % of travel in ${r.sec.f95} / ${r.sec.f99} frames (distance ${r.sec.d.toFixed(4)}), shader time frozen ${r.frozen} (${r.nTime}), running CSS anims ${r.anims}`)
  ok(r.introMove < 0.05 && n.introMove > 0.5, 'intro camera: instant under reduce (tweens otherwise)')
  // reduce moves the input's distance at ≤ normal top speed (never faster than riding), so it can't finish instantly;
  // what it must not do is glide: rest clearly sooner than a normal coast over a similar distance
  ok(r.sec.f99 <= n.sec.f99 * 0.75, `no coasting glide: at rest sooner (${r.sec.f99} vs ${n.sec.f99} frames)`)
  ok(r.sec.d > n.sec.d * 0.6, 'same scroll still gets you about as far (no 6x scrolling penalty)')
  ok(r.frozen && !n.frozen, 'time-driven shaders (water etc.) hold still')
  ok(r.anims === 0, 'no running CSS animations')
  // live toggle: start without preference, switch the OS setting on mid-session
  await n.pg.emulateMedia({ reducedMotion: 'reduce' }); await n.pg.waitForTimeout(300)
  const s2 = await coast(n.pg); ok(s2.f99 <= n.sec.f99 * 0.75, `OS toggle mid-session is picked up (99.5 % in ${s2.f99} frames)`)
  ok(n.errs.length + r.errs.length === 0, 'no page errors')
  await b.close(); console.log(fail ? `\n${fail} failed` : '\nall checks passed'); process.exit(fail ? 1 : 0)
})()
