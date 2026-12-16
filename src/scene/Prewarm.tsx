import { useEffect, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { warmup } from './warmup'
import { journey } from '../store/journey'
import { pointAt } from './path'

/** radius around the bike that must be warm (besides what is on screen) before the loading screen lifts. 0: only the
 *  first view, like the plain first frame before the warm-up (MacBook: 260 m lifted the loading screen 0.8–1.4 s later);
 *  the rest follows per frame while the intro is up, and anything not warm yet sits out a frame instead of stalling it */
const NEAR_M = 0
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
      warmup.watchMisses() // debug: __warm.misses = programs linked on a visible frame, with their key difference
    }
    // context lost → restored (GPU reset, driver update, too many contexts…): three rebuilds its state on its own listener
    // (registered first, so it has run by now), but every program / buffer / texture is gone — warm everything again
    const canvas = gl.domElement
    const lost = () => { warmup.lost = true }
    const restored = () => { warmup.lost = false; warmup.reset() }
    canvas.addEventListener('webglcontextlost', lost)
    canvas.addEventListener('webglcontextrestored', restored)
    // input → the mirror's heavy warm-up passes wait for the next idle moment (or a jump)
    const input = () => warmup.noteInput(), evs = ['wheel', 'keydown', 'pointerdown', 'touchstart'] as const
    for (const e of evs) window.addEventListener(e, input, { passive: true, capture: true })
    return () => {
      canvas.removeEventListener('webglcontextlost', lost); canvas.removeEventListener('webglcontextrestored', restored)
      for (const e of evs) window.removeEventListener(e, input, { capture: true })
    }
  }, [gl, scene, camera])
  useFrame(() => warmup.ungate(), -3) // before everyone else: units left out of the last frame are back
  useFrame((_, dt) => { // after the other frame callbacks (Rig, Jet…), right before R3F's own render of this frame
    pointAt(journey.current, _bike)
    pointAt(journey.fast ? journey.target : journey.current, _focus)
    warmup.tick(_focus, _bike, journey.fast, NEAR_M, dt)
    if (!done.current && warmup.stats.nearDone) { done.current = true; onDone() }
  })
  return null
}
