import { useFrame } from '@react-three/fiber'
import { journey } from '../store/journey'
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import * as THREE from 'three'
import { pointAt, tangentAt, rightOf, yawOf, tAtZ, sydP, tAtWorldZ, RIVER } from './path'
const T_NAM0 = tAtWorldZ(RIVER.zSouth - 45), T_NAM1 = tAtWorldZ(RIVER.zNorth - 20) // Namsan slides out between mid-deck and the north bank
import { useGLTF } from '@react-three/drei'
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js'
import { Suspense } from 'react'
import { Bundang, Mountain, Harbour } from './SceneDetails'
import Gwanghwamun from './Gwanghwamun'
import { LANDMARKS } from '../config/models'
import { Safe } from './rider/Glb'
import { warmup } from './warmup'

/**
 * Procedural placeholder landmarks per chapter (primitive geometry, shared materials).
 * Each is positioned by path progress `t` and lateral offset `off` (+ = right of travel). Replace with chapter GLBs later.
 */
const mats = new Map<string, THREE.MeshStandardMaterial>()
const mat = (color: string, emissive?: string) => {
  const k = color + (emissive ?? '')
  if (!mats.has(k)) mats.set(k, new THREE.MeshStandardMaterial({ color, flatShading: true, roughness: 0.9, ...(emissive ? { emissive, emissiveIntensity: 0.7 } : {}) }))
  return mats.get(k)!
}
const Box = ({ p, s, c, e, r }: { p: [number, number, number]; s: [number, number, number]; c: string; e?: string; r?: [number, number, number] }) => (
  <mesh position={p} rotation={r} material={mat(c, e)} castShadow receiveShadow><boxGeometry args={s} /></mesh>
)

function At({ z, off = 0, children }: { z: number; off?: number; children: ReactNode }) {
  const [pos, yaw] = useMemo(() => {
    const t = tAtZ(z), p = pointAt(t), tan = tangentAt(t), r = rightOf(tan)
    return [[p.x + r.x * off, 0, p.z + r.z * off] as [number, number, number], yawOf(tan)] as const
  }, [z, off])
  return <group position={pos} rotation={[0, yaw, 0]}>{children}</group>
}

/** Landmark GLB slot: renders the GLB when configured (falls back to the procedural placeholder on null / load error). */
function LmGlb({ path, scale = 1, onReady }: { path: string; scale?: number; onReady: () => void }) {
  const { scene } = useGLTF(import.meta.env.BASE_URL + path)
  const obj = useMemo(() => {
    const c = cloneSkinned(scene)
    const palette = new Map<THREE.Material, THREE.Material>()
    c.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return
      o.castShadow = true
      o.receiveShadow = true
      const mat = o.material
      if (!(mat instanceof THREE.MeshStandardMaterial) || !mat.name.startsWith('Tower_')) return
      if (!palette.has(mat)) {
        const local = mat.clone()
        // Cool stone keeps the tower readable against the warm, backlit haze.
        if (mat.name === 'Tower_Concrete') local.color.set('#a3abb0')
        if (mat.name === 'Tower_Red') local.color.set('#af3120')
        if (mat.name === 'Tower_Glass') local.color.set('#172b3c')
        palette.set(mat, local)
      }
      o.material = palette.get(mat)!
    })
    return c
  }, [scene])
  // stays hidden (placeholder stays) until the warm-up has compiled + uploaded it: no stall on its first visible frame (PM-WARM-R)
  const [ready, setReady] = useState(false)
  useEffect(() => { let alive = true; warmup.request(obj).then(() => { if (alive) { setReady(true); onReady() } }); return () => { alive = false } }, [obj, onReady])
  return <primitive object={obj} scale={scale} visible={ready} />
}
for (const c of Object.values(LANDMARKS)) if (c) useGLTF.preload(import.meta.env.BASE_URL + c.path) // start fetching all landmark GLBs at load
function Slot({ k, children }: { k: keyof typeof LANDMARKS; children: ReactNode }) {
  const cfg = LANDMARKS[k]
  // the placeholder keeps its place in the tree until the GLB is warm: no remount (= fresh, cold geometry) on arrival
  const [ready, setReady] = useState(false)
  const onReady = useCallback(() => setReady(true), [])
  if (!cfg) return <>{children}</>
  return <>{!ready && children}<Safe fallback={null}><Suspense fallback={null}><LmGlb path={cfg.path} scale={cfg.scale} onReady={onReady} /></Suspense></Safe></>
}

/**
 * Fixed WORLD z authored before the bridge → Gwanghwamun stretch was halved (path.ts zMap: legacy -502..-1190 → -428..-509).
 * In pre-halving world metres that stretch was -428..-590 (162 m), now -428..-509 (81 m): linear, factor 0.5.
 * Use for absolute world-z props (not for legacy z fed through zMap / tAtZ, which are already remapped).
 */
export const squeezeZ = (z: number) => (z < -428 ? -428 + Math.max(z + 428, -162) * 0.5 + Math.min(0, z + 590) : z)

// local axes: +x = right of travel, -z = forward
export const NAMSAN ={ dist: 307, bearing: 8, entryZ: -760, hillY: 87, /* owner 12/18: two thirds of the old 130 */ placeholderTowerScale: 2.4 }
const NamsanTower = () => (
  <>
    <Mountain peak={NAMSAN.hillY} />
    <group position={[0, NAMSAN.hillY, 0]}>
      <Slot k="namsan_tower">
        <group scale={NAMSAN.placeholderTowerScale}>
          <mesh position={[0, 14, 0]} material={mat('#e6e2d8')} castShadow><cylinderGeometry args={[0.9, 1.6, 28, 10]} /></mesh>
          <mesh position={[0, 24, 0]} material={mat('#f1efe8')} castShadow><cylinderGeometry args={[4.2, 3, 2.4, 14]} /></mesh>
          <mesh position={[0, 26.4, 0]} material={mat('#9fb4c4')} castShadow><cylinderGeometry args={[3, 3, 1.4, 14]} /></mesh>
          <mesh position={[0, 35, 0]} material={mat('#e6e2d8')} castShadow><cylinderGeometry args={[0.15, 0.7, 15, 6]} /></mesh>
        </group>
      </Slot>
    </group>
  </>
)
const Sails = () => (
  <>
    {[[0, 0, 11, 14, 7, -0.25], [11, 4, 9, 11, 6, -0.2], [-10, 6, 8, 9, 5, -0.15], [4, -7, 6, 7, 4, -0.2]].map(([x, z, sx, sy, sz, rot], i) => (
      <mesh key={i} position={[x, 0, z]} rotation={[0, 0.4, rot]} scale={[sx, sy, sz]} material={mat('#f6f3ec')} castShadow>
        <sphereGeometry args={[1, 14, 10, 0, Math.PI, 0, Math.PI / 2]} />
      </mesh>
    ))}
    <Box p={[2, 1.5, 0]} s={[34, 3, 18]} c="#d8d4c8" />
  </>
)
const Plaza = () => (
  <>
    <Box p={[0, 0.15, 0]} s={[22, 0.3, 22]} c="#e8e2d4" />
    <Box p={[0, 2.5, 0]} s={[1.2, 5, 1.2]} c="#f4f4f0" />
  </>
)

export default function Landmarks() {
  const seoul = useRef<THREE.Group>(null!)
  const sydney = useRef<THREE.Group>(null!)
  // Swap distant skylines beneath the existing transition veil in both directions.
  useFrame(() => {
    const across = sydP(journey.current) >= .5
    // Namsan is a view from the Han bridge only: it drifts off to the right over the second half of the deck and is gone at the north end
    const k = THREE.MathUtils.smoothstep(journey.current, T_NAM0, T_NAM1)
    seoul.current.position.x = 420 * k
    seoul.current.visible = !across && k < 1
    sydney.current.visible = across
  })
  return (
    <>
      {/* 01 Roots — apartments + school */}
      <At z={-45} off={24}><Bundang /></At>
      <At z={-105} off={-22}><Bundang school /></At>
      <group ref={seoul}><group position={[160, 0, -560]} scale={[-0.72, 0.72, 0.72]}><NamsanTower /></group></group>{/* right of the road past the Han bridge (mirrored: long shoulder away from the road): ahead from the south bank, sliding off to the right after the bridge; hidden inside the gate */}
      <At z={-1190}><Gwanghwamun /></At>
      {/* 06 Beyond Borders — Sydney */}
      <group ref={sydney} visible={false}>
      <At z={-1385}>
        <Harbour />
        <group position={[46,.43,0]}><Slot k="opera_house"><Sails /></Slot></group>
      </At>
      </group>
      {/* 07 My Work */}
      <At z={-1570} off={16}><Plaza /></At>
    </>
  )
}
