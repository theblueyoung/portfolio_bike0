import BeachPavilion from './BeachPavilion'
import LifesavingKit from './LifesavingKit'
import { BEACH_EXAMPLE, WATER_Z } from './beachExample'

/** Placement example (not wired into the app): pavilion + patrol flags + tower on a sand plane with a simple water edge. */
export default function BeachExample({ position = [0, 0, 0] as [number, number, number], rotationY = 0 }) {
  const { pavilion, lifesaving, sand } = BEACH_EXAMPLE
  const sandLen = sand.to - sand.from
  return (
    <group position={position} rotation-y={rotationY}>
      <mesh rotation-x={-Math.PI / 2} position={[0, 0.005, sand.from + sandLen / 2]} receiveShadow>
        <planeGeometry args={[sand.width, sandLen]} /><meshStandardMaterial color="#e6d3a8" roughness={1} />
      </mesh>
      <mesh rotation-x={-Math.PI / 2} position={[0, 0.01, WATER_Z + 60]} receiveShadow>
        <planeGeometry args={[sand.width, 120]} /><meshStandardMaterial color="#3f7f95" roughness={0.3} metalness={0.1} />
      </mesh>
      <BeachPavilion position={pavilion.position} rotationY={pavilion.rotationY} length={pavilion.length} depth={pavilion.depth} />
      <LifesavingKit {...lifesaving} />
    </group>
  )
}
