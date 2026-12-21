import * as THREE from 'three'

/**
 * Warm-up (PM-JUMP-L → PM-WARM-R): get every part of the journey's GPU work (shader programs, geometry / instance
 * buffers, textures, shadow depth programs) done BEFORE it is first drawn, so a chapter jump / Skip / the Sydney flight
 * never compiles or uploads on the frame it arrives (720 / 605 ms stalls on the MacBook).
 *
 * Progressive, not all at once (doing the whole journey behind the loading screen took 17 s on the MacBook):
 * - the scene's renderables are the work units; each is compiled with `compileAsync` (KHR_parallel_shader_compile, off
 *   the frame) and then uploaded in a tiny pass (`uploadPass`) right before the normal render: only those units drawn,
 *   culling lifted, clipped to a 1×1 scissor. The normal render of the same frame repaints the whole canvas and the
 *   shadow map, so the pass is never seen.
 * - order: nearest to the bike first, then outwards; during a chapter jump / Skip the destination goes first. A per-frame
 *   time budget keeps each frame short.
 * - boot (behind the loading screen, PM-0505/0606): only what is on screen (+ `nearM`, 0 in the app) is drawn, in one
 *   synchronous pass on the first frame — the same work the plain first frame did before the warm-up existed, so the
 *   loading screen lifts as early as it used to. Everything else follows a few units per frame.
 * - the per-frame budget watches both the pass's CPU time and the real frame time (GPU uploads / links land on the next
 *   frame): batches start small (8), halve on a slow frame, grow slowly; at most 8 new compiles start per frame.
 * - units added later (a landmark GLB that arrives after the loading screen) are found by the per-frame rescan;
 *   `request(root)` lets their owner wait until they are warm before showing them (no first-frame stall).
 * - units that are not warm yet are left out of the frame (drawing them would stall it). Normally none are on screen
 *   (on-screen units are warmed first); right after a context restore or a jump that outruns the warm-up they pop in a
 *   few frames later instead of freezing the frame. Nothing is left out once everything is warm.
 * - context lost → restored: everything on the GPU is gone, so all units are warmed again (once).
 * - mirrors (three's Reflector, PM-0430): the scene is drawn a second time into the mirror's render target, which needs
 *   another program variant of every reflected material (linear output, no tone mapping). The target is registered
 *   when the mirror is found (`addTarget`, real target allocated at once); each unit's variant is compiled async with
 *   the target bound and uploaded into a 1×1 stand-in, a few units per frame; the warm-up's own passes skip the
 *   mirror's onBeforeRender; the mirror itself stays hidden until every variant is warm.
 *   Layer-limited mirrors (the app sets `reflector.getReflectionCamera(viewCamera).layers`): only units on those layers
 *   get the variant, compiled through a camera with the same layers (lights are filtered by layers as well, so the key
 *   matches what the mirror really draws). The screen pass always runs last in a tick, because three's next shadow pass
 *   reuses the light setup of the last render / compile.
 * - lamps in hidden groups (PM-0817/0838; GlebeHome's point lights, on only while the house is shown): the light count
 *   is in the program key. A unit inside such a group is compiled and drawn with the group's lamps on (that is how it is
 *   always seen); every other unit with them off. Once everything is warm and the page is idle, the lit units near the
 *   lamps also get their lamps-on variant (+ the shadow depth programs for that light count), a few per frame, so
 *   arriving at the house links nothing. Not done before the loading screen, while riding or during a jump.
 */

/**
 * three's shadow pass draws every caster with ONE shared depth material and only sets its `side` per object; a side
 * change alone doesn't rebuild the program, so which side variant gets compiled depends on draw order (whichever
 * double-sided caster happens to follow an instanced one). Casters whose depth side isn't the default get their own
 * depth material per side instead: same shader, same side (three still sets it from the mesh material), so the shadow
 * is unchanged, but the variants no longer depend on order and the warm-up builds all of them.
 */
const depthBySide = new Map<THREE.Side, THREE.MeshDepthMaterial>()
export function stableShadowDepth(root: THREE.Object3D) {
  root.traverse((o) => {
    const m = o as THREE.Mesh
    if (!m.isMesh || !m.castShadow || m.customDepthMaterial || Array.isArray(m.material)) return
    const mat = m.material as THREE.Material
    if (mat.side === THREE.FrontSide && mat.shadowSide === null) return // the shared default handles these (always BackSide depth)
    const side = mat.shadowSide ?? mat.side
    if (!depthBySide.has(side)) depthBySide.set(side, new THREE.MeshDepthMaterial())
    m.customDepthMaterial = depthBySide.get(side)
  })
}

const noop = () => {}
type Mirror = THREE.Object3D & { isReflector: true; getRenderTarget: () => THREE.WebGLRenderTarget; getReflectionCamera?: (c: THREE.Camera) => THREE.Camera }
const isMirror = (o: THREE.Object3D): o is Mirror => !!(o as unknown as { isReflector?: boolean }).isReflector
const isRenderable = (o: THREE.Object3D) => (o as THREE.Mesh).isMesh || (o as THREE.Points).isPoints || (o as THREE.Line).isLine || (o as THREE.Sprite).isSprite

/**
 * Draw `only` (or the whole scene) once into a 1×1 scissor with culling and `visible` lifted, so their buffers /
 * textures are uploaded and the programs for this exact render state (lights, fog, shadows, tone mapping) exist.
 * With `only`, every other renderable is hidden for the pass; everything is restored afterwards.
 */
export function uploadPass(gl: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, only?: Iterable<THREE.Object3D>, target?: THREE.WebGLRenderTarget, ctx: Iterable<THREE.Object3D> = []) {
  const vis: [THREE.Object3D, boolean][] = [], culled: THREE.Object3D[] = [], mirrors: [THREE.Object3D, THREE.Object3D['onBeforeRender']][] = []
  // a mirror (three's Reflector) re-renders the whole scene into its own target from onBeforeRender: inside a warm pass
  // that would compile every reflected material's render-target variant at once (the 1 s stall) — skip it here, those
  // variants are warmed separately, a few units per frame (see Warmup.addTarget)
  scene.traverse((o) => { if (isMirror(o)) { mirrors.push([o, o.onBeforeRender]); o.onBeforeRender = noop } })
  const show = (o: THREE.Object3D) => { if (!o.visible) { vis.push([o, false]); o.visible = true } }
  // lights get the state the units' real frames have (PM-0817/0838): a lamp in a hidden group (a house's lamps, off until
  // you arrive) is on exactly when that group is shown — i.e. for units inside the group (their hidden ancestors) and for
  // the light context `ctx` (hidden nodes taken as shown: the lamps-on variant of the units around it). Every other light
  // in a hidden group stays off even if its group is shown for the pass (numPointLights is in the program key: MacBook,
  // up to 45 re-links in one pass when a batch's lamps came on for all of it). Callers group units by context.
  const on = new Set<THREE.Object3D>(ctx)
  if (only) for (const u of only) for (const p of hiddenAncestors(u)) on.add(p)
  const lit = (o: THREE.Object3D) => { if (!o.visible) return false; for (let p = o.parent; p; p = p.parent) if (!p.visible && !on.has(p)) return false; return true }
  const lightOff: THREE.Object3D[] = []
  scene.traverse((o) => { if ((o as THREE.Light).isLight && !lit(o)) lightOff.push(o) })
  for (const n of on) show(n)
  if (only) {
    const keep = new Set<THREE.Object3D>()
    for (const u of only) {
      u.traverse((c) => { keep.add(c); show(c); if (c.frustumCulled) { culled.push(c); c.frustumCulled = false } })
      for (let p = u.parent; p; p = p.parent) { keep.add(p); show(p) }
    }
    scene.traverse((o) => { if (!keep.has(o) && isRenderable(o) && o.visible) { vis.push([o, true]); o.visible = false } })
  } else {
    scene.traverse((o) => { if (!(o as THREE.Light).isLight) show(o); if (o.frustumCulled) { culled.push(o); o.frustumCulled = false } })
  }
  for (const l of lightOff) if (l.visible) { vis.push([l, true]); l.visible = false }
  const vp = gl.getViewport(new THREE.Vector4()), sc = gl.getScissor(new THREE.Vector4()), test = gl.getScissorTest(), rt0 = gl.getRenderTarget()
  const au = gl.shadowMap.autoUpdate
  try {
    // 1×1 stand-in: same program variant as the real target (linear output, no tone mapping); no shadow pass, as Reflector
    if (target) { gl.setRenderTarget(target); gl.shadowMap.autoUpdate = false }
    else { gl.setScissor(0, 0, 1, 1); gl.setScissorTest(true) }
    gl.render(scene, camera)
  } finally {
    if (target) { gl.setRenderTarget(rt0); gl.shadowMap.autoUpdate = au }
    gl.setScissor(sc); gl.setScissorTest(test); gl.setViewport(vp)
    for (const [o, f] of mirrors) o.onBeforeRender = f
    for (let i = vis.length - 1; i >= 0; i--) vis[i][0].visible = vis[i][1]
    for (const o of culled) o.frustumCulled = true
  }
}

type Unit = THREE.Object3D
const _c = new THREE.Vector3(), _s = new THREE.Sphere(), _m = new THREE.Matrix4(), _f = new THREE.Frustum()
/** visible itself and through all its parents */
const shown = (o: THREE.Object3D) => { for (let p: THREE.Object3D | null = o; p; p = p.parent) if (!p.visible) return false; return true }
/** the hidden ancestors of `o` (not `o` itself): its light context — the lamps in them are on whenever `o` is drawn */
function hiddenAncestors(o: THREE.Object3D) { const r: THREE.Object3D[] = []; for (let p = o.parent; p; p = p.parent) if (!p.visible) r.push(p); return r }
const ctxKey = (ns: THREE.Object3D[]) => ns.map((n) => n.id).join(',')
/** run `fn` with `nodes` shown (compileAsync gathers its lights from what is visible); restored afterwards */
function withShown<T>(nodes: THREE.Object3D[], fn: () => T): T {
  const hid = nodes.filter((n) => !n.visible); for (const n of hid) n.visible = true
  try { return fn() } finally { for (const n of hid) n.visible = false }
}
/** materials whose program depends on the lights (three: needsLights) */
const litMat = (m: THREE.Material) => { const x = m as THREE.Material & Record<string, boolean>; return !!(x.isMeshLambertMaterial || x.isMeshPhongMaterial || x.isMeshStandardMaterial || x.isMeshToonMaterial || x.isShadowMaterial || (x.isShaderMaterial && x.lights)) }
const isLit = (u: THREE.Object3D) => { const m = (u as THREE.Mesh).material; return !!m && (Array.isArray(m) ? m.some(litMat) : litMat(m)) }
/** world-space bounding radius of a renderable, its centre into `out` (0 without bounds) */
function radiusAt(u: Unit, out: THREE.Vector3) { _s.radius = 0; centre(u, out); return _s.radius }
/** world-space centre of a renderable (instanced chunks: their own bounds) */
function centre(u: Unit, out: THREE.Vector3) {
  const m = u as THREE.Mesh
  const bs = (m as unknown as { boundingSphere?: THREE.Sphere | null }).boundingSphere ?? (m.geometry ? (m.geometry.boundingSphere ?? (m.geometry.computeBoundingSphere(), m.geometry.boundingSphere)) : null)
  if (!bs) return u.getWorldPosition(out)
  return out.copy(_s.copy(bs).applyMatrix4(u.matrixWorld).center)
}

export interface WarmStats { generation: number; units: number; warmed: number; pending: number; variantPending: number; compiling: number; passes: number; passMs: number; tickMs: number; dupes: number; gatedFrames: number; done: boolean; nearDone: boolean; lampPending: number; lampWarmed: number }

/** One warm-up queue per renderer (the app has one Canvas). */
export class Warmup {
  gl: THREE.WebGLRenderer | null = null
  scene: THREE.Scene | null = null
  camera: THREE.Camera | null = null
  warm = new WeakSet<Unit>()                 // warmed in the current generation
  compiled = new WeakMap<Unit, number>()     // compileAsync resolved in the current generation, for the screen + this many targets
  compiling = new Set<Unit>()
  queue: Unit[] = []
  queued = new WeakSet<Unit>()
  requests: { root: THREE.Object3D; resolve: () => void }[] = []
  urgent = new WeakSet<Unit>()
  gated: Unit[] = []                          // units left out of the current frame (jump in flight, not warm yet)
  generation = 1
  stats: WarmStats = { generation: 1, units: 0, warmed: 0, pending: 0, variantPending: 0, compiling: 0, passes: 0, passMs: 0, tickMs: 0, dupes: 0, gatedFrames: 0, done: false, nearDone: false, lampPending: 0, lampWarmed: 0 }
  inPass = false
  frame = 0
  budgetMs = 4                                // per-frame upload budget (ms of CPU in the pass)
  cap = 8                                     // units per pass, adapted to the budget and to the real frame time
  private minDt = 0                           // recent fastest frame (s): the frame time without warm-up work
  fixedCap = 0                                // debug (?warmBudget=n): fixed units per pass outside jumps (slow warm-up for tests)
  boost = true                                // debug (?warmBoost=0): no jump boost, so a jump can land mid-warm-up (tests)
  lost = false
  /** render targets the scene is also drawn into (mirrors): 1×1 stand-ins whose program variants are warmed too */
  targets: { rt: THREE.WebGLRenderTarget; layers: () => THREE.Layers | null }[] = []
  private sources: THREE.WebGLRenderTarget[] = [] // the real targets: allocated by the warm-up, not on the mirror's first frame
  private warmList: Unit[] = []               // warmed units (for a target that shows up later)
  variantQueue: Unit[] = []                   // warm for the screen, not yet for every target
  private mirrors: Mirror[] = []
  private reflected = false                   // the mirrors' first real reflection is done (this generation)
  private liftAt = 0                          // when the loading screen could lift (nearDone)
  private lastInput = 0                       // last wheel / key / pointer / touch (noteInput)
  idleMs = 1500                               // no input for this long → idle
  afterLiftMs = 2000                          // and never this soon after the loading screen
  quietMs = 500                               // after an input: only on-screen units for this long
  private viewCam: THREE.Camera | null = null  // the view camera with a target's layers (lights are filtered by layers too: same key)
  private prime = true                        // next tick: an empty pass that allocates the render targets (shadow map)
  /** lamps in hidden groups (PM-0838): context key → the hidden nodes and the lamps' positions */
  private lamps = new Map<string, { ctx: THREE.Object3D[]; at: THREE.Vector3[] }>()
  lampM = 400                                 // lit units this close to a hidden lamp get its lamps-on variant (idle only)
  private lampDone = new WeakMap<Unit, Set<string>>()  // unit → lamp contexts warmed
  private lampBusy = new WeakMap<Unit, Set<string>>()  // compiling
  private lampReady: { u: Unit; key: string }[] = []   // compiled, pass pending
  private lampShadow = new Set<string>()                // lamp contexts whose shadow depth programs are warm

  attach(gl: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera) { this.gl = gl; this.scene = scene; this.camera = camera; this.scan() }

  /** forget all GPU work (context restored): every unit is warmed again, once */
  reset() {
    this.generation++; this.warm = new WeakSet(); this.compiled = new WeakMap(); this.compiling.clear()
    this.queue = []; this.queued = new WeakSet(); this.warmList = []; this.variantQueue = []; this.stats.warmed = 0; this.stats.done = false; this.stats.nearDone = false
    this.stats.generation = this.generation; this.prime = true; this.reflected = false
    this.lampDone = new WeakMap(); this.lampBusy = new WeakMap(); this.lampReady = []; this.lampShadow.clear(); this.stats.lampWarmed = 0
    this.scan()
  }

  /** find renderables that are not warm / queued yet (new GLBs, remounts) */
  scan() {
    const scene = this.scene; if (!scene) return
    let n = 0
    this.lamps.clear()
    scene.traverse((o) => {
      if ((o as THREE.Light).isLight && o.visible) {
        const ctx = hiddenAncestors(o)
        if (ctx.length) { const k = ctxKey(ctx), e = this.lamps.get(k) ?? { ctx, at: [] }; e.at.push(o.getWorldPosition(new THREE.Vector3())); this.lamps.set(k, e) }
      }
      if (!isRenderable(o)) return
      n++
      if (isMirror(o)) this.addMirror(o)
      if (this.warm.has(o) || this.queued.has(o)) return
      stableShadowDepth(o)
      this.queue.push(o); this.queued.add(o)
    })
    this.stats.units = n
  }

  /**
   * The scene is also drawn into `rt` (a mirror): every unit needs that render-target program variant too. Units warmed
   * from now on get it in their own pass; the ones already warm are re-run into the target a few per frame.
   */
  addTarget(rt: THREE.WebGLRenderTarget, layers: () => THREE.Layers | null = () => null) {
    if (this.sources.includes(rt)) return
    this.sources.push(rt)
    if (this.gl && !this.lost) this.gl.initRenderTarget(rt)
    const stand = new THREE.WebGLRenderTarget(1, 1, { type: rt.texture.type, samples: rt.samples, depthBuffer: rt.depthBuffer, stencilBuffer: rt.stencilBuffer })
    this.targets.push({ rt: stand, layers })
    this.pruneWarmList()
    this.variantQueue.push(...this.warmList)
  }
  /**
   * three's Reflector draws through its reflection camera (a clone of the view camera, made on first use). If the app
   * limits that camera's layers (only some objects reflected), only units on those layers need the mirror variant:
   * fewer programs to warm and a cheaper mirror every frame. Read per frame, so layers set later are honoured.
   */
  addMirror(m: Mirror) {
    if (!this.mirrors.includes(m)) this.mirrors.push(m)
    this.addTarget(m.getRenderTarget(), () => (m.getReflectionCamera && this.camera ? m.getReflectionCamera(this.camera).layers : null))
  }
  /** does unit `u` show up in target `t` (its camera's layers; no layers info → everything) */
  private inTarget(u: Unit, t: { layers: () => THREE.Layers | null }) { const l = t.layers(); return !l || u.layers.test(l) }
  /** the camera a target is drawn with, as far as programs care: the view camera with the target's layers */
  private camFor(t: { layers: () => THREE.Layers | null }, camera: THREE.Camera) {
    const l = t.layers(); if (!l || l.mask === camera.layers.mask) return camera
    const c = this.viewCam ??= camera.clone()
    c.copy(camera as never); c.layers.mask = l.mask; c.updateMatrixWorld()
    return c
  }

  /**
   * Debug (?debug): log every shader program linked OUTSIDE the warm-up's passes (= on a frame people see) with the
   * render state that goes into its key and its difference to the closest program the warm-up did build. `misses`.
   */
  misses: { t: number; name: string; rt: boolean; toneMapping: number; outputColorSpace: string; cameraLayers: number; env: string | null; fog: string | null; lights: number; diff: string }[] = []
  watchMisses() {
    const gl = this.gl; if (!gl || (gl as unknown as { __watched?: boolean }).__watched) return
    ;(gl as unknown as { __watched?: boolean }).__watched = true
    const r0 = gl.render.bind(gl), t0 = performance.now(), mine = new Set<unknown>()
    type P = { cacheKey: string; name: string }
    gl.render = (sc, cam) => {
      const n0 = gl.info.programs?.length ?? 0, inPass = this.inPass
      const st = { rt: !!gl.getRenderTarget(), toneMapping: gl.toneMapping, outputColorSpace: gl.outputColorSpace, cameraLayers: cam.layers.mask,
        env: (sc as THREE.Scene).environment ? (sc as THREE.Scene).environment!.uuid.slice(0, 8) : null, fog: (sc as THREE.Scene).fog ? (sc as THREE.Scene).fog!.constructor.name : null }
      let lights = 0; sc.traverseVisible((o) => { if ((o as THREE.Light).isLight && o.layers.test(cam.layers)) lights++ })
      r0(sc, cam)
      const all = (gl.info.programs ?? []) as unknown as P[]
      for (const p of all.slice(n0)) {
        if (inPass) { mine.add(p); continue }
        const parts = p.cacheKey.split(','); let best: string[] | null = null, bd = 1e9
        for (const q0 of mine) { const q = (q0 as P).cacheKey.split(','); if (q.length !== parts.length) continue; const dd = parts.filter((x, i) => x !== q[i]).length; if (dd < bd) { bd = dd; best = q } }
        const diff = best ? parts.map((x, i) => (x !== best![i] ? `${i}:${best![i]}→${x}` : '')).filter(Boolean).join(' ') : 'no warm-up program of this shape'
        if (this.misses.length < 300) this.misses.push({ t: Math.round(performance.now() - t0), name: p.name, ...st, lights, diff })
      }
    }
  }

  /** the user touched the controls (Prewarm listens): mirror work waits for the next idle moment */
  noteInput() { this.lastInput = performance.now() }
  private idle() { const t = performance.now(); return this.stats.nearDone && t - this.liftAt > this.afterLiftMs && t - this.lastInput > this.idleMs }
  private inScene(o: THREE.Object3D) { let p: THREE.Object3D = o; while (p.parent) p = p.parent; return p === this.scene }

  /** drop units that left the scene (unmounted chunks) so the list doesn't keep them alive */
  private pruneWarmList() { const sc = this.scene; this.warmList = this.warmList.filter((u) => { let p: THREE.Object3D | null = u; while (p.parent) p = p.parent; return p === sc }) }

  /** resolves once every renderable under `root` is warm (re-checked after a context restore) */
  request(root: THREE.Object3D) {
    root.traverse((o) => { if (isRenderable(o)) this.urgent.add(o) })
    return new Promise<void>((resolve) => { this.requests.push({ root, resolve }); this.scan() })
  }

  private allWarm(root: THREE.Object3D) { let ok = true; root.traverse((o) => { if (ok && isRenderable(o) && !this.warm.has(o)) ok = false }); return ok }

  /** start compileAsync for `u`'s screen variant (+ each target's, render target bound: it's in the key); → [jobs, layered camera used] */
  private compileFor(u: Unit, targets: boolean): [Promise<unknown>[], boolean] {
    const gl = this.gl!, scene = this.scene!, camera = this.camera!
    const jobs: Promise<unknown>[] = [gl.compileAsync(u, camera, scene)], rt0 = gl.getRenderTarget()
    let layered = false
    if (targets) for (const t of this.targets) if (this.inTarget(u, t)) { const c = this.camFor(t, camera); layered ||= c !== camera; gl.setRenderTarget(t.rt); jobs.push(gl.compileAsync(u, c, scene)) }
    gl.setRenderTarget(rt0)
    return [jobs, layered]
  }
  /** target passes for `tgt`, then a screen pass for `scr`, in light context `ctx`; → layered camera used */
  private passes(tgt: Unit[], scr: Unit[], ctx: THREE.Object3D[] = []) {
    const gl = this.gl!, scene = this.scene!, camera = this.camera!
    let layered = false
    for (const t of this.targets) {
      const us = tgt.filter((u) => this.inTarget(u, t)), c = this.camFor(t, camera)
      if (us.length) { uploadPass(gl, scene, c, us, t.rt, ctx); layered ||= c !== camera }
    }
    if (scr.length) uploadPass(gl, scene, camera, scr, undefined, ctx)
    return layered
  }

  private lampSig = ''                         // warmList length + lamp contexts when nothing was left to do
  /** lamps-on variants (see step 3c): passes for what compiled since the last frame, then the next few compiles */
  private warmLamps(gen: number, nT: number, moversOnly = false) {
    const sig = this.warmList.length + '|' + [...this.lamps.keys()].join(';')
    if (sig === this.lampSig && !this.lampReady.length) return
    const gl = this.gl!, scene = this.scene!, camera = this.camera!
    const ready = this.lampReady; this.lampReady = []
    const byKey = new Map<string, Unit[]>()
    for (const r of ready) if (this.inScene(r.u)) { let l = byKey.get(r.key); if (!l) byKey.set(r.key, l = []); l.push(r.u) }
    let starts = 8, pending = 0, busy = 0
    this.inPass = true
    const p0 = performance.now()
    try {
      for (const [k, us] of byKey) {
        const L = this.lamps.get(k)
        if (L) this.passes(us, us, L.ctx)
        for (const u of us) { let d = this.lampDone.get(u); if (!d) this.lampDone.set(u, d = new Set()); d.add(k); this.stats.lampWarmed++ }
      }
      for (const [k, L] of this.lamps) for (const u of this.warmList) {
        // units inside a hidden group already have their own context (its lamps on); lights don't matter to unlit ones
        if (this.lampDone.get(u)?.has(k) || !isLit(u) || hiddenAncestors(u).length) continue
        // the rider (skinned) travels to the lamps: its distance now says nothing, and it must be ready on a jump too
        const mover = !!(u as THREE.SkinnedMesh).isSkinnedMesh; if (moversOnly && !mover) continue
        if (this.lampBusy.get(u)?.has(k)) { busy++; continue }
        // distance to the unit's bounds, not its centre: a road / terrain chunk centred far away can pass right by the lamp
        const r = radiusAt(u, _c); if (!mover && !L.at.some((a) => a.distanceTo(_c) - r < this.lampM)) continue
        pending++
        if (starts-- <= 0) continue
        let b = this.lampBusy.get(u); if (!b) this.lampBusy.set(u, b = new Set()); b.add(k)
        const [jobs] = withShown(L.ctx, () => this.compileFor(u, nT > 0))
        Promise.all(jobs).catch(() => {}).finally(() => {
          if (gen !== this.generation) return
          this.lampBusy.get(u)?.delete(k); this.lampReady.push({ u, key: k })
        })
      }
      // shadow depth programs: three's shadow pass runs with the light setup of the PREVIOUS render, so on the frame after
      // the lamps come on every kind of caster links a depth program for the new light count. Once per context, when
      // its lit units are done: two lamps-on passes in a row over one caster of each kind (depth material, instancing).
      let shadows = false
      if (!moversOnly && !pending && !busy && !byKey.size) for (const [k, L] of this.lamps) {
        if (this.lampShadow.has(k)) continue
        const kinds = new Map<string, Unit>()
        for (const u of this.warmList) if (u.castShadow && !hiddenAncestors(u).length) {
          const m = u as THREE.Mesh & { isInstancedMesh?: boolean; isSkinnedMesh?: boolean; isBatchedMesh?: boolean }
          const kk = `${m.customDepthMaterial?.id ?? '-'}|${!!m.isInstancedMesh}|${!!m.isSkinnedMesh}|${!!m.isBatchedMesh}|${!!m.morphTargetInfluences}`
          if (!kinds.has(kk)) kinds.set(kk, u)
        }
        const us = [...kinds.values()]
        uploadPass(gl, scene, camera, us, undefined, L.ctx); uploadPass(gl, scene, camera, us, undefined, L.ctx)
        this.lampShadow.add(k); shadows = true
      }
      // compiled / drawn with the lamps on: put the frame's light setup back (see the screen pass in step 2)
      if (byKey.size || starts < 8 || shadows) uploadPass(gl, scene, camera, [])
      if (shadows) busy++ // one more frame: the restore above ran its shadow pass with the lamps' setup too
    } finally { this.inPass = false }
    if (byKey.size || starts < 8) { this.stats.passes++; this.stats.passMs += performance.now() - p0 }
    for (const k of this.lamps.keys()) if (!this.lampShadow.has(k)) busy++
    this.stats.lampPending = pending + busy
    this.lampSig = !moversOnly && pending + busy === 0 ? sig : ''
  }

  /** restore units left out of the previous frame (call first thing every frame) */
  ungate() { for (const u of this.gated) u.visible = true; this.gated = [] }

  /**
   * One frame of work, right before the normal render. `focus` = where the bike is (or the jump destination while
   * `jumping`); `nearM` = radius that has to be warm before the loading screen may lift.
   */
  tick(focus: THREE.Vector3, bike: THREE.Vector3, jumping: boolean, nearM: number, dt = 0) {
    const t0 = performance.now()
    try { this.step(focus, bike, jumping, nearM, dt) } finally { this.stats.tickMs += performance.now() - t0 }
  }
  private step(focus: THREE.Vector3, bike: THREE.Vector3, jumping: boolean, nearM: number, dt: number) {
    const fast = jumping && this.boost
    const gl = this.gl, scene = this.scene, camera = this.camera
    if (!gl || !scene || !camera || this.lost || gl.getContext().isContextLost()) return
    this.frame++
    if (this.frame % 120 === 0) this.pruneWarmList()
    this.scan() // every frame (one traverse, ~0.1 ms): anything mounted since the last frame is queued + gated before it can draw cold
    const gen = this.generation
    // GPU-side feedback: the pass budget only sees CPU time; texture / buffer uploads and shader links finish on the GPU
    // and show up as a long NEXT frame. A frame well over the recent fastest one → halve the batch (MacBook: 135–250 ms
    // frames right after the loading screen with a CPU-only budget).
    let slow = false
    if (dt > 0) {
      this.minDt = this.minDt ? Math.min(this.minDt * 1.01, dt) : dt
      slow = dt > this.minDt * 1.5 + 0.008
      if (slow && this.stats.nearDone) this.cap = Math.max(2, this.cap >> 1)
    }
    if (this.prime) { // shadow-map render target etc.: allocated by the warm-up, not by the first normal frame after a restore
      this.prime = false; this.inPass = true
      try { uploadPass(gl, scene, camera, []); for (const rt of this.sources) gl.initRenderTarget(rt) } finally { this.inPass = false }
    }

    // priority: on screen now (the normal render would otherwise compile / upload it this very frame) → requested (a GLB
    // waiting to be shown) → nearest to the focus (the bike, or the jump destination)
    camera.updateMatrixWorld(); _m.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); _f.setFromProjectionMatrix(_m)
    const d = new Map<Unit, number>(), inView = new Set<Unit>(), near = new Set<Unit>()
    const boot = !this.stats.nearDone // behind the loading screen: what is on screen (+ nearM) at full speed, nothing else
    for (const u of this.queue) {
      const v = shown(u) && (!u.frustumCulled || _f.intersectsObject(u))
      if (v) inView.add(u)
      if (boot && (v || centre(u, _c).distanceTo(bike) < nearM)) near.add(u)
      d.set(u, (v && !fast ? -2e9 : 0) + (this.urgent.has(u) ? -1e9 : 0) + centre(u, _c).distanceTo(focus))
    }
    this.queue.sort((a, b) => d.get(a)! - d.get(b)!)

    // 1. start async compiles for the next units (cheap: shared materials resolve at once)
    // (boot: what is on screen, at once and synchronously — the same work the plain first frame did before the warm-up
    //  existed; everything else follows after the loading screen, a few units per frame)
    const inFlight = boot ? Infinity : fast ? 96 : 32
    let starts = boot ? Infinity : fast ? 24 : 8 // new compiles per frame: their synchronous part is on this frame too
    // mirror work (render-target variants, the first real reflection) has a fixed cost per pass on the MacBook (66–212 ms,
    // 240–450 ms for the first reflection): only while jumping (the flight hides it) or once the page has been idle a
    // while — never in the first seconds after the loading screen (PM-0734)
    const nT = this.targets.length, mirrorOk = nT > 0 && (fast || this.idle())
    // right after an input the next frames must answer it (MacBook: first wheel answered in 270 ms vs 66 ms without the
    // warm-up): only what is on screen (it would be left out otherwise) for a short while
    const quiet = !boot && !fast && performance.now() - this.lastInput < this.quietMs
    const skip = (u: Unit) => quiet && !inView.has(u)
    const screenReady = (u: Unit) => this.compiled.has(u), allReady = (u: Unit) => (this.compiled.get(u) ?? -1) >= nT
    let other = false // something was compiled / drawn through a layer-limited camera this tick (see the screen pass below)
    for (const list of mirrorOk ? [this.queue, this.variantQueue] : [this.queue]) for (const u of list) {
      if (this.compiling.size >= inFlight) break
      if (boot || skip(u) || this.compiling.has(u) || (mirrorOk ? allReady(u) : screenReady(u))) continue
      if (starts-- <= 0) break
      this.compiling.add(u)
      // the screen variant, plus each target's (render target bound during the synchronous part: it's in the program key),
      // with the unit's own light context (a unit in a hidden group is drawn with that group's lamps on)
      const anc = hiddenAncestors(u), n = mirrorOk ? nT : 0
      other ||= anc.length > 0 // compiled with other lights: the screen pass below puts the frame's light setup back
      const [jobs, layered] = withShown(anc, () => this.compileFor(u, mirrorOk)); other ||= layered
      Promise.all(jobs).catch(() => {}).finally(() => {
        if (gen !== this.generation) return
        this.compiling.delete(u); this.compiled.set(u, Math.max(this.compiled.get(u) ?? -1, n))
      })
    }

    // 2. upload compiled units in priority order, within the frame budget
    const max = boot ? Infinity : fast ? Math.max(this.cap, 96) : this.fixedCap || this.cap, batch: Unit[] = []
    // a mirror waits until everything it can reflect has its render-target variant (its first frame draws them all)
    const hold = this.variantQueue.length > 0 || (nT > 0 && !this.reflected)
    for (const u of this.queue) { if (batch.length >= max) break; if ((boot ? near.has(u) : screenReady(u) && !skip(u)) && !(hold && isMirror(u))) batch.push(u) }
    const back: Unit[] = []
    if (mirrorOk) this.variantQueue = this.variantQueue.filter((u) => { if (back.length >= max - batch.length || !allReady(u)) return true; if (this.warm.has(u)) back.push(u); return false })
    const both = mirrorOk ? batch.filter(allReady) : [] // warmed for the screen and every target in one go
    if (batch.length || back.length || other) {
      this.inPass = true
      const p0 = performance.now()
      try {
        // one set of passes per light context (units inside a hidden group: its lamps on), the plain context last
        const groups = new Map<string, { scr: Unit[]; tgt: Unit[] }>(), g = (u: Unit) => { const k = ctxKey(hiddenAncestors(u)); let e = groups.get(k); if (!e) groups.set(k, e = { scr: [], tgt: [] }); return e }
        for (const u of batch) g(u).scr.push(u)
        for (const u of [...both, ...back]) g(u).tgt.push(u)
        const plain = groups.get('') ?? { scr: [], tgt: [] }; groups.delete('')
        for (const e of groups.values()) { other = true; this.passes(e.tgt, e.scr) }
        // the screen pass goes last: three keeps the light setup of the last render / compile for the next frame's shadow
        // pass (it runs before the lights are set up), so a layer-limited camera (fewer lights) must not be the last one
        other = this.passes(plain.tgt, []) || other
        if (plain.scr.length || other) uploadPass(gl, scene, camera, plain.scr)
      } finally { this.inPass = false }
      const ms = performance.now() - p0 // over budget → smaller batches next frame, well under → bigger
      if (!boot) this.cap = ms > this.budgetMs ? Math.max(2, this.cap >> 1) : ms < this.budgetMs / 2 && !slow ? Math.min(64, this.cap + 2) : this.cap
      this.stats.passes++; this.stats.passMs += ms
      const bothSet = new Set(both)
      for (const u of batch) {
        if (this.warm.has(u)) this.stats.dupes++
        this.warm.add(u); this.warmList.push(u); this.queued.delete(u); this.stats.warmed++
        if (nT > 0 && !bothSet.has(u)) this.variantQueue.push(u) // the mirror variant comes later (idle / a jump)
      }
      const set = new Set(batch); this.queue = this.queue.filter((u) => !set.has(u))
    }


    // 3. units that aren't warm yet sit this frame out: drawing them would compile / upload inside the frame (the stall).
    //    Normally nothing is left by the time it comes into view (on-screen units go first); it only bites right after a
    //    context restore and during a jump that outruns the warm-up — a pop-in instead of a freeze.
    for (const u of this.queue) if (u.visible) { u.visible = false; this.gated.push(u); this.stats.gatedFrames++ }

    // 3b. the mirror's first real reflection (render target first use: 108 ms, whole first reflection 240–450 ms on the
    //     MacBook): once every variant is warm (only mirrors left in the queue), in an idle moment or a jump, before the
    //     mirror is ever shown. Runs after the gating above, so nothing cold is drawn into it.
    if (mirrorOk && !this.reflected && this.variantQueue.length === 0 && this.queue.every(isMirror)) {
      this.inPass = true
      const p0 = performance.now()
      try {
        for (const m of this.mirrors) if (this.inScene(m)) {
          const f = m as Mirror & { forceUpdate?: boolean; geometry?: THREE.BufferGeometry; material?: THREE.Material }
          f.forceUpdate = true // render even if it faces away from the camera right now (three's Reflector honours this)
          const vis = m.visible // Reflector sets itself visible again at the end; it may be gated (hidden) right now
          try { m.onBeforeRender(gl, scene, camera, f.geometry as THREE.BufferGeometry, f.material as THREE.Material, null as unknown as THREE.Group) } finally { m.visible = vis }
        }
        // called outside a render, the reflection used the top-level light setup: put the view camera's back (see the
        // screen pass above), or the next shadow pass links programs for the reflection camera's lights
        uploadPass(gl, scene, camera, [])
      } finally { this.inPass = false }
      this.reflected = true; this.stats.passes++; this.stats.passMs += performance.now() - p0
    }

    // 3c. lamps-on variants (PM-0838): a lamp in a hidden group comes on when you arrive, and every lit unit drawn then
    //     needs a program for the extra lights. Only once everything else is warm and the page is idle (never on the way
    //     to the loading screen, while riding or in a jump), only lit units near the lamps, a few per frame.
    const full = this.stats.done && this.idle()
    if (this.lamps.size && (full || fast)) this.warmLamps(gen, nT, !full)

    // 4. bookkeeping
    this.requests = this.requests.filter((r) => { if (!this.allWarm(r.root)) return true; r.resolve(); return false })
    this.stats.pending = this.queue.length; this.stats.compiling = this.compiling.size
    if (!this.stats.nearDone) {
      // everything on screen (+ nearM); a held mirror doesn't count (it waits for an idle moment, shown later)
      this.stats.nearDone = !this.queue.some((u) => !(hold && isMirror(u)) && (inView.has(u) || centre(u, _c).distanceTo(bike) < nearM))
      if (this.stats.nearDone) this.liftAt = performance.now()
    }
    this.stats.variantPending = this.variantQueue.length
    this.stats.done = this.queue.length === 0 && this.variantQueue.length === 0 && (nT === 0 || this.reflected)
  }
}

export const warmup = new Warmup()
