import { lazy, Suspense, useRef, type ReactNode } from 'react'
import Prewarm from './Prewarm'
import { FOG_EXP2_K } from './env'
import { Canvas, useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import World from './World'
import Sky from './Sky'
import Lighting from './Lighting'
import Rider from './rider/Rider'
import Rig from './Rig'
import SydneyLite from './SydneyLite'
import SydneyFilm from './SydneyFilm'
import GateMist from './GateMist'
import CloudPuffs from './CloudPuffs'
import { GATE_Z } from './path'
import { GRADED } from './Post'
// opt-in (?post=1) and heavy (postprocessing passes): loaded only when asked for
const COMPOSER = new URLSearchParams(location.search).get('post') === '1'
const Composer = lazy(() => import('./Composer'))
import { useUi, journey } from '../store/journey'
import { story, STORY } from '../store/story'
import { QUALITY } from '../config/quality'
import { film, FILM_ORIGIN, FILM_CUT } from './RouteFilm'

/** ?lite=1 keeps the lightweight SydneyLite; otherwise the full SydneyFilm is used. */
const USE_LITE = typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('lite') === '1'

/** owner 12/24: once the rider is through the gate nothing of Seoul stays (no road, no lights) - only the clouds */
const passedGate = (camZ: number) => story.phase === 'pass' && camZ < GATE_Z - 10.5 // owner 12/24: once the lens is past the cloud wall the street behind the gate must not show

/** Shows its children only while the film is (or is not) running. Always mounted, so nothing reloads on the swap. */
function FilmLayer({ during, children, position, from = 0, hide }: { during: boolean; children: ReactNode; position?: THREE.Vector3; from?: number; hide?: (camZ: number) => boolean }) {
  const g = useRef<THREE.Group>(null!)
  useFrame(({ camera }) => { g.current.visible = during === film.active && (!during || film.time >= from) && !(hide && hide(camera.position.z)) }) // runs after Rig (-1), same frame as the switch
  return <group ref={g} position={position} visible={during === film.active}>{children}</group>
}

/**
 * Film first-person shots (take-off before FILM_CUT[0], landing after FILM_CUT[1]): the camera sits inside the hero, so the rider root is hidden.
 * Rider renders [root group, Flight]; only the root (first child) is masked — Flight (cloud deck) stays visible.
 * Rider re-shows its root every film frame, so this must run after it: same priority 0, subscribed later (parent effects run after
 * the child's), hence after Rider's useFrame. Rig (-1) has already written story.fp = film camera's first-person flag this frame.
 */
function RiderMask({ children }: { children: ReactNode }) {
  const g = useRef<THREE.Group>(null!)
  useFrame(() => {
    const root = g.current.children[0]
    if (root && film.active && story.fp) root.visible = false
  })
  return <group ref={g}>{children}</group>
}

export default function Scene() {
  const sun = useRef<THREE.DirectionalLight>(null)
  const setReady = useUi((u) => u.setReady)
  const setWarm = useUi((u) => u.setWarm)
  return (
    <Canvas
      shadows="percentage"
      dpr={QUALITY.dpr}
      camera={{ fov: 52, near: 0.1, far: 1500, position: [0, 4, 8] }}
      gl={{ antialias: QUALITY.antialias, powerPreference: 'high-performance', toneMapping: GRADED ? THREE.CustomToneMapping : THREE.ACESFilmicToneMapping, toneMappingExposure: 1.15 }}
      onCreated={() => setReady()}
    >
      <fogExp2 attach="fog" args={['#f1d8bc', FOG_EXP2_K / 230]} /> {/* density set per frame from the chapter (Rig) */}
      <Sky />
      <Lighting sun={sun} />
      <Suspense fallback={null}><FilmLayer during={false} hide={passedGate}><World /><GateMist /></FilmLayer><RiderMask><Rider /></RiderMask><Prewarm onDone={setWarm} /></Suspense>
      {/* cinema-local origin = T_PASS world point (FILM_ORIGIN) */}
      <FilmLayer during position={FILM_ORIGIN} from={FILM_CUT[0]} /* owner 12/18: no ground under the take-off - only sky and cloud until the cut inside the cloud layer */><Suspense fallback={null}>{USE_LITE ? <SydneyLite /> : <SydneyFilm />}</Suspense></FilmLayer>
      <CloudPuffs />
      <Rig sun={sun} />
      {COMPOSER && <Suspense fallback={null}><Composer /></Suspense>}
    </Canvas>
  )
}
