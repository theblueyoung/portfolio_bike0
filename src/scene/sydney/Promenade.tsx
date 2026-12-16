import { useEffect, useMemo } from 'react'
import { createPromenade, type PromenadeOptions } from './promenade.build'

/** Standalone beach promenade (sea wall, walk, railing, stairs to the sand). Not wired into the app. Unmount frees all GPU resources. */
export default function Promenade(opts: PromenadeOptions) {
  const kit = useMemo(() => createPromenade(opts), // eslint-disable-next-line react-hooks/exhaustive-deps
    [opts.curve, opts.width, opts.height, opts.seaSide, JSON.stringify(opts.stairs), opts.stairWidth, opts.postSpacing, opts.railLod])
  useEffect(() => () => { kit.dispose() }, [kit])
  return <primitive object={kit.object} />
}
