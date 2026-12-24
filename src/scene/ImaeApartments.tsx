import { useMemo } from 'react'
import * as THREE from 'three'

/**
 * Owner 12/24: behind the About shot the skyline is a field of apartment complexes, like Bundang Imae-dong: rows of tall slab blocks
 * (cream / pale grey-blue, regular window grids) set well back from the road on both sides. Three block sizes, one InstancedMesh each;
 * the window grid is a single canvas texture whose UVs are scaled per block size so floors stay 3 m high.
 */
const FLOOR = 3.0, BAY = 3.4
function windowTexture() {
  const c = document.createElement('canvas'); c.width = 64; c.height = 64
  const g = c.getContext('2d')!
  g.fillStyle = '#f4f1ea'; g.fillRect(0, 0, 64, 64)
  g.fillStyle = '#6f7f90'; g.fillRect(10, 14, 44, 36) // glazing
  g.fillStyle = '#9fb0c0'; g.fillRect(10, 14, 44, 10)
  g.fillStyle = '#d9d3c6'; g.fillRect(8, 52, 48, 5)  // balcony slab line
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4
  return t
}
function slabGeometry(w: number, h: number, d: number) {
  const g = new THREE.BoxGeometry(w, h, d); g.translate(0, h / 2, 0)
  const uv = g.attributes.uv as THREE.BufferAttribute, idx = g.index!
  const faceW = [d, d, 1, 1, w, w] // +x, -x, +y, -y, +z, -z
  for (let f = 0; f < 6; f++) {
    const start = g.groups[f].start, cnt = g.groups[f].count
    const seen = new Set<number>()
    for (let i = start; i < start + cnt; i++) {
      const v = idx.getX(i); if (seen.has(v)) continue; seen.add(v)
      if (f === 2 || f === 3) uv.setXY(v, 0.5, 0.5)
      else uv.setXY(v, uv.getX(v) * (faceW[f] / BAY), uv.getY(v) * (h / FLOOR))
    }
  }
  return g
}
const SIZES: [number, number][] = [[34, 14], [26, 13], [18, 18]]
export default function ImaeApartments() {
  const meshes = useMemo(() => {
    const map = windowTexture()
    let s = 11
    const r = () => (s = (Math.imul(1664525, s) + 1013904223) >>> 0) / 4294967296
    const tints = ['#efe8d8', '#e0e5ea', '#f2ece0', '#d3dbe2', '#e7dccb'].map((c) => new THREE.Color(c))
    const lists: { x: number; z: number; h: number; yaw: number; c: THREE.Color }[][] = [[], [], []]
    for (const side of [-1, 1]) for (let row = 0; row < 3; row++) for (let k = 0; k < 11; k++) {
      const v = Math.floor(r() * 3), x = side * (26 + row * 30 + r() * 8), z = 24 + k * 28 + r() * 10 + row * 8
      lists[v].push({ x, z, h: 60 + r() * 50 + row * 10, yaw: r() < 0.3 ? Math.PI / 2 : 0, c: tints[Math.floor(r() * tints.length)] })
    }
    const o = new THREE.Object3D()
    return lists.map((list, i) => {
      const [w, d] = SIZES[i]
      // unit-height geometry per size; the per-instance height is a Y scale of the 1-floor-count texture, so build per height bucket instead
      const m = new THREE.InstancedMesh(slabGeometry(w, 100, d), new THREE.MeshLambertMaterial({ map }), Math.max(1, list.length))
      list.forEach((b, j) => { o.position.set(b.x, 0, b.z); o.rotation.set(0, b.yaw, 0); o.scale.set(1, b.h / 100, 1); o.updateMatrix(); m.setMatrixAt(j, o.matrix); m.setColorAt(j, b.c) })
      m.count = list.length; m.frustumCulled = false
      return m
    })
  }, [])
  return <>{meshes.map((m, i) => <primitive key={i} object={m} />)}</>
}
