import { useEffect, useMemo } from 'react'
import { buildPromenade, disposePromenade, type PromenadeOptions } from './promenade'

/** Standalone beach promenade (sea wall, walk, railing, stairs to the sand). Not wired into the app. */
export default function Promenade(opts: PromenadeOptions) {
  const kit = useMemo(() => buildPromenade(opts), // eslint-disable-next-line react-hooks/exhaustive-deps
    [opts.curve, opts.width, opts.height, opts.seaSide, JSON.stringify(opts.stairs), opts.stairWidth, opts.postSpacing, opts.railLod])
  useEffect(() => () => disposePromenade(kit.group), [kit])
  return <primitive object={kit.group} />
}
