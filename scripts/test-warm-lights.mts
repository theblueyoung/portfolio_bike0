/**
 * PM-0817 / PM-0838: lamps inside a hidden group (Local: GlebeHome's two point lights, off until you arrive).
 *
 * Synthetic (the Cloud tree has no GlebeHome / PointLight): after the loading screen a hidden group with 2 directional
 * lights (numDirLights is in the program key like numPointLights) is added in view, with a mesh A inside it, plus a lit
 * mesh B outside it, next to it. Each has a material of its own (customProgramCacheKey 'lamp-A' / 'lamp-B'), so the
 * programs linked for them can be told apart. Checks (?debug):
 * - PM-0817: no program is linked inside a warm-up pass (each unit compiled with the lights its pass uses), and none on
 *   a visible frame while the group is hidden
 * - PM-0838: the lamps' shadow depth programs (three's shadow pass uses the previous render's lights) are linked in
  the idle lamp passes — the only programs allowed to link inside a pass
- PM-0838: A (inside the group: always drawn with its lamps on) is warmed with the lamps on; once the page has been
 *   idle, B gets its lamps-on variant too → switching the group on links nothing for A or B
 * - control: input every 200 ms (never idle) → B's lamps-on program is linked on the frame the group comes on, A's not
 *   npx tsx scripts/test-warm-lights.mts
 */
import { ok, done, withBrowser, BASE } from './a11y-harness.mts'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Page = any

async function run(browser: Page, busy: boolean) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } })
  const page = await ctx.newPage()
  const errs: string[] = []; page.on('pageerror', (e: Error) => errs.push(e.message))
  await page.goto(BASE + '?debug')
  await page.waitForFunction('!document.querySelector(".loading") && window.__warm && window.__warm.stats.nearDone', null, { timeout: 120000, polling: 50 })
  await page.evaluate(`(() => { // programs linked inside a warm-up pass / on a visible frame (cacheKey tails)
    const w = window.__warm, gl = w.gl
    window.__passLinks = []; window.__visLinks = []
    const r0 = gl.render.bind(gl)
    gl.render = (s, c) => { const n0 = gl.info.programs.length; r0(s, c); for (const p of gl.info.programs.slice(n0)) (w.inPass ? window.__passLinks : window.__visLinks).push(p.cacheKey.split(',')[0] + '…' + p.cacheKey.slice(-12)) }
  })()`)
  if (busy) await page.evaluate(`window.__busy = setInterval(() => window.__warm.noteInput(), 200)`)
  // three's classes, reached through instances already in the scene (the page doesn't expose THREE)
  const made = await page.evaluate(`(() => {
    const scene = window.__scene, cam = window.__cam
    let Mesh, Group, Light, stdMat, geo
    scene.traverse((o) => {
      if (o.isMesh && !Mesh) Mesh = o.constructor; if (o.isGroup && !Group) Group = o.constructor; if (o.isDirectionalLight && !Light) Light = o
      if (!stdMat && o.isMesh && o.material && o.material.isMeshStandardMaterial) stdMat = o.material
      if (!geo && o.isMesh && o.geometry && o.geometry.attributes.normal && !o.isInstancedMesh) geo = o.geometry
    })
    if (!Mesh || !Group || !Light || !stdMat || !geo) return 'missing ' + [!!Mesh, !!Group, !!Light, !!stdMat, !!geo]
    const g = new Group(); g.visible = false
    const l1 = Light.clone(), l2 = Light.clone(); l1.castShadow = l2.castShadow = false; g.add(l1, l2)
    const mk = (key) => { const m = stdMat.clone(); m.customProgramCacheKey = () => key; const x = new Mesh(geo, m); x.castShadow = false; x.receiveShadow = true; return x }
    const a = mk('lamp-A'), b = mk('lamp-B')
    const dir = cam.getWorldDirection(a.position.clone())
    a.position.copy(cam.position).addScaledVector(dir, 8); b.position.copy(cam.position).addScaledVector(dir, 10).x += 2
    g.add(a); scene.add(g, b)
    window.__lamp = { g, l1, l2, a, b }
    return 'ok'
  })()`)
  ok(made === 'ok', `${busy ? 'busy' : 'idle'}: test group built (${made})`)
  // busy: only on-screen units are warmed right after an input, and A is in a hidden group (off screen) — it waits; when
  // the group comes on, A is left out of the frame until it is warm (no stall), which the A check below also covers
  await page.waitForFunction(busy ? 'window.__warm.warm.has(window.__lamp.b)' : 'window.__warm.warm.has(window.__lamp.a) && window.__warm.warm.has(window.__lamp.b)', null, { timeout: 60000, polling: 50 })
  if (!busy) await page.waitForFunction('window.__warm.stats.done && window.__warm.stats.lampWarmed > 0 && window.__warm.stats.lampPending === 0', null, { timeout: 300000, polling: 200 })
  else await page.waitForTimeout(3000)
  await page.waitForTimeout(500)
  const r = await page.evaluate(`({ pass: window.__passLinks, vis: window.__visLinks.length, gv: window.__lamp.g.visible, l: [window.__lamp.l1.visible, window.__lamp.l2.visible], st: { ...window.__warm.stats } })`)
  // inside passes only the lamps' shadow depth programs may link (synchronously, in the idle moment: three's shadow pass
  // can't be compiled ahead); every material program was compiled async first
  const nonDepth = r.pass.filter((x: string) => !x.startsWith('depth'))
  ok(nonDepth.length === 0, `${busy ? 'busy' : 'idle'}: no material program linked inside a warm-up pass (${nonDepth.length}: ${nonDepth.join(' ')})`)
  if (busy) ok(r.pass.length === 0, `busy: nothing at all linked inside a pass (${r.pass.length})`)
  else console.log(`INFO  idle: shadow depth programs linked in the idle lamp passes: ${r.pass.length}`)
  ok(r.vis === 0, `${busy ? 'busy' : 'idle'}: no program linked on a visible frame while the group is hidden (${r.vis})`)
  ok(r.gv === false && r.l[0] && r.l[1], `${busy ? 'busy' : 'idle'}: group still hidden, lamps' own flags restored`)
  console.log(`INFO  ${busy ? 'busy' : 'idle'}: lamp variants warmed ${r.st.lampWarmed}, pending ${r.st.lampPending}, warm-up done ${r.st.done}`)
  // lamps on
  await page.evaluate(`window.__visLinks = []; window.__lamp.g.visible = true`)
  await page.waitForTimeout(1500)
  const on: string[] = await page.evaluate('window.__visLinks')
  const a = on.filter((x) => x.includes('lamp-A')).length, b = on.filter((x) => x.includes('lamp-B')).length
  console.log(`INFO  ${busy ? 'busy' : 'idle'}: lamps on → ${on.length} programs linked on visible frames (A ${a}, B ${b})`)
  ok(a === 0, `${busy ? 'busy' : 'idle'}: A (inside the group) was warmed with its lamps on (${a} linked when they came on)`)
  if (busy) ok(b > 0, `busy (control): B's lamps-on variant is not warmed without an idle moment (${b} linked)`)
  else ok(b === 0 && on.length === 0, `idle: B's lamps-on variant was warmed in the idle moment, nothing linked (${on.length}: ${on.join(' ')})`)
  ok(errs.length === 0, `no page errors ${errs.join(' | ')}`)
  await ctx.close()
}

await withBrowser(async (browser) => {
  await run(browser, false)
  await run(browser, true)
})
done()
