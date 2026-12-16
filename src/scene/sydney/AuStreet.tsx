import { useEffect, useMemo } from 'react'
import { createStreet, type StreetOptions } from './street'

/**
 * Standalone Australian street kit: lane markings + street lights along a centre-line curve (not wired into the app yet).
 * Usage: <AuStreet curve={someCurve} crossings={[0.3, 0.7]} night={0.6} />
 * `night` (0..1) scales the luminaire lens glow; markings and lights stay at 6 draw calls regardless of length.
 * Unmount frees all GPU resources.
 */
export default function AuStreet({ night = 0.3, ...opts }: StreetOptions & { night?: number }) {
  const kit = useMemo(() => createStreet(opts), // eslint-disable-next-line react-hooks/exhaustive-deps
    [opts.curve, opts.lanesPerDirection, opts.laneWidth, opts.bikeLane, opts.bikeLaneWidth, JSON.stringify(opts.crossings), opts.lightSpacing, opts.lightSetback, opts.pictogramEvery])
  useEffect(() => { kit.mats.lens.emissiveIntensity = 0.4 + night * 1.6 }, [kit, night])
  useEffect(() => () => { kit.dispose() }, [kit])
  return <primitive object={kit.object} />
}
