import * as THREE from 'three'

/**
 * Snap a directional light's shadow centre to its shadow-map texel grid (in light space), so the shadow frustum can
 * follow the bike without the shadow edges of static objects crawling ("shimmer") from frame to frame.
 * `dir` = unit vector from the target towards the light; `texel` = frustum width / map size (m).
 */
const _r = new THREE.Vector3(), _u = new THREE.Vector3(), _Y = new THREE.Vector3(0, 1, 0)
export function snapShadowCentre(p: THREE.Vector3, dir: THREE.Vector3, texel: number, out = new THREE.Vector3()) {
  _r.crossVectors(_Y, dir).normalize(); _u.crossVectors(dir, _r)            // light-space right / up (dir = depth)
  const a = Math.round(p.dot(_r) / texel) * texel, b = Math.round(p.dot(_u) / texel) * texel, c = p.dot(dir)
  return out.copy(_r).multiplyScalar(a).addScaledVector(_u, b).addScaledVector(dir, c)
}
