import { useMemo, useRef } from 'react'
import * as THREE from 'three'
import { useFrame } from '@react-three/fiber'
import { film, FILM_ORIGIN } from './RouteFilm'
import { story } from '../store/story'
import { GATE_Z } from './path'

/** Owner 12/24: the cloud stretch between the gate and the works is a field of billowing cumulus puffs (no white flash, no empty
 *  frame). Camera-facing soft sprites (THREE.Points) around the film origin; shown only while that stretch is on screen. */
export default function CloudPuffs() {
  const g = useRef<THREE.Group>(null!)
  const pts = useMemo(() => {
    const cv = document.createElement('canvas'); cv.width = cv.height = 128
    const c = cv.getContext('2d')!
    for (const [dx, dy, r, a] of [[0, 8, 44, .55], [-26, 12, 30, .5], [26, 10, 32, .5], [-10, -10, 30, .6], [14, -12, 28, .6], [0, 0, 36, .7]] as const) {
      const gr = c.createRadialGradient(64 + dx, 64 + dy, 2, 64 + dx, 64 + dy, r)
      gr.addColorStop(0, `rgba(255,255,255,${a})`); gr.addColorStop(.6, `rgba(244,247,252,${a * .55})`); gr.addColorStop(1, 'rgba(235,242,250,0)')
      c.fillStyle = gr; c.fillRect(0, 0, 128, 128)
    }
    const N = 420, pos = new Float32Array(N * 3)
    let s = 7; const r = () => { s = (s * 16807) % 2147483647; return s / 2147483647 }
    for (let i = 0; i < N; i++) {
      pos[i * 3] = (r() - 0.5) * 220; pos[i * 3 + 1] = -14 + r() * r() * 60; pos[i * 3 + 2] = 40 - r() * 260
    }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3))
    const mat = new THREE.PointsMaterial({ map: new THREE.CanvasTexture(cv), size: 46, sizeAttenuation: true, transparent: true, depthWrite: false, fog: false, opacity: 0.9, color: '#f4f7fb' })
    const p = new THREE.Points(geo, mat); p.frustumCulled = false; p.renderOrder = 3
    return p
  }, [])
  useFrame(({ camera }, dt) => {
    // owner 12/24: the clouds never stop - they keep drifting past, also while the film waits on the works
    const a = pts.geometry.getAttribute('position') as THREE.BufferAttribute
    for (let i = 0; i < a.count; i++) { let z = a.getZ(i) + 7 * Math.min(dt, 0.05); if (z > 40) z -= 260; a.setZ(i, z) }
    a.needsUpdate = true
    g.current.visible = (story.phase === 'pass' && camera.position.z < GATE_Z - 2) || (film.active && film.time < 4)
  })
  return <group ref={g} position={FILM_ORIGIN} visible={false}><primitive object={pts} /></group>
}
