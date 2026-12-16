import { Suspense, useRef } from 'react'
import { Canvas } from '@react-three/fiber'
import * as THREE from 'three'
import { FOG_EXP2_K } from './env'
import World from './World'
import Sky from './Sky'
import Jet from './Jet'
import { SUN_COLOR } from './materials'
import Rider from './rider/Rider'
import Rig from './Rig'
import Prewarm from './Prewarm'
import { useUi } from '../store/journey'
import { QUALITY } from '../config/quality'

export default function Scene() {
  const sun = useRef<THREE.DirectionalLight>(null)
  const setReady = useUi((u) => u.setReady)
  const setWarm = useUi((u) => u.setWarm)
  return (
    <Canvas
      shadows="percentage"
      dpr={QUALITY.dpr}
      camera={{ fov: 52, near: 0.1, far: 1500, position: [0, 4, 8] }}
      gl={{ antialias: QUALITY.antialias, powerPreference: 'high-performance', toneMapping: THREE.ACESFilmicToneMapping, toneMappingExposure: 1.15 }}
      onCreated={() => setReady()}
    >
      <fogExp2 attach="fog" args={['#f1d8bc', FOG_EXP2_K / 230]} /> {/* density set per frame from the chapter (Rig) */}
      <Sky />
      <Jet />
      <hemisphereLight args={['#cfe0f5', '#c7a57c', 0.6]} /> {/* sky fill 0.8 → 0.6: sunny-day shadow contrast (~0.36–0.43 of lit) */}
      <directionalLight ref={sun} intensity={2.7} color={SUN_COLOR} castShadow shadow-mapSize={[QUALITY.shadowMap, QUALITY.shadowMap]} shadow-bias={-0.0004} shadow-normalBias={0.04}
        shadow-camera-left={-50} shadow-camera-right={50} shadow-camera-top={50} shadow-camera-bottom={-50} shadow-camera-near={1} shadow-camera-far={220} />
      <directionalLight position={[30, 26, 90]} intensity={0.75} color="#ffe0bd" />
      <Suspense fallback={null}><World /><Rider /><Prewarm onDone={setWarm} /></Suspense> {/* the loading screen lifts only once the whole journey is compiled + uploaded */}
      <Rig sun={sun} />
    </Canvas>
  )
}
