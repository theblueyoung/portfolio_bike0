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
      mp: cur.p, mt: cur.t, mg: cur.g, glb: glbShown(), pending: st ? st.pending : -1, done: st ? st.done : false, gen: st ? st.generation : 0 })
    w.__mon.main.p += cur.p; w.__mon.main.t += cur.t; w.__mon.main.g += cur.g
    cur = { p: 0, t: 0, g: 0 }; last = now
    requestAnimationFrame(tick)
  }
  requestAnimationFrame(tick)
})()`

export type Frame = { now: number; dt: number; tag: string; cur: number; fast: boolean; mp: number; mt: number; mg: number; glb: string; pending: number; done: boolean; gen: number }
export const work = (f: Frame) => f.mp + f.mt + f.mg
export const sumWork = (fs: Frame[]) => fs.reduce((s, f) => ({ p: s.p + f.mp, t: s.t + f.mt, g: s.g + f.mg }), { p: 0, t: 0, g: 0 })
export const fmtWork = (w: { p: number; t: number; g: number }) => `programs +${w.p}, textures +${w.t}, geometries +${w.g}`
