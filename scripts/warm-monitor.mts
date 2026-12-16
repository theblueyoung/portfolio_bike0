/**
 * Shared in-page monitor for the warm-up tests (PM-WARM-R). Injected with page.addInitScript.
 *
 * Wraps gl.render once window.__gl exists and splits GPU work by who caused it:
 * - inside the warm-up's own pass (window.__warm.inPass) → planned, budgeted work
 * - inside the normal frame render → "main work": a shader compiled or a buffer / texture uploaded on the frame
 *   that shows it = the stall this whole thing exists to prevent
 * - while the context is lost → not counted (every call is a no-op)
 * Per frame (rAF) it logs: frame time, main-work deltas (programs / textures / geometries), journey position, fast,
 * warm-up stats, and whether any landmark GLB mesh is on screen (shown through all parents).
 */
export const MONITOR = `(() => {
  const w = window
  w.__mon = { frames: [], main: { p: 0, t: 0, g: 0 }, tag: '' }
  let wrapped = null, cur = { p: 0, t: 0, g: 0 }, last = performance.now()
  const counts = (gl) => ({ p: gl.info.programs ? gl.info.programs.length : 0, t: gl.info.memory.textures, g: gl.info.memory.geometries })
  const glbShown = () => {
    const s = w.__scene; if (!s) return ''
    const out = new Set()
    s.traverse((o) => {
      if (!o.isMesh) return
      let p = o, name = ''
      for (; p; p = p.parent) { if (!p.visible) return; if (!name && /^Landmark_/.test(p.name || '')) name = p.name }
      if (name) out.add(name)
    })
    return [...out].sort().join(',')
  }
  const tick = (now) => {
    const gl = w.__gl
    if (gl && wrapped !== gl) {
      wrapped = gl
      const r0 = gl.render.bind(gl)
      gl.render = (sc, cam) => {
        // a lost context draws nothing (no GPU): three's counters still move, but there is no work to stall on
        const inPass = !!(w.__warm && w.__warm.inPass) || gl.getContext().isContextLost(), a = counts(gl)
        r0(sc, cam)
        if (!inPass) { const b = counts(gl); cur.p += Math.max(0, b.p - a.p); cur.t += Math.max(0, b.t - a.t); cur.g += Math.max(0, b.g - a.g) }
      }
    }
    const j = w.__journey, st = w.__warm ? w.__warm.stats : null
    w.__mon.frames.push({ now, dt: now - last, tag: w.__mon.tag, cur: j ? j.current : -1, fast: j ? j.fast : false,
      mp: cur.p, mt: cur.t, mg: cur.g, glb: glbShown(), pending: st ? st.pending : -1, done: st ? st.done : false, gen: st ? st.generation : 0,
      pm: st ? st.passMs : 0, tm: st ? st.tickMs : 0, gf: st ? st.gatedFrames : 0 })
    w.__mon.main.p += cur.p; w.__mon.main.t += cur.t; w.__mon.main.g += cur.g
    cur = { p: 0, t: 0, g: 0 }; last = now
    requestAnimationFrame(tick)
  }
  requestAnimationFrame(tick)
})()`

export type Frame = { now: number; dt: number; tag: string; cur: number; fast: boolean; mp: number; mt: number; mg: number; glb: string; pending: number; done: boolean; gen: number; pm: number; tm: number; gf: number }
export const work = (f: Frame) => f.mp + f.mt + f.mg
export const sumWork = (fs: Frame[]) => fs.reduce((s, f) => ({ p: s.p + f.mp, t: s.t + f.mt, g: s.g + f.mg }), { p: 0, t: 0, g: 0 })
export const fmtWork = (w: { p: number; t: number; g: number }) => `programs +${w.p}, textures +${w.t}, geometries +${w.g}`

/** test mirror that behaves like three's Reflector (onBeforeRender renders the scene into its own target), 6 m in front
 *  of the camera; `flag` = marked isReflector (recognised by the warm-up) */
export const ADD_MIRROR = (flag: boolean, layer = 0) => `(() => {
  const s = window.__scene, gl = window.__gl, cam = window.__cam
  let mesh = null, light = null
  s.traverse((o) => { if (!mesh && o.isMesh && !o.isInstancedMesh && o.geometry) mesh = o; if (!light && o.isDirectionalLight && o.shadow.map) light = o })
  const RT = light.shadow.map.constructor, Mesh = mesh.constructor, Geo = mesh.geometry.constructor, Mat = mesh.material.constructor
  const rt = new RT(256, 256)
  const geo = mesh.geometry.clone(), mat = mesh.material.clone()
  const m = new Mesh(geo, mat)
  m.name = 'TestMirror'
  if (${flag}) m.isReflector = true
  m.getRenderTarget = () => rt
  // as Reflector: one reflection camera per view camera, a clone made on first use (layers copied from the view camera)
  const cams = new WeakMap()
  m.getReflectionCamera = (c) => { let r = cams.get(c); if (!r) { r = c.clone(); cams.set(c, r) } return r }
  if (${layer} > 0) { // reflect only layer ${layer}: the 40 renderables nearest to the mirror join it
    m.getReflectionCamera(cam).layers.set(${layer})
    const all = []; s.traverse((o) => { if ((o.isMesh || o.isPoints || o.isLine) && o !== m) all.push(o) })
    const p = cam.position
    all.sort((a, b) => a.getWorldPosition(a.position.clone()).distanceTo(p) - b.getWorldPosition(b.position.clone()).distanceTo(p))
    for (const o of all.slice(0, 40)) o.layers.enable(${layer})
  }
  m.onBeforeRender = (renderer, scene, camera) => {
    m.visible = false
    const rc = m.getReflectionCamera(camera); rc.position.copy(camera.position); rc.quaternion.copy(camera.quaternion); rc.updateMatrixWorld()
    const prev = renderer.getRenderTarget(), au = renderer.shadowMap.autoUpdate
    renderer.shadowMap.autoUpdate = false // as Reflector does
    renderer.setRenderTarget(rt); renderer.clear(); renderer.render(scene, rc); renderer.setRenderTarget(prev)
    renderer.shadowMap.autoUpdate = au
    m.visible = true
  }
  m.frustumCulled = false
  cam.updateMatrixWorld()
  m.position.copy(cam.position).add(cam.getWorldDirection(m.position.clone()).multiplyScalar(6))
  s.add(m)
  window.__mirror = m
  void Geo; void Mat
})()`
