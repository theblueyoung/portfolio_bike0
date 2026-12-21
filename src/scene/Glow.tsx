import { useMemo } from 'react'
import * as THREE from 'three'

let tex: THREE.CanvasTexture | null = null
function glowTexture() {
  if (tex) return tex
  const c = document.createElement('canvas'); c.width = c.height = 64
  const g = c.getContext('2d')!, grd = g.createRadialGradient(32, 32, 0, 32, 32, 32)
  grd.addColorStop(0, 'rgba(255,236,190,1)'); grd.addColorStop(0.25, 'rgba(255,200,120,0.55)'); grd.addColorStop(1, 'rgba(255,180,90,0)')
  g.fillStyle = grd; g.fillRect(0, 0, 64, 64)
  tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

/** Additive soft glow sprites (one draw call) for lamp heads. */
export default function Glow({ points, size = 4.2, opacity = 0.85 }: { points: THREE.Vector3[]; size?: number; opacity?: number }) {
  const geo = useMemo(() => new THREE.BufferGeometry().setFromPoints(points), [points])
  const m = useMemo(() => new THREE.PointsMaterial({ map: glowTexture(), size, sizeAttenuation: true, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }), [size, opacity])
  return <points geometry={geo} material={m} frustumCulled={false} renderOrder={5} />
}
