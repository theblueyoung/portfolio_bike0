import { useEffect, useMemo } from 'react'
import { buildHouses, disposeHouses, houseMaterials, type HouseOptions } from './houses'

/** Standalone Australian suburban houses (federation / weatherboard / terrace variations). Not wired into the app. */
export default function Houses(opts: HouseOptions) {
  const mats = useMemo(houseMaterials, [])
  const h = useMemo(() => buildHouses(opts, mats), // eslint-disable-next-line react-hooks/exhaustive-deps
    [mats, JSON.stringify(opts)])
  useEffect(() => () => disposeHouses(h.lod), [h])
  useEffect(() => () => Object.values(mats).forEach((m) => m.dispose()), [mats])
  return <primitive object={h.lod} />
}
