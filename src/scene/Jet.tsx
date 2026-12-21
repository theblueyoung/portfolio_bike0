import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { journey } from '../store/journey'
import { pointAt, sydP } from './path'

/**
 * Seoul → Sydney: a distant airliner crossing the sky ahead with a long soft contrail, only during the transition window.
 * Deliberately small and far (a real sighting, not a game effect). Heading is fixed to +X→ so it reads as "leaving".
 */
export default function Jet() {
  const g = useRef<THREE.Group>(null!)
  const trailMat = useMemo(() => new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, fog: false, uniforms: { uA: { value: 0 } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: 'uniform float uA; varying vec2 vUv; void main(){ float along = pow(vUv.x, 1.6); float across = 1.0 - abs(vUv.y - 0.5) * 2.0; gl_FragColor = vec4(1.0, 0.97, 0.92, along * smoothstep(0.0, 0.9, across) * 0.75 * uA); }',
  }), [])
  const p = useMemo(() => new THREE.Vector3(), [])
  useFrame(() => {
    const q = sydP(journey.current)
    g.current.visible = q > 0 && q < 1
    if (!g.current.visible) return
    pointAt(journey.current, p)
    const k = Math.sin(Math.PI * q)
    trailMat.uniforms.uA.value = Math.min(1, k * 2.2)
    g.current.position.set(p.x - 190 + q * 330, p.y + 120 + q * 8, p.z - 330 + q * 40)
  })
  return (
    <group ref={g} visible={false}>
      <mesh rotation={[0, 0, 0]}><boxGeometry args={[9, 1.1, 1.1]} /><meshBasicMaterial color="#f4f1ea" fog={false} /></mesh>
      <mesh position={[-0.6, 0.1, 0]}><boxGeometry args={[2.4, 0.15, 11]} /><meshBasicMaterial color="#e5e1d8" fog={false} /></mesh>
      <mesh position={[-4, 0.9, 0]}><boxGeometry args={[1.2, 1.8, 0.15]} /><meshBasicMaterial color="#e5e1d8" fog={false} /></mesh>
      <mesh position={[-135, 0, 0]} material={trailMat}><planeGeometry args={[260, 2.4]} /></mesh>
    </group>
  )
}
