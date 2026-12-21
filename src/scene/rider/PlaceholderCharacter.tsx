import { useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { crankAngle } from './motion'
import { CRANK } from './PlaceholderBike'

const HIP = (s: number) => new THREE.Vector3(0.1 * s, 1.02, 0.28)
const SHOULDER = (s: number) => new THREE.Vector3(0.17 * s, 1.32, -0.04)
const GRIP = (s: number) => new THREE.Vector3(0.24 * s, 1.0, -0.5)
const Y = new THREE.Vector3(0, 1, 0)
const d = new THREE.Vector3(), e = new THREE.Vector3()

function place(o: THREE.Object3D, a: THREE.Vector3, b: THREE.Vector3) {
  d.subVectors(b, a); const len = d.length()
  o.position.copy(a).addScaledVector(d, 0.5)
  o.quaternion.setFromUnitVectors(Y, d.normalize())
  o.scale.set(1, len, 1)
}
/** place along the segment a→b between fractions f0..f1 */
function span(o: THREE.Object3D, a: THREE.Vector3, b: THREE.Vector3, f0: number, f1: number) {
  d.subVectors(b, a); e.copy(a).addScaledVector(d, f0); const p0 = e.clone(); e.copy(a).addScaledVector(d, f1)
  place(o, p0, e)
}

// Character V1 palette (blocked in with primitives; NOT the final model)
const C = { sweater: '#4b4e56', inner: '#f4f1ea', skin: '#e9cbb0', hair: '#6a4a36', denim: '#a9c2dc', sock: '#f08fb0', shoe: '#d9c4a2', bag: '#17181b', frame: '#2b2b2b' }
const M = ({ c }: { c: string }) => <meshStandardMaterial color={c} flatShading />

/** V1-palette placeholder: charcoal knit, denim shorts, pink socks, beige shoes, black crossbody bag, brown short hair, glasses. */
export default function PlaceholderCharacter() {
  const legs = useRef<THREE.Mesh[]>([]), shorts = useRef<THREE.Mesh[]>([]), socks = useRef<THREE.Mesh[]>([])
  const shoes = useRef<THREE.Mesh[]>([]), arms = useRef<THREE.Mesh[]>([]), sleeves = useRef<THREE.Mesh[]>([])
  const ped = useRef(new THREE.Vector3())
  useFrame(() => {
    const a = crankAngle()
    for (let i = 0; i < 2; i++) {
      const s = i === 0 ? -1 : 1, ang = a + (i === 0 ? 0 : Math.PI)
      ped.current.set(0.16 * s, CRANK.y - Math.sin(ang) * 0.17, CRANK.z + Math.cos(ang) * 0.17)
      const hip = HIP(s)
      place(legs.current[i], hip, ped.current)
      span(shorts.current[i], hip, ped.current, 0, 0.4)
      span(socks.current[i], hip, ped.current, 0.78, 0.93)
      shoes.current[i].position.copy(ped.current).add(new THREE.Vector3(0, 0.04, -0.03))
      place(arms.current[i], SHOULDER(s), GRIP(s))
      span(sleeves.current[i], SHOULDER(s), GRIP(s), 0, 0.7)
    }
  })
  const ref = (list: React.MutableRefObject<THREE.Mesh[]>, i: number) => (m: THREE.Mesh | null) => { if (m) list.current[i] = m }
  return (
    <group>
      {/* torso: charcoal knit with white inner collar */}
      <mesh position={[0, 1.17, 0.12]} rotation={[-0.82, 0, 0]} castShadow><capsuleGeometry args={[0.16, 0.4, 4, 8]} /><M c={C.sweater} /></mesh>
      <mesh position={[0, 1.4, -0.12]} rotation={[-0.82, 0, 0]}><cylinderGeometry args={[0.1, 0.1, 0.06, 10]} /><M c={C.inner} /></mesh>
      {/* head, short brown hair, glasses (front = -Z) */}
      <mesh position={[0, 1.6, -0.12]} castShadow><sphereGeometry args={[0.14, 12, 10]} /><M c={C.skin} /></mesh>
      <mesh position={[0, 1.64, -0.09]} castShadow><sphereGeometry args={[0.152, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.62]} /><M c={C.hair} /></mesh>
      {[-0.055, 0.055].map((x) => <mesh key={x} position={[x, 1.61, -0.255]}><torusGeometry args={[0.04, 0.006, 6, 14]} /><M c={C.frame} /></mesh>)}
      {/* crossbody bag: black, strap across torso */}
      <mesh position={[0.2, 1.0, 0.18]} castShadow><boxGeometry args={[0.1, 0.18, 0.22]} /><M c={C.bag} /></mesh>
      <mesh position={[0.02, 1.22, 0.04]} rotation={[-0.82, 0, -0.55]}><boxGeometry args={[0.025, 0.55, 0.34]} /><M c={C.bag} /></mesh>
      {[0, 1].map((i) => (
        <group key={i}>
          <mesh ref={ref(legs, i)} castShadow><cylinderGeometry args={[0.07, 0.06, 1, 8]} /><M c={C.skin} /></mesh>
          <mesh ref={ref(shorts, i)} castShadow><cylinderGeometry args={[0.095, 0.095, 1, 8]} /><M c={C.denim} /></mesh>
          <mesh ref={ref(socks, i)} castShadow><cylinderGeometry args={[0.065, 0.065, 1, 8]} /><M c={C.sock} /></mesh>
          <mesh ref={ref(shoes, i)} castShadow><boxGeometry args={[0.11, 0.07, 0.26]} /><M c={C.shoe} /></mesh>
          <mesh ref={ref(arms, i)} castShadow><cylinderGeometry args={[0.045, 0.04, 1, 8]} /><M c={C.skin} /></mesh>
          <mesh ref={ref(sleeves, i)} castShadow><cylinderGeometry args={[0.06, 0.06, 1, 8]} /><M c={C.sweater} /></mesh>
        </group>
      ))}
    </group>
  )
}
