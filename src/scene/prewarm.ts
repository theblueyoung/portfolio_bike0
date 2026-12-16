import * as THREE from 'three'

/**
 * Prewarm (PM-JUMP-L): do the GPU work of every part of the journey once, behind the loading screen, so a chapter
 * jump / Skip / the Sydney flight never has to compile a shader or upload a buffer on the frame it arrives.
 * Without it, the first frame that sees a far chapter uploads its geometry (~210 buffers for 02) and the flight's
 * first frame compiles the airliner's programs (05 → 08: +3), which on a real GPU stalled 720 / 605 ms.
 *
 * 1. `compileAsync`: every material in the scene, visible or not, with the scene's real lights / fog / shadows
 *    (KHR_parallel_shader_compile where available, so the loading screen keeps animating).
 * 2. `uploadPass`, run inside the frame loop right before the normal render: one draw of the whole scene with frustum
 *    culling and `visible` lifted, clipped to a 1×1 scissor. That uploads every geometry / instance buffer / texture
 *    and builds the shadow depth programs. The normal render of the same frame then paints the full canvas over it,
 *    and the shadow map is redrawn every frame, so nothing of this pass is ever shown.
 */
/**
 * three's shadow pass draws every caster with ONE shared depth material and only sets its `side` per object; a side
 * change alone doesn't rebuild the program, so which side variant gets compiled depends on draw order (whichever
 * double-sided caster happens to follow an instanced one). That made the Sydney stretch compile a new depth program
 * mid-ride even after a full prewarm pass. Casters whose depth side isn't the default get their own depth material
 * per side instead: same shader, same side (three still sets it from the mesh material), so the shadow is unchanged,
 * but the variants no longer depend on order and the upload pass builds all of them.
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

export function compileAll(gl: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera) {
  return gl.compileAsync(scene, camera)
}

export function uploadPass(gl: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera) {
  const hidden: THREE.Object3D[] = [], culled: THREE.Object3D[] = []
  scene.traverse((o) => {
    if (!o.visible) { hidden.push(o); o.visible = true }
    if (o.frustumCulled) { culled.push(o); o.frustumCulled = false }
  })
  const vp = gl.getViewport(new THREE.Vector4()), sc = gl.getScissor(new THREE.Vector4()), test = gl.getScissorTest()
  try {
    gl.setScissor(0, 0, 1, 1); gl.setScissorTest(true)
    gl.render(scene, camera)
  } finally {
    gl.setScissor(sc); gl.setScissorTest(test); gl.setViewport(vp)
    for (const o of hidden) o.visible = false
    for (const o of culled) o.frustumCulled = true
  }
}
