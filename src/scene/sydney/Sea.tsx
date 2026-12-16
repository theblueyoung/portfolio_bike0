import { useEffect, useMemo } from 'react'
import { useFrame } from '@react-three/fiber'
import { createSea, setSeaTime, type SeaOptions } from './sea.build'
import { useUi } from '../../store/journey'

/** Thin R3F wrapper for the Sydney sea (independent module). Animates unless Reduced Motion is on. */
export default function Sea({ position = [0, 0, 0] as [number, number, number], ...o }: SeaOptions & { position?: [number, number, number] }) {
  const sea = useMemo(() => createSea(o), [o.width, o.depth]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => { sea.dispose() }, [sea])
  useFrame(({ clock }) => { if (!useUi.getState().reduced) setSeaTime(sea.material, clock.elapsedTime) })
  return <primitive object={sea.object} position={position} />
}
