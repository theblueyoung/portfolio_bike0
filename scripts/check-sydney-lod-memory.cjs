// Browser check (PM-1216-1225): LOD seam pop + mount/unmount memory for the Sydney kits.
// Needs a TEMPORARY harness in src/scene/World.tsx exposing window.__syd(on) that mounts BeachExample at [0,0,900]
// and StreetExample at [200,0,1000] (never commit it), then: npm run build && npx vite preview --port 4173 --strictPort
// and: node scripts/check-sydney-lod-memory.cjs   (writes nothing to the repo; prints JSON)
const { chromium } = require('playwright')
const D = require('os').tmpdir() + '/'
;(async()=>{
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
  const ctx = await b.newContext({ viewport: { width: 960, height: 540 }, reducedMotion: 'reduce' })
  const pg = await ctx.newPage(); const errs=[]
  pg.on('pageerror',e=>errs.push(e.message)); pg.on('console',m=>{if(m.type()==='error')errs.push(m.text().slice(0,200))})
  await pg.goto('http://localhost:4173/?debug'); await pg.waitForTimeout(4000); await pg.click('.cta'); await pg.waitForTimeout(3000)
  const dec = await ctx.newPage()
  const pix = async (buf) => dec.evaluate(async (b64) => { const im = new Image(); im.src = 'data:image/png;base64,' + b64; await im.decode(); const c = document.createElement('canvas'); c.width = im.width; c.height = im.height; const x = c.getContext('2d'); x.drawImage(im, 0, 0); return Array.from(x.getImageData(0, 0, c.width, c.height).data) }, buf.toString('base64'))
  const shot = async () => pix(await pg.screenshot({ type: 'png', clip: { x: 0, y: 70, width: 960, height: 400 } })) // skip HUD rows
  const aim = async (p, l) => { await pg.evaluate(([p, l]) => { window.__shot = { pos: p, look: l, fov: 50 } }, [p, l]); await pg.waitForTimeout(900) }
  const lum = (a, i) => 0.2126 * a[i] + 0.7152 * a[i + 1] + 0.0722 * a[i + 2]
  function cmp(A, B, H) { // H = object hidden: silhouette = pixels where A or B differ from H
    let sil = 0, pop = 0, dl = 0, la = 0, lb = 0
    for (let i = 0; i < A.length; i += 4) {
      const inA = Math.abs(lum(A, i) - lum(H, i)) > 3, inB = Math.abs(lum(B, i) - lum(H, i)) > 3
      if (!inA && !inB) continue
      sil++; la += lum(A, i); lb += lum(B, i)
      const d = Math.max(Math.abs(A[i] - B[i]), Math.abs(A[i + 1] - B[i + 1]), Math.abs(A[i + 2] - B[i + 2])); if (d > 20) pop++
    }
    return { silPx: sil, changedPct: +(100 * pop / Math.max(sil, 1)).toFixed(1), lumaShiftPct: +(100 * (lb - la) / Math.max(la, 1)).toFixed(1) }
  }
  const out = {}
  // THREE.LOD objects, via hysteresis: same camera, near level (came from close) vs far level (came from far)
  const targets = [['beach-pavilion', [0.35, 1], 6, 4], ['tower-lod', [0.35, 1], 3, 4], ['flags-lod', [0.3, 1], 2, 3.5], ['houses-lod', [1, 0.35], 25, 3], ['railing-lod', [0.2, 1], 5, 1.5]]
  for (const [name, dir, h, lookY] of targets) {
    const info = await pg.evaluate((n) => { let o; window.__scene.traverse((x) => { if (x.name === n && x.isLOD) o = x }); if (!o) return null; o.updateMatrixWorld(true); const p = o.getWorldPosition(o.position.clone()); return { p: p.toArray(), d: o.levels[1].distance } }, name)
    if (!info) { out[name] = 'not found'; continue }
    const n = Math.hypot(dir[0], dir[1]), ux = dir[0] / n, uz = dir[1] / n, [cx, cy, cz] = info.p
    const camAt = (d) => [cx + ux * d, cy + h, cz + uz * d], look = [cx, cy + lookY, cz]
    const level = () => pg.evaluate((n) => { let o; window.__scene.traverse((x) => { if (x.name === n && x.isLOD) o = x }); return o.getCurrentLevel() }, name)
    const d0 = info.d * (1 - 0.04) // inside the hysteresis band
    await aim(camAt(info.d * 0.5), look); await aim(camAt(d0), look); const la = await level(); const A = await shot()
    await aim(camAt(info.d * 1.3), look); await aim(camAt(d0), look); const lb = await level(); const B = await shot()
    await pg.evaluate((n) => { window.__scene.traverse((x) => { if (x.name === n && x.isLOD) x.visible = false }) }, name); await pg.waitForTimeout(500); const H = await shot()
    await pg.evaluate((n) => { window.__scene.traverse((x) => { if (x.name === n && x.isLOD) x.visible = true }) }, name)
    out[name] = { switchM: Math.round(info.d), levels: [la, lb], ...cmp(A, B, H) }
  }
  // vegetation (own per-instance LOD, 70 m ± 6 m): same trick on a nature-strip gum
  {
    const g = [215, 0, 880] // ≈ a verge tree region mid-street; camera across the road, 74 m away (inside the band)
    const camAt = (d) => [g[0] + d, 8, g[2] + 10]
    await aim(camAt(30), [g[0], 7, g[2]]); await aim(camAt(74), [g[0], 7, g[2]]); const A = await shot()
    await aim(camAt(130), [g[0], 7, g[2]]); await aim(camAt(74), [g[0], 7, g[2]]); const B = await shot()
    await pg.evaluate(() => { window.__scene.traverse((x) => { if (x.name === 'vegetation') x.visible = false }) }); await pg.waitForTimeout(500); const H = await shot()
    await pg.evaluate(() => { window.__scene.traverse((x) => { if (x.name === 'vegetation') x.visible = true }) })
    out.vegetation = { switchM: '70±6', ...cmp(A, B, H) }
  }
  // memory: unmount/remount 10×
  const mem = () => pg.evaluate(() => { const i = window.__gl.info; return { geo: i.memory.geometries, tex: i.memory.textures, prog: i.programs ? i.programs.length : -1 } })
  await aim([0, 30, 1060], [0, 0, 930])
  const on0 = await mem(); await pg.evaluate(() => window.__syd(false)); await pg.waitForTimeout(800); const off0 = await mem()
  const ons = []
  for (let k = 0; k < 10; k++) { await pg.evaluate(() => window.__syd(true)); await pg.waitForTimeout(700); ons.push(await mem()); await pg.evaluate(() => window.__syd(false)); await pg.waitForTimeout(700) }
  const off10 = await mem()
  out.memory = { on0, off0, on1: ons[0], on10: ons[9], off10 }
  console.log(JSON.stringify(out, null, 1)); console.log('errs', errs); await b.close()
})()
