import { useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { WHEEL_RADIUS as R } from '../../config/models'
import { crankAngle, wheelAngle } from './motion'

export const CRANK = new THREE.Vector3(0, 0.34, 0.1)
const frame = '#cfd3d9', dark = '#2a2c31'

/** Neutral placeholder bike (replace with GLB via src/config/models.ts). */
export default function PlaceholderBike() {
  const wf = useRef<THREE.Group>(null!), wr = useRef<THREE.Group>(null!), crank = useRef<THREE.Group>(null!)
  useFrame(() => {
    wf.current.rotation.x = wr.current.rotation.x = wheelAngle()
    crank.current.rotation.x = crankAngle()
  })
  return (
    <group>
      {[{ r: wf, z: -0.62 }, { r: wr, z: 0.62 }].map((w, i) => (
        <group key={i} position={[0, R, w.z]}>
          <group ref={w.r}>
            <mesh rotation={[0, Math.PI / 2, 0]} castShadow><torusGeometry args={[R - 0.03, 0.035, 6, 20]} /><meshStandardMaterial color={dark} flatShading /></mesh>
            {[0, 1, 2, 3].map((k) => <mesh key={k} rotation={[(k * Math.PI) / 4, 0, 0]}><boxGeometry args={[0.012, R * 1.9, 0.012]} /><meshStandardMaterial color="#bbb" /></mesh>)}
          </group>
        </group>
      ))}
      <mesh position={[0, 0.62, 0.12]} rotation={[Math.PI / 2 - 0.2, 0, 0]} castShadow><cylinderGeometry args={[0.025, 0.025, 1.0, 6]} /><meshStandardMaterial color={frame} flatShading /></mesh>
      <mesh position={[0, 0.58, 0.34]} rotation={[0.3, 0, 0]} castShadow><cylinderGeometry args={[0.025, 0.025, 0.7, 6]} /><meshStandardMaterial color={frame} flatShading /></mesh>
      <mesh position={[0, 0.65, -0.52]} rotation={[-0.25, 0, 0]} castShadow><cylinderGeometry args={[0.025, 0.025, 0.7, 6]} /><meshStandardMaterial color={frame} flatShading /></mesh>
      <mesh position={[0, 1.0, -0.5]} rotation={[0, 0, Math.PI / 2]} castShadow><cylinderGeometry args={[0.02, 0.02, 0.56, 6]} /><meshStandardMaterial color={dark} /></mesh>
      <mesh position={[0, 0.9, 0.3]} castShadow><boxGeometry args={[0.08, 0.05, 0.28]} /><meshStandardMaterial color={dark} /></mesh>
      <group ref={crank} position={[0, CRANK.y, CRANK.z]}><mesh rotation={[0, 0, Math.PI / 2]}><cylinderGeometry args={[0.04, 0.04, 0.3, 8]} /><meshStandardMaterial color="#999" /></mesh></group>
    </group>
  )
}
