import { useEffect, useMemo } from 'react'
import { createHouses, type HouseOptions } from './houses.build'

/** Standalone Australian suburban houses (federation / weatherboard / terrace variations). Not wired into the app. Unmount frees all GPU resources. */
export default function Houses(opts: HouseOptions) {
  const kit = useMemo(() => createHouses(opts), // eslint-disable-next-line react-hooks/exhaustive-deps
    [JSON.stringify(opts)])
  useEffect(() => () => { kit.dispose() }, [kit])
  return <primitive object={kit.object} />
}
