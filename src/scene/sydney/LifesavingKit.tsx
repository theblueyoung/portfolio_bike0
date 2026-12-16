import { useEffect, useMemo } from 'react'
import { useFrame } from '@react-three/fiber'
import { useUi } from '../../store/journey'
import { buildLifesaving, disposeLifesaving, lifesavingMaterials, type LifesavingOptions } from './lifesaving'

/**
 * Standalone surf-lifesaving kit (red/yellow patrol flags + lifeguard tower) with a sea-breeze flutter.
 * Not wired into the app. Reduced Motion: the flags hold a fixed rippled pose (no animation).
 */
export default function LifesavingKit({ wind = 1, ...opts }: LifesavingOptions & { wind?: number }) {
  const mats = useMemo(() => lifesavingMaterials(true), [])
  const kit = useMemo(() => buildLifesaving(opts, mats), // eslint-disable-next-line react-hooks/exhaustive-deps
    [mats, JSON.stringify(opts)])
  useFrame((s) => { const reduced = useUi.getState().reduced; kit.update(reduced ? 1.3 : s.clock.elapsedTime, wind) })
  useEffect(() => () => disposeLifesaving(kit.group), [kit])
  useEffect(() => () => Object.values(mats).forEach((m) => { if ('dispose' in m && typeof m.dispose === 'function') m.dispose() }), [mats])
  return <primitive object={kit.group} />
}
