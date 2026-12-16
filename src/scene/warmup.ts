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
 * - order: nearest to the bike first (the loading screen lifts once the start area is done), then outwards; during a
 *   chapter jump / Skip the destination goes first. A per-frame time budget keeps each frame short.
 * - units added later (a landmark GLB that arrives after the loading screen) are found by a periodic rescan;
 *   `request(root)` lets their owner wait until they are warm before showing them (no first-frame stall).
 * - units that are not warm yet are left out of the frame (drawing them would stall it). Normally none are on screen
 *   (on-screen units are warmed first); right after a context restore or a jump that outruns the warm-up they pop in a
 *   few frames later instead of freezing the frame. Nothing is left out once everything is warm.
 * - context lost → restored: everything on the GPU is gone, so all units are warmed again (once).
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

const isRenderable = (o: THREE.Object3D) => (o as THREE.Mesh).isMesh || (o as THREE.Points).isPoints || (o as THREE.Line).isLine || (o as THREE.Sprite).isSprite

/**
 * Draw `only` (or the whole scene) once into a 1×1 scissor with culling and `visible` lifted, so their buffers /
 * textures are uploaded and the programs for this exact render state (lights, fog, shadows, tone mapping) exist.
 * With `only`, every other renderable is hidden for the pass; everything is restored afterwards.
 */
export function uploadPass(gl: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, only?: Iterable<THREE.Object3D>) {
  const vis: [THREE.Object3D, boolean][] = [], culled: THREE.Object3D[] = []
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
  const vp = gl.getViewport(new THREE.Vector4()), sc = gl.getScissor(new THREE.Vector4()), test = gl.getScissorTest()
  try {
    gl.setScissor(0, 0, 1, 1); gl.setScissorTest(true)
    gl.render(scene, camera)
  } finally {
    gl.setScissor(sc); gl.setScissorTest(test); gl.setViewport(vp)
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

export interface WarmStats { generation: number; units: number; warmed: number; pending: number; compiling: number; passes: number; dupes: number; gatedFrames: number; done: boolean; nearDone: boolean }

/** One warm-up queue per renderer (the app has one Canvas). */
export class Warmup {
  gl: THREE.WebGLRenderer | null = null
  scene: THREE.Scene | null = null
  camera: THREE.Camera | null = null
  warm = new WeakSet<Unit>()                 // warmed in the current generation
  compiled = new WeakSet<Unit>()             // compileAsync resolved in the current generation
  compiling = new Set<Unit>()
  queue: Unit[] = []
  queued = new WeakSet<Unit>()
  requests: { root: THREE.Object3D; resolve: () => void }[] = []
  urgent = new WeakSet<Unit>()
  gated: Unit[] = []                          // units left out of the current frame (jump in flight, not warm yet)
  generation = 1
  stats: WarmStats = { generation: 1, units: 0, warmed: 0, pending: 0, compiling: 0, passes: 0, dupes: 0, gatedFrames: 0, done: false, nearDone: false }
  inPass = false
  frame = 0
  budgetMs = 4                                // per-frame upload budget (ms of CPU in the pass)
  cap = 24                                    // units per pass, adapted to the budget
  fixedCap = 0                                // debug (?warmBudget=n): fixed units per pass outside jumps (slow warm-up for tests)
  lost = false
  private prime = true                        // next tick: an empty pass that allocates the render targets (shadow map)

  attach(gl: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera) { this.gl = gl; this.scene = scene; this.camera = camera; this.scan() }

  /** forget all GPU work (context restored): every unit is warmed again, once */
  reset() {
    this.generation++; this.warm = new WeakSet(); this.compiled = new WeakSet(); this.compiling.clear()
    this.queue = []; this.queued = new WeakSet(); this.stats.warmed = 0; this.stats.done = false; this.stats.nearDone = false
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
      if (this.warm.has(o) || this.queued.has(o)) return
      stableShadowDepth(o)
      this.queue.push(o); this.queued.add(o)
    })
    this.stats.units = n
  }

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
   * `fast`); `nearM` = radius that has to be warm before the loading screen may lift.
   */
  tick(focus: THREE.Vector3, bike: THREE.Vector3, fast: boolean, nearM: number) {
    const gl = this.gl, scene = this.scene, camera = this.camera
    if (!gl || !scene || !camera || this.lost || gl.getContext().isContextLost()) return
    this.frame++
    this.scan() // every frame (one traverse, ~0.1 ms): anything mounted since the last frame is queued + gated before it can draw cold
    const gen = this.generation
    if (this.prime) { // shadow-map render target etc.: allocated by the warm-up, not by the first normal frame after a restore
      this.prime = false; this.inPass = true
      try { uploadPass(gl, scene, camera, []) } finally { this.inPass = false }
    }

    // priority: on screen now (the normal render would otherwise compile / upload it this very frame) → requested (a GLB
    // waiting to be shown) → nearest to the focus (the bike, or the jump destination)
    camera.updateMatrixWorld(); _m.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); _f.setFromProjectionMatrix(_m)
    const d = new Map<Unit, number>(), inView = new Set<Unit>()
    for (const u of this.queue) {
      const v = shown(u) && (!u.frustumCulled || _f.intersectsObject(u))
      if (v) inView.add(u)
      d.set(u, (v && !fast ? -2e9 : 0) + (this.urgent.has(u) ? -1e9 : 0) + centre(u, _c).distanceTo(focus))
    }
    this.queue.sort((a, b) => d.get(a)! - d.get(b)!)

    // 1. start async compiles for the next units (cheap: shared materials resolve at once)
    const inFlight = fast ? 96 : 32
    for (const u of this.queue) {
      if (this.compiling.size >= inFlight) break
      if (this.compiled.has(u) || this.compiling.has(u)) continue
      this.compiling.add(u)
      gl.compileAsync(u, camera, scene).catch(() => {}).finally(() => {
        if (gen !== this.generation) return
        this.compiling.delete(u); this.compiled.add(u)
      })
    }

    // 2. upload compiled units in priority order, within the frame budget
    const max = fast ? Math.max(this.cap, 96) : this.fixedCap || this.cap, batch: Unit[] = []
    for (const u of this.queue) { if (batch.length >= max) break; if (this.compiled.has(u)) batch.push(u) }
    if (batch.length) {
      this.inPass = true
      const p0 = performance.now()
      try { uploadPass(gl, scene, camera, batch) } finally { this.inPass = false }
      const ms = performance.now() - p0 // over budget → smaller batches next frame, well under → bigger
      this.cap = ms > this.budgetMs ? Math.max(4, this.cap >> 1) : ms < this.budgetMs / 2 ? Math.min(128, this.cap + 8) : this.cap
      this.stats.passes++
      for (const u of batch) { if (this.warm.has(u)) this.stats.dupes++; this.warm.add(u); this.queued.delete(u); this.stats.warmed++ }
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
    this.stats.done = this.queue.length === 0
  }
}

export const warmup = new Warmup()
