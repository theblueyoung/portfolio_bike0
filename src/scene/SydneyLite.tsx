import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import Inst, { xf, seg, type InstItem } from './Inst'
import GlebeHome from './GlebeHome'

/**
 * SydneyLite — low-spec web Sydney flight (camera/visibility controlled by parent).
 * Route along x≈0: take-off z 0 → Bondi sand z -170 → houses → Opera House on Bennelong Point (-78, -393) → under Harbour Bridge z -447 → Glebe (z ≤ -510, GlebeHome).
 */
const HARBOUR_N = -405, HARBOUR_S = -470 // harbour water band (z)
/** Opera House slot, mirrors SydneyFilm OPERA: centre, podium top, footprint (long axis along Z), yaw π = steps toward the arriving camera. */
const OPERA = { x: -78, z: -393, base: 4, length: 58, width: 36, yaw: Math.PI }
/** podium (SydneyFilm: width + 6 × length + 12, from y -3 up to OPERA.base) */
const PODIUM = { w: OPERA.width + 6, l: OPERA.length + 12, y0: -3 }
const coast = (z: number) => 46 - 40 * Math.exp(-(((z + 170) / 42) ** 2)) + 6 * Math.sin(z * 0.03) // Bondi bay curve, x of waterline
const rnd = (() => { let s = 7; return () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646 })()
const C = (h: string) => new THREE.Color(h)

/** horizontal ribbon between x=a(z) and x=b(z) */
function ribbon(a: (z: number) => number, b: (z: number) => number, z0: number, z1: number, y: number, n = 64) {
  const pos: number[] = [], idx: number[] = []
  for (let i = 0; i <= n; i++) {
    const z = z0 + ((z1 - z0) * i) / n
    pos.push(a(z), y, z, b(z), y, z)
    if (i < n) { const k = i * 2; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2) }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals()
  if (g.attributes.normal.getY(0) < 0) { g.setIndex(idx.map((_, i) => idx[i - (i % 3) + [0, 2, 1][i % 3]])); g.computeVertexNormals() }
  return g
}

const M = {
  sea: new THREE.MeshStandardMaterial({ color: '#1f6fa8', roughness: 0.25, metalness: 0.1 }),
  land: new THREE.MeshStandardMaterial({ color: '#7f9a5a', roughness: 1 }),
  sand: new THREE.MeshStandardMaterial({ color: '#e8d4a2', roughness: 1 }),
  shallow: new THREE.MeshStandardMaterial({ color: '#3fb3c4', roughness: 0.3, transparent: true, opacity: 0.75 }),
  foam: new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.8, depthWrite: false }),
  white: new THREE.MeshStandardMaterial({ color: '#f4f1e8', roughness: 0.35, side: THREE.DoubleSide }),
  granite: new THREE.MeshStandardMaterial({ color: '#b9a98c', roughness: 0.95 }),
  steel: new THREE.MeshStandardMaterial({ color: '#5d6770', roughness: 0.6, metalness: 0.4 }),
  inst: new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.85 }),
  glass: new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.2, metalness: 0.3 }),
}
const G = {
  box: new THREE.BoxGeometry(1, 1, 1),
  roof: (() => { const g = new THREE.ConeGeometry(0.72, 1, 4); g.rotateY(Math.PI / 4); g.translate(0, 0.5, 0); return g })(),
  win: new THREE.PlaneGeometry(1, 1),
  trunk: (() => { const g = new THREE.CylinderGeometry(0.12, 0.2, 1, 5); g.translate(0, 0.5, 0); return g })(),
  frond: (() => { const g = new THREE.ConeGeometry(0.35, 3, 3); g.rotateZ(-Math.PI / 2); g.translate(1.5, 0, 0); g.scale(1, 0.25, 1); return g })(),
  sail: new THREE.SphereGeometry(1, 14, 8, 0, Math.PI, 0, Math.PI / 2),
  strut: new THREE.BoxGeometry(1, 1, 1),
}

function useCity() {
  return useMemo(() => {
    const body: InstItem[] = [], roof: InstItem[] = [], win: InstItem[] = [], trunk: InstItem[] = [], frond: InstItem[] = []
    const walls = ['#f2ece0', '#e9dcc4', '#d8c9b0', '#c97b5a', '#efe6d6'], roofs = ['#a8432c', '#8e3a28', '#b85a3c', '#6a6f74', '#c2683f']
    const house = (x: number, z: number) => {
      const w = 7 + rnd() * 4, d = 8 + rnd() * 5, h = 3 + (rnd() < 0.2 ? 3 : 0), yaw = (rnd() - 0.5) * 0.3
      body.push({ m: xf(x, h / 2, z, w, h, d, yaw), c: C(walls[(rnd() * walls.length) | 0]) })
      roof.push({ m: xf(x, h, z, w * 1.12, 2 + rnd() * 1.2, d * 1.12, yaw), c: C(roofs[(rnd() * roofs.length) | 0]) })
      const cs = Math.cos(yaw), sn = Math.sin(yaw)
      for (const side of [-1, 1]) for (const f of [-0.25, 0.25]) { // front/back windows
        const lx = f * w, lz = side * (d / 2 + 0.02)
        win.push({ m: xf(x + lx * cs + lz * sn, h * 0.55, z - lx * sn + lz * cs, 1.4, 1.2, 1, yaw + (side < 0 ? Math.PI : 0)), c: C(rnd() < 0.25 ? '#ffd890' : '#4b6f8c') })
      }
    }
    const palm = (x: number, z: number) => {
      const h = 6 + rnd() * 4, lean = (rnd() - 0.5) * 0.2
      trunk.push({ m: xf(x, 0, z, 1, h, 1, 0, lean, 0), c: C('#8a6a48') })
      for (let i = 0; i < 7; i++) frond.push({ m: xf(x, h * Math.cos(lean), z + Math.sin(lean) * h, 1, 1, 1, (i / 7) * Math.PI * 2 + rnd(), 0, 0.35 + rnd() * 0.2), c: C(rnd() < 0.5 ? '#3f7a32' : '#55903c') })
    }
    for (let z = -20; z > -500; z -= 15) for (let x = -240; x < 240; x += 15) {
      const jx = x + (rnd() - 0.5) * 5, jz = z + (rnd() - 0.5) * 5
      if (jx > coast(jz) - 22) continue // beach/water
      if (jz < HARBOUR_N + 8 && jz > HARBOUR_S - 8) continue // harbour
      if (Math.abs(jx - OPERA.x) < PODIUM.w / 2 + 8 && Math.abs(jz - OPERA.z) < PODIUM.l / 2 + 8) continue // opera house podium + forecourt
      if (Math.abs(jx) < 9 && jz > -40) continue // take-off clearing
      if (rnd() < 0.82) house(jx, jz)
      else palm(jx, jz)
    }
    for (let z = -110; z > -235; z -= 9) palm(coast(z) - 18 + rnd() * 2, z) // Bondi promenade
    for (let x = -60; x < 0; x += 10) if (Math.abs(x - OPERA.x) > PODIUM.w / 2 + 2) palm(x, HARBOUR_N + 4) // foreshore palms, clear of the podium
    return { body, roof, win, trunk, frond }
  }, [])
}

function useBridge() {
  return useMemo(() => {
    const list: InstItem[] = [], steel = C('#5d6770'), V = THREE.Vector3, Z = -447, S = 80, N = 24
    const lo = (x: number) => 2 + 30 * (1 - (x / S) ** 2), hi = (x: number) => 18 + 18 * (1 - (x / S) ** 2) ** 0.8
    for (const dz of [-6, 6]) for (let i = 0; i < N; i++) {
      const x0 = -S + (2 * S * i) / N, x1 = -S + (2 * S * (i + 1)) / N
      list.push({ m: seg(new V(x0, lo(x0), Z + dz), new V(x1, lo(x1), Z + dz), 1.2), c: steel })
      list.push({ m: seg(new V(x0, hi(x0), Z + dz), new V(x1, hi(x1), Z + dz), 0.9), c: steel })
      list.push({ m: seg(new V(x0, lo(x0), Z + dz), new V(x0, hi(x0), Z + dz), 0.5), c: steel })
      list.push({ m: seg(new V(x0, lo(x0), Z + dz), new V(x1, hi(x1), Z + dz), 0.35), c: steel })
      if (lo(x0) < 13) list.push({ m: seg(new V(x0, 13, Z + dz), new V(x0, lo(x0), Z + dz), 0.4), c: steel }) // deck hangers/posts
      else list.push({ m: seg(new V(x0, lo(x0), Z + dz), new V(x0, 13, Z + dz), 0.3), c: steel })
      if (i % 2 === 0) list.push({ m: seg(new V(x0, hi(x0), Z - 6), new V(x0, hi(x0), Z + 6), 0.4), c: steel }) // top bracing
    }
    return list
  }, [])
}

function Waves() {
  const g = useMemo(() => ribbon((z) => coast(z), (z) => coast(z) + 1.6, -100, -240, 0.06, 80), [])
  const refs = useRef<THREE.Mesh[]>([])
  const mats = useMemo(() => [0, 1, 2].map(() => M.foam.clone()), [])
  useFrame(({ clock }) => refs.current.forEach((m, i) => {
    const p = (clock.elapsedTime * 0.22 + i / 3) % 1 // 0 = far out, 1 = breaking on sand
    m.position.x = (1 - p) * 22 - 1; (m.material as THREE.MeshBasicMaterial).opacity = Math.sin(p * Math.PI) * 0.85
  }))
  return <>{mats.map((mm, i) => <mesh key={i} ref={(r) => { if (r) refs.current[i] = r }} geometry={g} material={mm} />)}</>
}

function OperaHouse() {
  const sails: [number, number, number, number, number][] = [ // [dx, dz, scale, height, tilt]
    [-4, 8, 7, 13, 0.35], [-4, 0, 9, 17, 0.25], [-4, -9, 8, 15, 0.1], [-4, -16, 5, 9, 0],
    [6, 6, 6, 11, 0.35], [6, -2, 7.5, 14, 0.25], [6, -10, 6.5, 12, 0.1], [-14, 12, 3.5, 6, 0.3],
  ]
  return (
    <group position={[OPERA.x, 0, OPERA.z]} rotation={[0, OPERA.yaw, 0]}>
      <mesh material={M.granite} position={[0, (OPERA.base + PODIUM.y0) / 2, 0]} receiveShadow><boxGeometry args={[PODIUM.w, OPERA.base - PODIUM.y0, PODIUM.l]} /></mesh>
      {sails.map(([x, z, s, h, t], i) => (
        <group key={i} position={[x, OPERA.base, z]} rotation={[-t, 0, 0]}>
          <mesh geometry={G.sail} material={M.white} scale={[s * 0.6, h, s]} rotation={[0, Math.PI / 2, 0]} castShadow />
          <mesh geometry={G.sail} material={M.white} scale={[s * 0.6, h * 0.94, s * 0.9]} rotation={[0, -Math.PI / 2, 0]} castShadow />
        </group>
      ))}
    </group>
  )
}

export default function SydneyLite() {
  const city = useCity(), bridge = useBridge()
  const geo = useMemo(() => ({
    sand: ribbon((z) => coast(z) - 16, (z) => coast(z) + 0.5, -95, -245, 0.03, 80),
    shallow: ribbon((z) => coast(z) + 0.5, (z) => coast(z) + 22, -95, -245, 0.04, 80),
    landN: ribbon(() => -600, (z) => coast(z) + 0.5, 60, HARBOUR_N, 0.01, 160),
    landS: ribbon(() => -600, () => 600, HARBOUR_S, -512, 0.01, 4),
  }), [])
  return (
    <group>
      <hemisphereLight args={['#bfe2ff', '#8a7a5a', 0.9]} />
      <directionalLight position={[-120, 200, 80]} intensity={1.6} color="#fff3dc" />
      <mesh material={M.sea} rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.05, -300]}><planeGeometry args={[1600, 1400]} /></mesh>
      <mesh geometry={geo.landN} material={M.land} receiveShadow />
      <mesh geometry={geo.landS} material={M.land} receiveShadow />
      <mesh geometry={geo.sand} material={M.sand} receiveShadow />
      <mesh geometry={geo.shallow} material={M.shallow} />
      <Waves />
      <Inst list={city.body} geometry={G.box} material={M.inst} />
      <Inst list={city.roof} geometry={G.roof} material={M.inst} />
      <Inst list={city.win} geometry={G.win} material={M.glass} cast={false} receive={false} />
      <Inst list={city.trunk} geometry={G.trunk} material={M.inst} />
      <Inst list={city.frond} geometry={G.frond} material={M.inst} receive={false} />
      <OperaHouse />
      <Inst list={bridge} geometry={G.strut} material={M.steel} />
      {[-1, 1].map((sx) => [-1, 1].map((sz) => ( // granite pylons
        <group key={`${sx}${sz}`} position={[sx * 86, 0, -447 + sz * 6]}>
          <mesh material={M.granite} position={[0, 17, 0]} castShadow><boxGeometry args={[9, 34, 7]} /></mesh>
          <mesh material={M.granite} position={[0, 35, 0]}><boxGeometry args={[7, 2, 5.5]} /></mesh>
        </group>
      )))}
      <mesh material={M.steel} position={[0, 13, -447]} castShadow><boxGeometry args={[400, 1.4, 14]} /></mesh>
      <GlebeHome />
    </group>
  )
}
