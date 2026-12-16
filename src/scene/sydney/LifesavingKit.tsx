import { useEffect, useMemo } from 'react'
import { useFrame } from '@react-three/fiber'
import { useUi } from '../../store/journey'
import { createLifesaving, type LifesavingOptions } from './lifesaving'

/**
 * Standalone surf-lifesaving kit (red/yellow patrol flags + lifeguard tower) with a sea-breeze flutter.
 * Not wired into the app. Reduced Motion: the flags hold a fixed rippled pose (no animation). Unmount frees all GPU resources.
 */
export default function LifesavingKit({ wind = 1, ...opts }: LifesavingOptions & { wind?: number }) {
  const kit = useMemo(() => createLifesaving(opts), // eslint-disable-next-line react-hooks/exhaustive-deps
    [JSON.stringify(opts)])
  useFrame((s) => { const reduced = useUi.getState().reduced; kit.update(reduced ? 1.3 : s.clock.elapsedTime, wind) })
  useEffect(() => () => { kit.dispose() }, [kit])
  return <primitive object={kit.object} />
}
