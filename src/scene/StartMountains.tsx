import { useMemo } from 'react'
import * as THREE from 'three'

/** Owner 12/24: behind the rider at the start line (the About shot) there is a real-looking mountain range: three ridges with a
 *  forested, mottled slope, a fine tree-line edge and atmospheric perspective (far = bluer / paler). Crisp: no scene fog on them. */
const LAYERS = [
  { z: 300, w: 1700, hMin: 34, hSpan: 30, base: '#33522f', top: '#6d8a58', haze: 0.18, seed: 1 },
  { z: 460, w: 2300, hMin: 58, hSpan: 44, base: '#3c5a3e', top: '#7f9b7e', haze: 0.42, seed: 2 },
  { z: 680, w: 3000, hMin: 86, hSpan: 56, base: '#566f6c', top: '#a2b6bd', haze: 0.66, seed: 3 },
]
const HAZE = new THREE.Color('#e6cfae') // the sunset haze at the horizon
function noise(x: number, s: number) {
  return Math.sin(x * 0.011 + s) * 0.5 + Math.sin(x * 0.027 + s * 2.3) * 0.3 + Math.sin(x * 0.071 + s * 5.1) * 0.2
}
function ridge(l: (typeof LAYERS)[number]) {
  const N = 700, R = 9, W = l.w
  const pos: number[] = [], col: number[] = [], idx: number[] = []
  const base = new THREE.Color(l.base), top = new THREE.Color(l.top), c = new THREE.Color()
  for (let j = 0; j <= R; j++) {
    for (let i = 0; i <= N; i++) {
      const x = (i / N - 0.5) * W
      const big = 0.5 + 0.5 * noise(x, l.seed)
      const tree = Math.sin(x * 0.9 + l.seed * 7) * 0.5 + Math.sin(x * 2.3 + l.seed) * 0.5 // fine tree-line jitter
      const h = (l.hMin + l.hSpan * Math.max(0, Math.min(1, big))) * (1 + 0.012 * tree)
      const u = j / R // 0 = ridge top, 1 = foot
      const y = h * (1 - u) - 6 * u
      pos.push(x, y, 0)
      const patch = 0.5 + 0.5 * Math.sin(x * 0.19 + j * 1.7 + l.seed * 3) * Math.sin(x * 0.047 + j * 0.9) // forest mottling
      const k = Math.min(1, u * 0.9 + 0.1 * patch)
      c.copy(top).lerp(base, k).multiplyScalar(0.86 + 0.28 * patch * (0.4 + u))
      c.lerp(HAZE, l.haze * (0.55 + 0.45 * (1 - u))) // paler toward the top, paler with distance
      col.push(c.r, c.g, c.b)
    }
  }
  for (let j = 0; j < R; j++) for (let i = 0; i < N; i++) {
    const a = j * (N + 1) + i, b = a + 1, d = a + N + 1, e = d + 1
    idx.push(a, d, b, b, d, e)
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3))
  g.setIndex(idx)
  return g
}
export default function StartMountains() {
  const meshes = useMemo(() => LAYERS.map((l) => {
    const m = new THREE.Mesh(ridge(l), new THREE.MeshBasicMaterial({ vertexColors: true, fog: false, side: THREE.DoubleSide, toneMapped: false }))
    m.position.set(0, 0, l.z); m.frustumCulled = false; m.renderOrder = -1
    return m
  }), [])
  return <>{meshes.map((m, i) => <primitive key={i} object={m} />)}</>
}
