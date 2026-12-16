import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { useUi } from '../../store/journey'
import { buildVegetation, disposeVegetation, type VegOptions } from './vegetation'

/**
 * Standalone Australian vegetation (gum, Norfolk pine, palm, shrub) with per-instance distance LOD and wind sway.
 * LOD re-partition runs ~5×/s (not every frame). Reduced Motion: frozen pose. Not wired into the app.
 */
export default function Vegetation({ wind = 1, ...opts }: VegOptions & { wind?: number }) {
  const veg = useMemo(() => buildVegetation(opts), // eslint-disable-next-line react-hooks/exhaustive-deps
    [JSON.stringify(opts)])
  const acc = useRef(1)
  useFrame((s, dt) => {
    acc.current += dt
    if (acc.current > 0.2) { acc.current = 0; veg.updateLod(s.camera) }
    veg.update(useUi.getState().reduced ? 2 : s.clock.elapsedTime, wind)
  })
  useEffect(() => () => disposeVegetation(veg.group), [veg])
  return <primitive object={veg.group} />
}
