/**
 * PM-0817: lamps inside a hidden group (Local: GlebeHome's two point lights, off until you arrive). uploadPass shows a
 * unit's hidden parents for its pass; the lamps in that group used to come on with them, so the pass linked every
 * program for 2 more point lights than compileAsync and the real frame (numPointLights is in the key — up to 45
 * re-links inside one pass on the MacBook). Now lights keep the state the real frame has.
 *
 * Synthetic (the Cloud tree has no GlebeHome): after the loading screen a hidden group with 2 point lights and a mesh
 * of its own material is added in view. Checks (?debug):
 * - its unit is warmed, and no program is linked inside a warm-up pass (compileAsync made the right variant already)
 * - no program is linked on a visible frame while the group is hidden (__warm.misses)
 * - the lamps are still off and the group still hidden after the passes (state restored)
 * Then the group is shown (lamps on): the lit variant (numPointLights 2) is NOT warmed in advance — reported, not failed.
 *   npx tsx scripts/test-warm-lights.mts
 */
import { ok, done, withBrowser, BASE } from './a11y-harness.mts'

await withBrowser(async (browser) => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } })
  const page = await ctx.newPage()
  const errs: string[] = []; page.on('pageerror', (e: Error) => errs.push(e.message))
  await page.goto(BASE + '?debug')
  await page.waitForFunction('!document.querySelector(".loading") && window.__warm && window.__warm.stats.nearDone', null, { timeout: 120000, polling: 50 })
  await page.evaluate(`(() => { // programs linked inside a warm-up pass (a render while inPass)
    const w = window.__warm, gl = w.gl
    window.__passLinks = 0
    const r0 = gl.render.bind(gl)
    gl.render = (s, c) => { const n0 = gl.info.programs.length; r0(s, c); if (w.inPass) window.__passLinks += gl.info.programs.length - n0 }
  })()`)
  // three's classes, reached through instances already in the scene (the page doesn't expose THREE)
  const made = await page.evaluate(`(() => {
    const scene = window.__scene, cam = window.__cam, w = window.__warm
    let Mesh, Group, Light, Mat
    scene.traverse((o) => { if (o.isMesh && !Mesh) Mesh = o.constructor; if (o.isGroup && !Group) Group = o.constructor; if (o.isDirectionalLight && !Light) Light = o })
    let stdMat; scene.traverse((o) => { if (!stdMat && o.isMesh && o.material && o.material.isMeshStandardMaterial) stdMat = o.material })
    if (!Mesh || !Group || !Light || !stdMat) return 'missing ' + [!!Mesh, !!Group, !!Light, !!stdMat]
    // no PointLight in the Cloud scene to copy from: 2 directional lights (numDirLights is in the key the same way)
    const g = new Group(); g.visible = false
    const l1 = Light.clone(), l2 = Light.clone(); l1.castShadow = l2.castShadow = false; g.add(l1, l2)
    const mat = stdMat.clone(); mat.flatShading = !stdMat.flatShading; mat.vertexColors = !stdMat.vertexColors; mat.customProgramCacheKey = () => 'lamp-test'
    let geo; scene.traverse((o) => { if (!geo && o.isMesh && o.geometry && o.geometry.attributes.normal && !o.isInstancedMesh) geo = o.geometry })
    const m = new Mesh(geo, mat); m.castShadow = false; m.receiveShadow = true
    const dir = cam.getWorldDirection(m.position.clone()); m.position.copy(cam.position).addScaledVector(dir, 8)
    g.add(m); scene.add(g)
    window.__lamp = { g, l1, l2, m }
    window.__misses0 = w.misses.length
    return 'ok'
  })()`)
  ok(made === 'ok', `test group built (${made})`)
  await page.waitForFunction('window.__warm.warm.has(window.__lamp.m)', null, { timeout: 60000, polling: 50 })
  await page.waitForTimeout(1500)
  const r = await page.evaluate(`({ passLinks: window.__passLinks, misses: window.__warm.misses.slice(window.__misses0).map((x) => x.name + ' ' + x.diff), gv: window.__lamp.g.visible, l: [window.__lamp.l1.visible, window.__lamp.l2.visible] })`)
  ok(r.passLinks === 0, `no program linked inside a warm-up pass for the unit in the lamp group (${r.passLinks})`)
  ok(r.misses.length === 0, `no program linked on a visible frame while the group is hidden (${r.misses.length}${r.misses.length ? ': ' + r.misses.slice(0, 3).join(' | ') : ''})`)
  ok(r.gv === false && r.l[0] && r.l[1], `group still hidden, lamps' own flags restored (group ${r.gv}, lamps ${r.l})`)
  // lamps on: every lit program on screen changes key (2 more lights) — this is NOT warmed in advance
  await page.evaluate(`window.__misses1 = window.__warm.misses.length; window.__lamp.g.visible = true`)
  await page.waitForTimeout(1500)
  const on: number = await page.evaluate('window.__warm.misses.length - window.__misses1')
  console.log(`INFO  lamps switched on: ${on} programs linked on visible frames (the lit variant is not warmed in advance)`)
  ok(errs.length === 0, `no page errors ${errs.join(' | ')}`)
  await ctx.close()
})
done()
