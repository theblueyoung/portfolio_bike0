import { useEffect, useMemo } from 'react'
import { buildStreet, disposeStreet, streetMaterials, type StreetOptions } from './street'

/**
 * Standalone Australian street kit: lane markings + street lights along a centre-line curve (not wired into the app yet).
 * Usage: <AuStreet curve={someCurve} crossings={[0.3, 0.7]} night={0.6} />
 * `night` (0..1) scales the luminaire lens glow; markings and lights stay at 6 draw calls regardless of length.
 */
export default function AuStreet({ night = 0.3, ...opts }: StreetOptions & { night?: number }) {
  const mats = useMemo(streetMaterials, [])
  const kit = useMemo(() => buildStreet(opts, mats), // eslint-disable-next-line react-hooks/exhaustive-deps
    [mats, opts.curve, opts.lanesPerDirection, opts.laneWidth, opts.bikeLane, opts.bikeLaneWidth, JSON.stringify(opts.crossings), opts.lightSpacing, opts.lightSetback, opts.pictogramEvery])
  useEffect(() => { mats.lens.emissiveIntensity = 0.4 + night * 1.6 }, [mats, night])
  useEffect(() => () => disposeStreet(kit.group), [kit])
  useEffect(() => () => Object.values(mats).forEach((m) => m.dispose()), [mats])
  return <primitive object={kit.group} />
}
