import { useMemo } from 'react'
import AuStreet from './AuStreet'
import Houses from './Houses'
import Vegetation from './Vegetation'
import { streetExample } from './streetExample.config'

/** Placement example (not wired into the app): street kit + houses + street trees, see streetExample.ts. */
export default function StreetExample({ night = 0.3 }: { night?: number }) {
  const ex = useMemo(streetExample, [])
  return (
    <group>
      <AuStreet {...ex.street} night={night} />
      <Houses lots={ex.lots} />
      <Vegetation plants={ex.plants} />
    </group>
  )
}
