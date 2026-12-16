import { useEffect, useMemo } from 'react'
import { buildPavilion, disposePavilion, pavilionMaterials, type PavilionOptions } from './pavilion'

/**
 * Standalone Australian beach pavilion (not wired into the app yet).
 * Usage: <BeachPavilion position={[x, 0, z]} rotationY={yaw} />  — arcade faces local +Z.
 * LOD switches automatically (three.js renderer updates LOD objects every frame).
 */
export default function BeachPavilion({ position = [0, 0, 0], rotationY = 0, ...opts }: PavilionOptions & { position?: [number, number, number]; rotationY?: number }) {
  const { length, depth, bay, lodDistance, castShadow } = opts
  const mats = useMemo(pavilionMaterials, [])
  const lod = useMemo(() => buildPavilion({ length, depth, bay, lodDistance, castShadow }, mats), [mats, length, depth, bay, lodDistance, castShadow])
  useEffect(() => () => disposePavilion(lod), [lod])
  useEffect(() => () => Object.values(mats).forEach((m) => m.dispose()), [mats])
  return <primitive object={lod} position={position} rotation-y={rotationY} />
}
