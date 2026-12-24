import { useMemo } from 'react'
import * as THREE from 'three'
import Inst, { xf, type InstItem } from './Inst'
import { crownGeometry, foliage } from './Foliage'
import { mat } from './materials'

/** Owner 12/24: behind the rider at the start line (the About shot) the street comes out of a park: a dense grove on both sides and a
 *  paved promenade that forks off the road into the trees, with benches and lamps along it. One RNG stream, all instanced. */
function rng(seed: number) { return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 } }
const col = (h: string) => new THREE.Color(h)
// promenade centre-lines: x as a function of z (they leave the road near z=14 and wind away into the grove)
const PATHS = [(z: number) => -7.5 - (z - 12) * 0.32 - Math.sin((z - 12) * 0.09) * 3, (z: number) => 7.5 + (z - 12) * 0.32 + Math.sin((z - 12) * 0.09) * 3]
const Z0 = 12, Z1 = 112

/** Arts-centre style hall at the end of the promenade, right in front of the mountains: stone podium, glazed hall, colonnade, a brimmed hat roof. */
function ArtsHall() {
  const M = useMemo(() => ({
    stone: new THREE.MeshStandardMaterial({ color: '#d9cdb8', roughness: 0.92 }),
    glass: new THREE.MeshStandardMaterial({ color: '#35454f', roughness: 0.25, metalness: 0.4 }),
    roof: new THREE.MeshStandardMaterial({ color: '#4a4f57', roughness: 0.7, side: THREE.DoubleSide }),
    fin: new THREE.MeshStandardMaterial({ color: '#efe8da', roughness: 0.85 }),
  }), [])
  const fins = useMemo(() => Array.from({ length: 15 }, (_, i) => -28 + i * 4), [])
  return (
    <group position={[0, 0, 128]} rotation={[0, 0, 0]}>
      <mesh position={[0, 2, 0]} material={M.stone}><boxGeometry args={[110, 4, 46]} /></mesh>
      <mesh position={[0, 11, 0]} material={M.stone}><boxGeometry args={[78, 14, 30]} /></mesh>
      <mesh position={[0, 10, -15.2]} material={M.glass}><boxGeometry args={[70, 10, 0.6]} /></mesh>
      {fins.map((x) => <mesh key={x} position={[x, 9, -16.6]} material={M.fin}><boxGeometry args={[1.1, 16, 2.2]} /></mesh>)}
      <mesh position={[-52, 8, 0]} material={M.stone}><boxGeometry args={[26, 12, 28]} /></mesh>
      <mesh position={[52, 8, 0]} material={M.stone}><boxGeometry args={[26, 12, 28]} /></mesh>
      <mesh position={[0, 20.5, 0]} material={M.roof}><cylinderGeometry args={[12, 12, 6, 40]} /></mesh>
      <mesh position={[0, 16.2, 0]} material={M.roof}><cylinderGeometry args={[12, 40, 4.4, 48, 1, true]} /></mesh>
      <mesh position={[0, 23.8, 0]} material={M.roof}><cylinderGeometry args={[2, 12, 1.4, 40]} /></mesh>
    </group>
  )
}

export default function StartPark() {
  const geo = useMemo(() => ({ crown: crownGeometry(), trunk: new THREE.CylinderGeometry(0.13, 0.2, 1.4, 6), box: new THREE.BoxGeometry(1, 1, 1), pole: new THREE.CylinderGeometry(1, 1, 1, 6) }), [])
  const L = useMemo(() => {
    const r = rng(2024), trees: InstItem[] = [], trunks: InstItem[] = [], path: InstItem[] = [], wood: InstItem[] = [], steel: InstItem[] = [], lamps: InstItem[] = []
    const greens = ['#4f7f45', '#5f8f52', '#456f3d', '#6c9a58', '#3f6a3a'].map(col)
    const nearPath = (x: number, z: number) => PATHS.some((p) => Math.abs(x - p(z)) < 3.4)
    for (let i = 0; i < 520; i++) {
      const side = r() < 0.5 ? -1 : 1, z = Z0 + 2 + Math.pow(r(), 0.85) * (Z1 - Z0), x = side * (6.5 + Math.pow(r(), 1.2) * 70)
      if (nearPath(x, z) || (z > 44 && Math.abs(x) < 38)) continue // keep a clear view of the hall
      const s = 1.1 + r() * 1.9
      trunks.push({ m: xf(x, 0.7 * s, z, s, s, s), c: col('#6e5640') })
      trees.push({ m: xf(x, 2.6 * s, z, s * 1.2, s * 1.3, s * 1.2, r() * 3), c: greens[Math.floor(r() * greens.length)].clone().multiplyScalar(0.85 + r() * 0.3) })
    }
    for (const p of PATHS) {
      for (let z = Z0; z < Z1; z += 2) {
        const x0 = p(z), x1 = p(z + 2), yaw = Math.atan2(x1 - x0, 2)
        path.push({ m: xf((x0 + x1) / 2, 0.03, z + 1, 2.8, 0.06, 2.4, yaw), c: col(Math.floor(z / 2) % 2 ? '#cfc3ae' : '#c7baa4') })
      }
      for (let z = Z0 + 10; z < Z1 - 6; z += 22) {
        const side = Math.sign(p(z)), x = p(z) + side * 2.0, yaw = side > 0 ? Math.PI / 2 : -Math.PI / 2
        wood.push({ m: xf(x, 0.45, z, 0.5, 0.08, 1.8, yaw), c: col('#a16541') }, { m: xf(x + side * 0.22, 0.8, z, 0.08, 0.55, 1.8, yaw), c: col('#a16541') })
        steel.push({ m: xf(x, 0.22, z - 0.7, 0.45, 0.44, 0.07), c: col('#30393b') }, { m: xf(x, 0.22, z + 0.7, 0.45, 0.44, 0.07), c: col('#30393b') })
        lamps.push({ m: xf(p(z) - side * 1.8, 2.2, z + 9, 0.1, 4.4, 0.1), c: col('#30393b') })
      }
    }
    return { trees, trunks, path, wood, steel, lamps }
  }, [])
  const m = useMemo(() => mat('#ffffff', { rough: 1 }), [])
  return (
    <>
      <ArtsHall />
      <Inst list={L.path} geometry={geo.box} material={m} cast={false} />
      <Inst list={L.wood} geometry={geo.box} material={m} cast={false} />
      <Inst list={L.steel} geometry={geo.box} material={m} cast={false} />
      <Inst list={L.lamps} geometry={geo.pole} material={m} cast={false} />
      <Inst list={L.trunks} geometry={geo.trunk} material={m} cast={false} />
      <Inst list={L.trees} geometry={geo.crown} material={foliage} cast={false} />
    </>
  )
}
