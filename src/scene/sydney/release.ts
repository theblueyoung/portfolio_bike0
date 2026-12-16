import * as THREE from 'three'

/**
 * Free every GPU resource reachable from `root` exactly once — geometries (incl. those in hidden LOD levels),
 * materials, textures referenced by material slots, InstancedMesh instance buffers — plus any `extra` materials the
 * caller owns (e.g. a shared material set). Safe to call twice. Returns what was released (tests use it).
 */
export function releaseTree(root: THREE.Object3D, extra: unknown[] = []) {
  const geos = new Set<THREE.BufferGeometry>(), mats = new Set<THREE.Material>(), texs = new Set<THREE.Texture>()
  const addMat = (m: unknown) => {
    if (!(m as THREE.Material)?.isMaterial) return
    mats.add(m as THREE.Material)
    for (const v of Object.values(m as object)) if ((v as THREE.Texture)?.isTexture) texs.add(v as THREE.Texture)
  }
  let instanced = 0
  root.traverse((o) => {
    const m = o as THREE.Mesh
    if (!m.isMesh && !(o as THREE.Points).isPoints && !(o as THREE.Line).isLine) return
    if (m.geometry) geos.add(m.geometry)
    ;(Array.isArray(m.material) ? m.material : [m.material]).forEach(addMat)
    if ((o as THREE.InstancedMesh).isInstancedMesh) { (o as THREE.InstancedMesh).dispose(); instanced++ }
  })
  extra.forEach(addMat)
  geos.forEach((g) => g.dispose()); mats.forEach((m) => m.dispose()); texs.forEach((t) => t.dispose())
  return { geometries: geos.size, materials: mats.size, textures: texs.size, instanced }
}

/** LOD hysteresis shared by the Sydney kits: a level switched in stays until the camera is 8 % closer than its distance. */
export const LOD_HYSTERESIS = 0.08
