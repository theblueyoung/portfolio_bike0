import { useMemo } from 'react'
import * as THREE from 'three'
import BeachPavilion from './BeachPavilion'
import LifesavingKit from './LifesavingKit'
import Promenade from './Promenade'
import Vegetation from './Vegetation'
import { BEACH_EXAMPLE, WATER_Z, PROM_H } from './beachExample'

/** Placement example (not wired into the app): terrace + pavilion, promenade with stairs, sand, patrol flags and tower. */
export default function BeachExample({ position = [0, 0, 0] as [number, number, number], rotationY = 0 }) {
  const { terrace, pavilion, promenade, lifesaving, sand, plants } = BEACH_EXAMPLE
  const curve = useMemo(() => new THREE.LineCurve3(new THREE.Vector3(promenade.from[0], 0, promenade.from[1]), new THREE.Vector3(promenade.to[0], 0, promenade.to[1])), [promenade])
  const sandLen = sand.to - sand.from, terLen = terrace.to - terrace.from
  return (
    <group position={position} rotation-y={rotationY}>
      <mesh rotation-x={-Math.PI / 2} position={[0, PROM_H - 0.01, terrace.from + terLen / 2]} receiveShadow>
        <planeGeometry args={[terrace.width, terLen]} /><meshStandardMaterial color="#d2ccbf" roughness={0.95} />
      </mesh>
      <mesh rotation-x={-Math.PI / 2} position={[0, 0.005, sand.from + sandLen / 2]} receiveShadow>
        <planeGeometry args={[sand.width, sandLen]} /><meshStandardMaterial color="#e6d3a8" roughness={1} />
      </mesh>
      <mesh rotation-x={-Math.PI / 2} position={[0, 0.01, WATER_Z + 60]} receiveShadow>
        <planeGeometry args={[sand.width, 120]} /><meshStandardMaterial color="#3f7f95" roughness={0.3} metalness={0.1} />
      </mesh>
      <BeachPavilion position={pavilion.position} rotationY={pavilion.rotationY} length={pavilion.length} depth={pavilion.depth} />
      <Promenade curve={curve} width={promenade.width} height={promenade.height} stairs={promenade.stairs} seaSide={1} />
      <LifesavingKit {...lifesaving} />
      <group position={[0, PROM_H, 0]}><Vegetation plants={plants} /></group>
    </group>
  )
}
