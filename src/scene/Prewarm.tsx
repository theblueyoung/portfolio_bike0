import { Suspense, useEffect, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { useGLTF } from '@react-three/drei'
import { compileAll, stableShadowDepth, uploadPass } from './prewarm'
import { LANDMARKS } from '../config/models'
import { Safe } from './rider/Glb'

const GLBS = Object.values(LANDMARKS).flatMap((c) => (c ? [import.meta.env.BASE_URL + c.path] : []))

/** Suspends until the landmark GLBs (already preloading, shared cache with Landmarks.tsx) are in, so they get prewarmed too. */
function WaitGlbs() {
  useGLTF(GLBS)
  return null
}

/** Compile + upload everything once, then report ready (lifts the loading screen). */
function Run({ onDone }: { onDone: () => void }) {
  const { gl, scene, camera } = useThree()
  const step = useRef<'compile' | 'upload' | 'done'>('compile')
  const first = useRef(true)
  useEffect(() => {
    let alive = true
    const warm = () => {
      step.current = 'compile'
      stableShadowDepth(scene)
      compileAll(gl, scene, camera).catch(() => {}).finally(() => { if (alive) step.current = 'upload' })
    }
    warm()
    // context lost → restored (GPU reset, driver update, too many contexts…): three rebuilds its state on its own listener
    // (registered first, so it has run by now), but every program / buffer / texture is gone — warm the whole journey
    // again so the next chapter jump doesn't stall like before the prewarm (PM-LIFECYCLE-P)
    const canvas = gl.domElement
    canvas.addEventListener('webglcontextrestored', warm)
    return () => { alive = false; canvas.removeEventListener('webglcontextrestored', warm) }
  }, [gl, scene, camera])
  useFrame(() => { // runs after the other frame callbacks (Rig, Jet…) and before R3F's own render of this frame
    if (step.current !== 'upload' || gl.getContext().isContextLost()) return
    step.current = 'done'
    try { uploadPass(gl, scene, camera) } finally { if (first.current) { first.current = false; onDone() } }
  })
  return null
}

/** Mounted with the world (inside its Suspense). A GLB that fails to load is left to its placeholder (Landmarks' own Safe); prewarm still runs. */
export default function Prewarm({ onDone }: { onDone: () => void }) {
  if (!GLBS.length) return <Run onDone={onDone} />
  return <Safe fallback={<Run onDone={onDone} />}><Suspense fallback={null}><WaitGlbs /><Run onDone={onDone} /></Suspense></Safe>
}
