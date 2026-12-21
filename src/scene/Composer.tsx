import { useEffect, useMemo } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js'
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js'
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js'
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js'
import { SMAAPass } from 'three/examples/jsm/postprocessing/SMAAPass.js'

const P = new URLSearchParams(location.search)
export const COMPOSER = P.get('post') === '1'
const AO = P.get('ao') !== '0', BLOOM = P.get('bloom') !== '0', SAMPLES = Number(P.get('msaa') ?? 0), AO_HALF = P.get('aohalf') !== '0', AO_N = Number(P.get('aon') ?? 6)

/** Opt-in (?post=1) screen-space chain: MSAA scene → GTAO contact shadows → soft bloom → tone map (Post.tsx grade). Under evaluation. */
export default function Composer() {
  const { gl, scene, camera, size } = useThree()
  const { composer, ao } = useMemo(() => {
    const composer = new EffectComposer(gl, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: SAMPLES }))
    composer.addPass(new RenderPass(scene, camera))
    const ao = AO ? new GTAOPass(scene, camera, 1, 1) : null
    if (ao) { ao.updateGtaoMaterial({ radius: 0.6, distanceExponent: 1.5, thickness: 1, scale: 1, samples: AO_N }); ao.blendIntensity = 0.85; composer.addPass(ao) }
    if (BLOOM) composer.addPass(new UnrealBloomPass(new THREE.Vector2(256, 256), 0.18, 0.5, 0.92))
    composer.addPass(new OutputPass())
    if (!SAMPLES) composer.addPass(new SMAAPass())
    return { composer, ao }
  }, [gl, scene, camera])
  useEffect(() => { const d = gl.getPixelRatio(); composer.setPixelRatio(d); composer.setSize(size.width, size.height); ao?.setSize(size.width * d * (AO_HALF ? 0.5 : 1), size.height * d * (AO_HALF ? 0.5 : 1)) }, [composer, ao, gl, size])
  useEffect(() => () => composer.dispose(), [composer])
  useFrame((_, dt) => composer.render(dt), 1)
  return null
}
