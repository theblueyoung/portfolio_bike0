/**
 * PM-DEPTH-O: the sky must not repaint opaque layers that don't write depth.
 *
 * SKY-LATE-Z (f877cc0, sky renderOrder -10 → 1000) drew the sky after the opaques for early-z. The sky sits on the far plane
 * (depth 1.0 = the clear value), so wherever an opaque layer did NOT write depth (5187: grass ground layer, lamp glow
 * sprites) the late sky painted over it — grass turned sky-coloured, rings around the lamps. No gain on the MacBook GPU
 * either, so it was reverted. This test keeps it from coming back:
 *
 * In the riding scene (Imae, rear chase camera, Reduced Motion so frames are repeatable) a probe is added: an opaque,
 * depthWrite:false board against the open sky, where nothing else writes depth (the 5187 condition: a ground layer
 * with no depth-writing surface under it). Frames are read back right after gl.render:
 * - control: the build's own draw order, twice  → run-to-run noise
 * - order:   the same frame with the sky forced first (the reference order the scene was designed for)
 * Gate: order difference ≤ control + 50 px, probe visible in the build's frame. Fails on f877cc0 (probe repainted).
 *   npx tsx scripts/test-sky-order.mts
 */
import { ok, done, withBrowser, BASE } from './a11y-harness.mts'

const SETUP = `(() => {
  const gl = window.__gl, scene = window.__scene, cam = window.__cam
  let sky = null, box = null, std = null
  scene.traverse((o) => {
    if (!o.isMesh) return
    if (o.material && o.material.isShaderMaterial && o.material.side === 1 && o.geometry.type === 'SphereGeometry') sky = o
    if (!box && o.geometry.type === 'BoxGeometry' && !o.isInstancedMesh) box = o
    if (!std && o.material && o.material.isMeshStandardMaterial && !o.isInstancedMesh) std = o.material
  })
  if (!sky || !box || !std) throw new Error('sky / box / standard material not found')
  const m = std.clone(); m.color.setRGB(0.85, 0.12, 0.6); m.depthWrite = false; m.transparent = false // opaque, no depth: the 5187 grass layer
  const probe = new box.constructor(box.geometry.clone(), m)
  // placed where nothing else writes depth (against the open sky, like the 5187 grass layer with no depth-writing ground
  // under it): a board 30 m ahead, raised above the skyline, facing the camera
  const f = cam.getWorldDirection(cam.position.clone()); f.y = 0; f.normalize()
  probe.position.copy(cam.position).addScaledVector(f, 30); probe.position.y = cam.position.y + 9
  probe.scale.set(8, 3, 0.05); probe.lookAt(cam.position.x, probe.position.y, cam.position.z)
  probe.frustumCulled = false; probe.name = '__probe'
  scene.add(probe)
  window.__skyProbe = { sky, probe, order0: sky.renderOrder }
  return { order: sky.renderOrder }
})()`
// read the frame right after the next gl.render (drawing buffer is still intact then)
const CAPTURE = (key: string) => `new Promise((res) => {
  const gl = window.__gl, ctx = gl.getContext(), r0 = gl.render
  gl.render = function () {
    gl.render = r0; r0.apply(this, arguments)
    const w = ctx.drawingBufferWidth, h = ctx.drawingBufferHeight, px = new Uint8Array(w * h * 4)
    ctx.readPixels(0, 0, w, h, ctx.RGBA, ctx.UNSIGNED_BYTE, px)
    window.__cap = window.__cap || {}; window.__cap[${JSON.stringify(key)}] = px; res(w * h)
  }
})`
const DIFF = (a: string, b: string) => `(() => { const A = window.__cap[${JSON.stringify(a)}], B = window.__cap[${JSON.stringify(b)}]; let n = 0
  for (let i = 0; i < A.length; i += 4) if (Math.abs(A[i] - B[i]) > 8 || Math.abs(A[i + 1] - B[i + 1]) > 8 || Math.abs(A[i + 2] - B[i + 2]) > 8) n++
  return n })()`
const PROBE_PX = (key: string) => `(() => { const A = window.__cap[${JSON.stringify(key)}]; let n = 0
  for (let i = 0; i < A.length; i += 4) if (A[i] > 150 && A[i + 1] < 90 && A[i + 2] > 100) n++ // magenta probe
  return n })()`

await withBrowser(async (browser) => {
  const page = await browser.newPage({ viewport: { width: 960, height: 540 }, reducedMotion: 'reduce' })
  const errs: string[] = []; page.on('pageerror', (e: Error) => errs.push(e.message))
  await page.goto(BASE + '?debug')
  await page.waitForFunction('!!window.__gl && !document.querySelector(".loading")', null, { timeout: 120000 })
  await page.evaluate(`document.querySelector('.burger').click()`); await page.waitForSelector('#main-menu')
  await page.evaluate(`document.querySelectorAll('#main-menu ol button')[0].click()`) // start the ride: rear chase camera
  await page.waitForTimeout(2500)
  await page.evaluate(`(() => { const j = window.__journey; j.target = 0.02; j.fast = true })()`)
  await page.waitForFunction('!window.__journey.fast', null, { timeout: 90000 })
  await page.waitForTimeout(2500)
  const { order } = await page.evaluate(SETUP)
  await page.waitForTimeout(800)

  await page.evaluate(CAPTURE('c1')); await page.waitForTimeout(300); await page.evaluate(CAPTURE('c2'))
  await page.evaluate('window.__skyProbe.sky.renderOrder = -1e6'); await page.waitForTimeout(300) // reference: sky before every opaque
  await page.evaluate(CAPTURE('ref'))
  await page.evaluate('window.__skyProbe.sky.renderOrder = 1e6'); await page.waitForTimeout(300) // hazard: sky after every opaque
  await page.evaluate(CAPTURE('late'))
  await page.evaluate('window.__skyProbe.sky.renderOrder = window.__skyProbe.order0')

  const control = await page.evaluate(DIFF('c1', 'c2'))
  const orderDiff = await page.evaluate(DIFF('c1', 'ref'))
  const lateDiff = await page.evaluate(DIFF('ref', 'late'))
  const probeBuild = await page.evaluate(PROBE_PX('c1')), probeRef = await page.evaluate(PROBE_PX('ref')), probeLate = await page.evaluate(PROBE_PX('late'))
  console.log(`sky renderOrder in this build: ${order}`)
  console.log(`control (same order twice) ${control} px · build vs sky-first reference ${orderDiff} px · sky-last vs reference ${lateDiff} px (hazard, informative)`)
  console.log(`probe pixels: build ${probeBuild}, reference ${probeRef}, sky-last ${probeLate}`)

  ok(probeRef > 500, `probe (opaque, depthWrite off) is visible in the reference frame (${probeRef} px)`)
  ok(orderDiff <= control + 50, `build frame = sky-first reference (${orderDiff} px vs control ${control} px)`)
  ok(probeBuild >= probeRef * 0.95, `the sky does not repaint the non-depth-writing layer (${probeBuild} / ${probeRef} probe px)`)
  ok(errs.length === 0, `no page errors ${errs.join(' | ')}`)
})
done()
