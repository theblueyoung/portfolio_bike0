import { useEffect, useMemo } from 'react'
import { createPavilion, type PavilionOptions } from './pavilion'

/**
 * Standalone Australian beach pavilion (not wired into the app yet).
 * Usage: <BeachPavilion position={[x, 0, z]} rotationY={yaw} />  — arcade faces local +Z.
 * LOD switches automatically (three.js renderer updates LOD objects every frame). Unmount frees all GPU resources.
 */
export default function BeachPavilion({ position = [0, 0, 0], rotationY = 0, ...opts }: PavilionOptions & { position?: [number, number, number]; rotationY?: number }) {
  const { length, depth, bay, lodDistance, castShadow } = opts
  const kit = useMemo(() => createPavilion({ length, depth, bay, lodDistance, castShadow }), [length, depth, bay, lodDistance, castShadow])
  useEffect(() => () => { kit.dispose() }, [kit])
  return <primitive object={kit.object} position={position} rotation-y={rotationY} />
}
