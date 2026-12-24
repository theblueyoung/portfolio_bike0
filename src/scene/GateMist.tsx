import { useMemo } from 'react'
import * as THREE from 'three'
import { GATE_Z, pointAt, tAtWorldZ } from './path'

/**
 * Owner 12/18: nothing is to be seen through or beyond Gwanghwamun - only cloud. A bank of soft white puffs stands right behind the
 * gate (thickest at the arches) so the inside stays a mystery until the rider goes in. One instanced draw; the road runs along -Z
 * here, so the cards simply face +Z (no billboarding needed).
 */
export default function GateMist() {
  const mesh = useMemo(() => {
    const cv = document.createElement('canvas'); cv.width = cv.height = 128
    const g = cv.getContext('2d')!, gr = g.createRadialGradient(64, 64, 4, 64, 64, 64)
    gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(.45, 'rgba(255,255,255,.7)'); gr.addColorStop(1, 'rgba(255,255,255,0)')
    g.fillStyle = gr; g.fillRect(0, 0, 128, 128)
    const N = 260, m = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(cv), color: '#eef2f7', transparent: true, opacity: .8, depthWrite: false, fog: false }), N)
    const gx = pointAt(tAtWorldZ(GATE_Z)).x, o = new THREE.Object3D()
    let s = 7
    const r = () => (s = (Math.imul(1664525, s) + 1013904223) >>> 0) / 4294967296
    for (let i = 0; i < N; i++) {
      const near = i < 90 // a dense plug right behind the three arches, then a wide bank rising behind the walls
      const sz = near ? 7 + r() * 7 : 16 + r() * 22
      o.position.set(gx + (r() - .5) * (near ? 34 : 150), near ? 1 + r() * 9 : 2 + r() * 34, GATE_Z - (near ? 5 + r() * 8 : 14 + r() * 60))
      o.scale.set(sz * 1.5, sz, 1); o.updateMatrix(); m.setMatrixAt(i, o.matrix)
    }
    m.renderOrder = 5; m.frustumCulled = false
    // CLOUD-ONLY (owner 12/18): a solid haze wall behind the puffs hides the road, trees and anything else past the gate (it fades out
    // upwards into the sky), and a few faint warm lights glow inside the cloud.
    const wc = document.createElement('canvas'); wc.width = 4; wc.height = 128
    const wg = wc.getContext('2d')!, wgr = wg.createLinearGradient(0, 128, 0, 0)
    wgr.addColorStop(0, 'rgba(255,255,255,1)'); wgr.addColorStop(.5, 'rgba(255,255,255,1)'); wgr.addColorStop(1, 'rgba(255,255,255,0)')
    wg.fillStyle = wgr; wg.fillRect(0, 0, 4, 128)
    const wall = new THREE.Mesh(new THREE.PlaneGeometry(900, 46), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(wc), color: '#e9eef5', transparent: true, depthWrite: false, fog: false }))
    wall.position.set(gx, 21, GATE_Z - 10) // owner 12/24: close behind the arches, so no road or lane marking shows through them; wall.renderOrder = 4
    const L = 16, lights = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: m.material.map, color: '#ffd9a6', transparent: true, opacity: .42, depthWrite: false, fog: false, blending: THREE.AdditiveBlending }), L)
    for (let i = 0; i < L; i++) { const sz = 1.6 + r() * 3.4; o.position.set(gx + (r() - .5) * 46, 1.2 + r() * 7, GATE_Z - 12 - r() * 10); o.scale.set(sz, sz, 1); o.updateMatrix(); lights.setMatrixAt(i, o.matrix) }
    lights.renderOrder = 6; lights.frustumCulled = false
    const grp = new THREE.Group(); grp.add(wall, m) // owner 12/24: no glowing lights inside the cloud (it read as a hole of light)
    return grp
  }, [])
  return <primitive object={mesh} />
}
