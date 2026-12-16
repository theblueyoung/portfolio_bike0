import { useEffect, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { warmup } from './warmup'
import { journey } from '../store/journey'
import { pointAt } from './path'

/** radius around the bike that must be warm before the loading screen lifts (the start area; the rest follows per frame) */
const NEAR_M = 260
const _focus = new THREE.Vector3(), _bike = new THREE.Vector3()

/**
 * Drives the progressive warm-up (scene/warmup.ts). Mounted with the world (inside its Suspense). `onDone` (loading screen)
 * fires once the start area is warm; the rest of the journey is warmed a slice per frame, jump destinations first.
 */
export default function Prewarm({ onDone }: { onDone: () => void }) {
  const { gl, scene, camera } = useThree()
  const done = useRef(false)
  useEffect(() => {
    warmup.attach(gl, scene as THREE.Scene, camera)
    if (import.meta.env.DEV || location.search.includes('debug')) {
      Object.assign(window as unknown as object, { __warm: warmup })
      const b = Number(new URLSearchParams(location.search).get('warmBudget')) // debug knob: slow the warm-up down for tests
      if (b > 0) warmup.fixedCap = b
      if (new URLSearchParams(location.search).get('warmBoost') === '0') warmup.boost = false // debug: no jump boost
    }
    // context lost → restored (GPU reset, driver update, too many contexts…): three rebuilds its state on its own listener
    // (registered first, so it has run by now), but every program / buffer / texture is gone — warm everything again
    const canvas = gl.domElement
    const lost = () => { warmup.lost = true }
    const restored = () => { warmup.lost = false; warmup.reset() }
    canvas.addEventListener('webglcontextlost', lost)
    canvas.addEventListener('webglcontextrestored', restored)
    return () => { canvas.removeEventListener('webglcontextlost', lost); canvas.removeEventListener('webglcontextrestored', restored) }
  }, [gl, scene, camera])
  useFrame(() => warmup.ungate(), -3) // before everyone else: units left out of the last frame are back
  useFrame(() => { // after the other frame callbacks (Rig, Jet…), right before R3F's own render of this frame
    pointAt(journey.current, _bike)
    pointAt(journey.fast ? journey.target : journey.current, _focus)
    warmup.tick(_focus, _bike, journey.fast, NEAR_M)
    if (!done.current && warmup.stats.nearDone) { done.current = true; onDone() }
  })
  return null
}
