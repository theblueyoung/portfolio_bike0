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
export function uploadPass(gl: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, only?: Iterable<THREE.Object3D>, target?: THREE.WebGLRenderTarget) {
  const vis: [THREE.Object3D, boolean][] = [], culled: THREE.Object3D[] = [], mirrors: [THREE.Object3D, THREE.Object3D['onBeforeRender']][] = []
  // a mirror (three's Reflector) re-renders the whole scene into its own target from onBeforeRender: inside a warm pass
  // that would compile every reflected material's render-target variant at once (the 1 s stall) — skip it here, those
  // variants are warmed separately, a few units per frame (see Warmup.addTarget)
  scene.traverse((o) => { if (isMirror(o)) { mirrors.push([o, o.onBeforeRender]); o.onBeforeRender = noop } })
  const show = (o: THREE.Object3D) => { if (!o.visible) { vis.push([o, false]); o.visible = true } }
  if (only) {
    const keep = new Set<THREE.Object3D>()
    for (const u of only) {
      u.traverse((c) => { keep.add(c); show(c); if (c.frustumCulled) { culled.push(c); c.frustumCulled = false } })
      for (let p = u.parent; p; p = p.parent) { keep.add(p); show(p) }
    }
    scene.traverse((o) => { if (!keep.has(o) && isRenderable(o) && o.visible) { vis.push([o, true]); o.visible = false } })
  } else {
    scene.traverse((o) => { show(o); if (o.frustumCulled) { culled.push(o); o.frustumCulled = false } })
  }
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
/** world-space centre of a renderable (instanced chunks: their own bounds) */
function centre(u: Unit, out: THREE.Vector3) {
  const m = u as THREE.Mesh
  const bs = (m as unknown as { boundingSphere?: THREE.Sphere | null }).boundingSphere ?? (m.geometry ? (m.geometry.boundingSphere ?? (m.geometry.computeBoundingSphere(), m.geometry.boundingSphere)) : null)
  if (!bs) return u.getWorldPosition(out)
  return out.copy(_s.copy(bs).applyMatrix4(u.matrixWorld).center)
}

export interface WarmStats { generation: number; units: number; warmed: number; pending: number; variantPending: number; compiling: number; passes: number; passMs: number; tickMs: number; dupes: number; gatedFrames: number; done: boolean; nearDone: boolean }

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
  stats: WarmStats = { generation: 1, units: 0, warmed: 0, pending: 0, variantPending: 0, compiling: 0, passes: 0, passMs: 0, tickMs: 0, dupes: 0, gatedFrames: 0, done: false, nearDone: false }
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
  private viewCam: THREE.Camera | null = null  // the view camera with a target's layers (lights are filtered by layers too: same key)
  private prime = true                        // next tick: an empty pass that allocates the render targets (shadow map)

  attach(gl: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera) { this.gl = gl; this.scene = scene; this.camera = camera; this.scan() }

  /** forget all GPU work (context restored): every unit is warmed again, once */
  reset() {
    this.generation++; this.warm = new WeakSet(); this.compiled = new WeakMap(); this.compiling.clear()
    this.queue = []; this.queued = new WeakSet(); this.warmList = []; this.variantQueue = []; this.stats.warmed = 0; this.stats.done = false; this.stats.nearDone = false
    this.stats.generation = this.generation; this.prime = true
    this.scan()
  }

  /** find renderables that are not warm / queued yet (new GLBs, remounts) */
  scan() {
    const scene = this.scene; if (!scene) return
    let n = 0
    scene.traverse((o) => {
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

  /** drop units that left the scene (unmounted chunks) so the list doesn't keep them alive */
  private pruneWarmList() { const sc = this.scene; this.warmList = this.warmList.filter((u) => { let p: THREE.Object3D | null = u; while (p.parent) p = p.parent; return p === sc }) }

  /** resolves once every renderable under `root` is warm (re-checked after a context restore) */
  request(root: THREE.Object3D) {
    root.traverse((o) => { if (isRenderable(o)) this.urgent.add(o) })
    return new Promise<void>((resolve) => { this.requests.push({ root, resolve }); this.scan() })
  }

  private allWarm(root: THREE.Object3D) { let ok = true; root.traverse((o) => { if (ok && isRenderable(o) && !this.warm.has(o)) ok = false }); return ok }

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
    const nT = this.targets.length, ready = (u: Unit) => (this.compiled.get(u) ?? -1) >= nT
    let other = false // something was compiled / drawn through a layer-limited camera this tick (see the screen pass below)
    for (const list of [this.queue, this.variantQueue]) for (const u of list) {
      if (this.compiling.size >= inFlight) break
      if (boot || ready(u) || this.compiling.has(u)) continue
      if (starts-- <= 0) break
      this.compiling.add(u)
      // the screen variant, plus each target's (render target bound during the synchronous part: it's in the program key)
      const jobs = [gl.compileAsync(u, camera, scene)], rt0 = gl.getRenderTarget()
      for (const t of this.targets) if (this.inTarget(u, t)) { const c = this.camFor(t, camera); other ||= c !== camera; gl.setRenderTarget(t.rt); jobs.push(gl.compileAsync(u, c, scene)) }
      gl.setRenderTarget(rt0)
      Promise.all(jobs).catch(() => {}).finally(() => {
        if (gen !== this.generation) return
        this.compiling.delete(u); this.compiled.set(u, Math.max(this.compiled.get(u) ?? -1, nT))
      })
    }

    // 2. upload compiled units in priority order, within the frame budget
    const max = boot ? Infinity : fast ? Math.max(this.cap, 96) : this.fixedCap || this.cap, batch: Unit[] = []
    // a mirror waits until everything it can reflect has its render-target variant (its first frame draws them all)
    const hold = this.variantQueue.length > 0
    for (const u of this.queue) { if (batch.length >= max) break; if ((boot ? near.has(u) : ready(u)) && !(hold && isMirror(u))) batch.push(u) }
    const back: Unit[] = []
    this.variantQueue = this.variantQueue.filter((u) => { if (back.length >= max - batch.length || !ready(u)) return true; if (this.warm.has(u)) back.push(u); return false })
    if (batch.length || back.length || other) {
      this.inPass = true
      const p0 = performance.now()
      try {
        for (const t of this.targets) {
          const us = [...batch, ...back].filter((u) => this.inTarget(u, t)), c = this.camFor(t, camera)
          if (us.length) { uploadPass(gl, scene, c, us, t.rt); other ||= c !== camera }
        }
        // the screen pass goes last: three keeps the light setup of the last render / compile for the next frame's shadow
        // pass (it runs before the lights are set up), so a layer-limited camera (fewer lights) must not be the last one
        if (batch.length || other) uploadPass(gl, scene, camera, batch)
      } finally { this.inPass = false }
      const ms = performance.now() - p0 // over budget → smaller batches next frame, well under → bigger
      if (!boot) this.cap = ms > this.budgetMs ? Math.max(2, this.cap >> 1) : ms < this.budgetMs / 2 && !slow ? Math.min(64, this.cap + 2) : this.cap
      this.stats.passes++; this.stats.passMs += ms
      for (const u of batch) { if (this.warm.has(u)) this.stats.dupes++; this.warm.add(u); this.warmList.push(u); this.queued.delete(u); this.stats.warmed++ }
      const set = new Set(batch); this.queue = this.queue.filter((u) => !set.has(u))
    }

    // 3. units that aren't warm yet sit this frame out: drawing them would compile / upload inside the frame (the stall).
    //    Normally nothing is left by the time it comes into view (on-screen units go first); it only bites right after a
    //    context restore and during a jump that outruns the warm-up — a pop-in instead of a freeze.
    for (const u of this.queue) if (u.visible) { u.visible = false; this.gated.push(u); this.stats.gatedFrames++ }

    // 4. bookkeeping
    this.requests = this.requests.filter((r) => { if (!this.allWarm(r.root)) return true; r.resolve(); return false })
    this.stats.pending = this.queue.length; this.stats.compiling = this.compiling.size
    if (!this.stats.nearDone) this.stats.nearDone = !this.queue.some((u) => inView.has(u) || centre(u, _c).distanceTo(bike) < nearM) // everything on screen + around the start
    this.stats.variantPending = this.variantQueue.length
    this.stats.done = this.queue.length === 0 && this.variantQueue.length === 0
  }
}

export const warmup = new Warmup()
