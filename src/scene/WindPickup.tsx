import { useMemo, useRef } from 'react'
import * as THREE from 'three'
import { useFrame } from '@react-three/fiber'
import { journey, steer, useUi } from '../store/journey'
import { LENGTH, pointAt, tangentAt, rightOf, tAtZ, zMap } from './path'

/** Glowing paper cranes along the road up to Gwanghwamun. Riding through one launches it skyward and wraps the rider in wind ribbons + sparkles. */
const START_D = 30, GAP = 17, RADIUS = 2.3, RIBBONS = 3, SEG = 22, SPARKS = 90
const END_D = tAtZ(-1165) * LENGTH
const BRIDGE: [number, number] = [zMap(-502), zMap(-348)] // flat deck: keep cranes off the river crossing
const smooth = (a: number, b: number, x: number) => { const k = Math.min(1, Math.max(0, (x - a) / (b - a))); return k * k * (3 - 2 * k) }

function craneGeometry() {
  // origami crane facing -z, ~1.6 m wingspan: body, two wings, neck + head, tail
  const v = [
    0, .05, -.55, 0, .12, .35, 0, -.1, .05,
    0, .1, .05, -.8, .32, -.15, 0, .1, -.3,
    0, .1, .05, .8, .32, -.15, 0, .1, -.3,
    0, .12, .35, 0, .5, .62, 0, .2, .28,
    0, .5, .62, 0, .46, .85, 0, .4, .6,
    0, .05, -.55, 0, .3, -.8, 0, 0, -.4,
  ]
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3))
  return g
}

let haloTex: THREE.CanvasTexture | null = null
function halo() {
  if (haloTex) return haloTex
  const c = document.createElement('canvas'); c.width = c.height = 64
  const g = c.getContext('2d')!, r = g.createRadialGradient(32, 32, 0, 32, 32, 32)
  r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.3, 'rgba(255,255,255,0.4)'); r.addColorStop(1, 'rgba(255,255,255,0)')
  g.fillStyle = r; g.fillRect(0, 0, 64, 64)
  return (haloTex = new THREE.CanvasTexture(c))
}

export default function WindPickup() {
  const cranes = useMemo(() => {
    const out: { d: number; lat: number; ph: number }[] = [], p = new THREE.Vector3()
    for (let d = START_D, i = 0; d < END_D; d += GAP + (i % 3) * 3, i++) {
      pointAt(d / LENGTH, p)
      if (p.z < BRIDGE[1] + 6 && p.z > BRIDGE[0] - 6) continue
      out.push({ d, lat: Math.sin(i * 1.7) * 1.7, ph: i * 0.9 }) // lateral weave inside the carriageway
    }
    return out
  }, [])
  const N = cranes.length
  const st = useMemo(() => ({
    k: new Float32Array(N).fill(-1), // -1 waiting, 0..1 launched
    sp: new Float32Array(SPARKS * 3), sv: new Float32Array(SPARKS * 3), sc: new Float32Array(SPARKS * 3), life: new Float32Array(SPARKS), head: 0, wind: 0, acc: 0,
  }), [N])
  const geo = useMemo(craneGeometry, [])
  const dummy = useMemo(() => new THREE.Object3D(), [])
  const inst = useRef<THREE.InstancedMesh>(null!)
  const haloPts = useRef<THREE.Points>(null!)
  const sparkPts = useRef<THREE.Points>(null!)
  const haloGeo = useMemo(() => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 3), 3)); return g }, [N])
  const sparkGeo = useMemo(() => {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(st.sp, 3)); g.setAttribute('color', new THREE.BufferAttribute(st.sc, 3))
    return g
  }, [st])
  const ribbons = useMemo(() => Array.from({ length: RIBBONS }, (_, i) => {
    const g = new THREE.BufferGeometry(), idx: number[] = []
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array((SEG + 1) * 6), 3))
    for (let s = 0; s < SEG; s++) { const a = s * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2) }
    g.setIndex(idx)
    const m = new THREE.MeshBasicMaterial({ color: ['#ffe2a8', '#bfe8ff', '#ffc9d6'][i], side: THREE.DoubleSide, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false })
    return { g, m }
  }), [])
  const mats = useMemo(() => ({
    crane: new THREE.MeshBasicMaterial({ color: '#fff0c4', side: THREE.DoubleSide, toneMapped: false }),
    halo: new THREE.PointsMaterial({ map: halo(), size: 3.2, color: '#ffd58a', transparent: true, opacity: 0.8, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }),
    spark: new THREE.PointsMaterial({ map: halo(), size: 0.34, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }),
  }), [])

  const p = useMemo(() => new THREE.Vector3(), []), tan = useMemo(() => new THREE.Vector3(), []), r = useMemo(() => new THREE.Vector3(), [])
  const cp = useMemo(() => new THREE.Vector3(), []), cr = useMemo(() => new THREE.Vector3(), [])
  const col = useMemo(() => new THREE.Color(), [])

  const spark = (x: number, y: number, z: number, vy: number, reduced: boolean) => {
    const i = st.head; st.head = (st.head + 1) % SPARKS
    st.sp.set([x, y, z], i * 3)
    st.sv.set(reduced ? [0, 0, 0] : [(Math.random() - 0.5) * 3, vy + Math.random() * 2, (Math.random() - 0.5) * 3], i * 3)
    st.life[i] = 1
  }

  useFrame((state, dtRaw) => {
    const dt = Math.min(dtRaw, 0.05), time = state.clock.elapsedTime, reduced = useUi.getState().reduced
    pointAt(journey.current, p); tangentAt(journey.current, tan); rightOf(tan, r); p.addScaledVector(r, steer.lat)
    const rd = journey.current * LENGTH
    const hp = haloGeo.attributes.position as THREE.BufferAttribute

    for (let i = 0; i < N; i++) {
      const c = cranes[i]
      if (st.k[i] >= 1 && Math.abs(rd - c.d) > 30) st.k[i] = -1 // respawn once the rider is well away (reverse riding)
      pointAt(c.d / LENGTH, cp); tangentAt(c.d / LENGTH, cr)
      const yaw = Math.atan2(-cr.x, -cr.z), k = st.k[i]
      const side = rightOf(cr, cr.clone())
      let x = cp.x + side.x * c.lat, y = 1.25 + Math.sin(time * 1.6 + c.ph) * (reduced ? 0 : 0.14), z = cp.z + side.z * c.lat, s = 1
      if (k < 0) {
        const dx = x - p.x, dy = y - 0.9, dz = z - p.z
        if (dx * dx + dy * dy + dz * dz < RADIUS * RADIUS) {
          st.k[i] = 0; st.wind = Math.min(1, st.wind + 0.6)
          for (let n = 0; n < (reduced ? 6 : 18); n++) spark(x, y, z, 1, reduced)
        }
      } else if (k < 1) {
        const nk = Math.min(1, k + dt / (reduced ? 0.6 : 1.8)); st.k[i] = nk
        const e = nk * nk
        if (!reduced) y += e * 30
        s = 1 - smooth(reduced ? 0 : 0.55, 1, nk)
        if (!reduced && Math.random() < 0.5) spark(x, y, z, 0, false)
      } else s = 0
      dummy.position.set(x, y, z)
      dummy.rotation.set(k >= 0 && !reduced ? -k * 0.5 : Math.sin(time * 1.3 + c.ph) * 0.08, yaw + (k >= 0 && !reduced ? k * 9 : 0), Math.sin(time * 2 + c.ph) * (reduced ? 0 : 0.12))
      dummy.scale.setScalar(Math.max(s, 0.0001))
      dummy.updateMatrix(); inst.current.setMatrixAt(i, dummy.matrix)
      hp.setXYZ(i, x, s > 0.01 ? y : -999, z)
    }
    inst.current.instanceMatrix.needsUpdate = true; hp.needsUpdate = true

    // sparkles: burst on pickup + a steady shimmer around the rider while the wind lasts
    st.wind = Math.max(0, st.wind - dt * 0.4)
    st.acc += dt * st.wind * (reduced ? 6 : 36)
    for (; st.acc >= 1; st.acc--) spark(p.x + (Math.random() - 0.5) * 2.4, 0.4 + Math.random() * 1.8, p.z + (Math.random() - 0.5) * 2.4, 0.4, reduced)
    const sc = sparkGeo.attributes.color as THREE.BufferAttribute, sp = sparkGeo.attributes.position as THREE.BufferAttribute
    for (let i = 0; i < SPARKS; i++) {
      const l = st.life[i] = Math.max(0, st.life[i] - dt * (reduced ? 1.2 : 0.9))
      for (let a = 0; a < 3; a++) st.sp[i * 3 + a] += st.sv[i * 3 + a] * dt
      st.sv[i * 3 + 1] -= dt * 0.6
      col.set('#ffe6a8').multiplyScalar(l * l)
      sc.setXYZ(i, col.r, col.g, col.b)
      if (l === 0) sp.setY(i, -999)
    }
    sc.needsUpdate = sp.needsUpdate = true

    // wind ribbons spiral around the rider and trail behind
    for (let b = 0; b < RIBBONS; b++) {
      const { g, m } = ribbons[b], pos = g.attributes.position as THREE.BufferAttribute
      m.opacity = reduced ? 0 : Math.min(1, st.wind * 1.4) * 0.75
      if (m.opacity < 0.01) continue
      for (let s = 0; s <= SEG; s++) {
        const u = s / SEG, ang = time * 5 + b * 2.09 + u * 5, rad = 0.7 + u * 0.6, a2 = ang * 0.5, w = 0.17 * (1 - u)
        const cx = p.x - tan.x * u * 6 + r.x * Math.cos(ang) * rad, cy = 1.0 + Math.sin(ang) * rad * 0.8 + u * 0.4, cz = p.z - tan.z * u * 6 + r.z * Math.cos(ang) * rad
        const wx = r.x * Math.cos(a2) * w, wy = Math.sin(a2) * w, wz = r.z * Math.cos(a2) * w
        pos.setXYZ(s * 2, cx - wx, cy - wy, cz - wz); pos.setXYZ(s * 2 + 1, cx + wx, cy + wy, cz + wz)
      }
      pos.needsUpdate = true
    }
  })

  return (
    <>
      <instancedMesh ref={inst} args={[geo, mats.crane, N]} frustumCulled={false} />
      <points ref={haloPts} geometry={haloGeo} material={mats.halo} frustumCulled={false} renderOrder={6} />
      <points ref={sparkPts} geometry={sparkGeo} material={mats.spark} frustumCulled={false} renderOrder={7} />
      {ribbons.map(({ g, m }, i) => <mesh key={i} geometry={g} material={m} frustumCulled={false} renderOrder={7} />)}
    </>
  )
}
