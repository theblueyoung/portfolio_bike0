import { Suspense, useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import * as THREE from 'three'
import { pointAt, tangentAt, rightOf, yawOf, tAtZ } from './path'
import { useGLTF } from '@react-three/drei'
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js'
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

/** road half-width + sidewalk (matches World.tsx): nothing of ours may sit inside this corridor */
const EDGE = 6.4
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
  const obj = useMemo(() => { const c = cloneSkinned(scene); c.traverse((o) => { if ((o as THREE.Mesh).isMesh) { o.castShadow = true; o.receiveShadow = true } }); return c }, [scene])
  // a GLB can arrive after the loading screen (slow network), even while its chapter is on screen: it stays hidden (and
  // the placeholder stays) until the warm-up has compiled + uploaded it, so its first visible frame doesn't stall (PM-WARM-R)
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

// local axes: +x = right of travel, -z = forward
const Apartments = () => (
  <>
    {[0, -18].map((z, i) => (
      <group key={i} position={[0, 0, z]}>
        <Box p={[0, 15, 0]} s={[8, 30, 14]} c="#e9dfcc" />
        {[6, 12, 18, 24].map((y) => <Box key={y} p={[-4.05, y, 0]} s={[0.15, 0.5, 14.1]} c="#c9b896" />)}
        <Box p={[0, 30.6, 0]} s={[5, 1.2, 8]} c="#b9ad94" />
        <Box p={[-4.1, 15, 0]} s={[0.2, 30, 3]} c="#9fb7c9" />
      </group>
    ))}
  </>
)
const School = () => (
  <>
    <Box p={[0, 4.5, 0]} s={[10, 9, 28]} c="#e2bd82" />
    <Box p={[-5.1, 5, 0]} s={[0.2, 6.5, 24]} c="#8fb4c8" />
    <Box p={[0, 9.4, 0]} s={[11, 0.8, 29]} c="#b5683f" />
    <mesh position={[-14, 5, 12]} material={mat('#cfcfcf')} castShadow><cylinderGeometry args={[0.12, 0.12, 10, 6]} /></mesh>
  </>
)
const Tower = ({ h = 70, w = 12, c = '#7f9fc4' }: { h?: number; w?: number; c?: string }) => (
  <>
    <Box p={[0, h / 2, 0]} s={[w, h, w]} c={c} />
    <Box p={[0, h + 3, 0]} s={[w * 0.7, 6, w * 0.7]} c="#a9c2dc" />
    <Box p={[0, h + 8, 0]} s={[0.5, 10, 0.5]} c="#dfe6ee" />
    {[0.3, 0.55, 0.8].map((f) => <Box key={f} p={[0, h * f, 0]} s={[w + 0.3, 0.6, w + 0.3]} c="#5f7ea3" />)}
  </>
)
const Arch = ({ r = 7.5, tube = 0.35, c = '#e8eef2' }: { r?: number; tube?: number; c?: string }) => (
  <mesh material={mat(c)} castShadow><torusGeometry args={[r, tube, 6, 28, Math.PI]} /></mesh>
)
/** One shop unit. Units are placed individually along the path (see Landmarks) so the row follows the road's curve instead of cutting across it. */
const Shop = ({ i }: { i: number }) => {
  const colors = ['#e86f5a', '#f2b84b', '#5aa9a3', '#8e6fc0', '#f2e2c4']
  const bodies = ['#efe4d0', '#d9c3a5', '#e3c8b8', '#c9d3cb', '#e8d9a8']
  const c = colors[i % colors.length], body = bodies[(i * 2 + 1) % bodies.length]
  const h = 3.8 + (i % 3) * 1.6, d = 4.2 + (i % 2) * 1.4
  const awning = i % 3 !== 2 // not every shop has one: the row must not read as repeated tiles
  return (
    <>
      <Box p={[0, h / 2, 0]} s={[4 + (i % 2) * 0.8, h, d]} c={body} />
      <Box p={[0, h + 0.15, 0]} s={[4.4 + (i % 2) * 0.8, 0.3, d + 0.3]} c="#9d8f7c" />                       {/* roof cap */}
      <Box p={[-2.05 - (i % 2) * 0.4, 1.3, 0]} s={[0.1, 1.7, d - 1]} c="#26323b" />                           {/* shop window */}
      {h > 5 && [-1, 1].map((k) => <Box key={k} p={[-2.05 - (i % 2) * 0.4, h - 1.1, k * (d / 4)]} s={[0.1, 1.2, 1.2]} c="#33414c" />)} {/* upper windows */}
      {[-1, 1].map((k) => (                                                                                   // exposed side walls (seen when approaching on a bend): corner windows + sill band
        <group key={'sw' + k}>
          <Box p={[-1.0, 1.5, k * (d / 2 + 0.03)]} s={[1.5, 1.3, 0.08]} c="#26323b" />
          <Box p={[1.1, 1.5, k * (d / 2 + 0.03)]} s={[1.1, 1.3, 0.08]} c="#33414c" />
          {h > 5 && <Box p={[-0.6, h - 1.2, k * (d / 2 + 0.03)]} s={[1.4, 1.1, 0.08]} c="#33414c" />}
          <Box p={[0, 0.9, k * (d / 2 + 0.02)]} s={[4.2 + (i % 2) * 0.8, 0.14, 0.06]} c="#9d8f7c" />
        </group>
      ))}
      {awning && <Box p={[-2.6, 2.7, 0]} s={[1.6, 0.16, d - 0.4]} c={c} r={[0, 0, 0.3]} />}
      <Box p={[-2.05 - (i % 2) * 0.4, h - 0.5 - (i % 3) * 0.3, 0]} s={[0.1, 0.7, d * 0.6]} c={c} e={c} />   {/* sign band */}
    </>
  )
}
/** Namsan hill + N Seoul Tower. Hill is procedural (soft low-poly dome); the tower is the placeholder or the GLB (LANDMARKS.namsan_tower). */
export const NAMSAN = { dist: 540, bearing: 16, entryZ: -760, hillY: 34, placeholderTowerScale: 2.4 }
const NamsanTower = () => (
  <>
    <mesh position={[0, -8, 0]} scale={[120, 42, 120]} material={mat('#79a86f')} receiveShadow castShadow><sphereGeometry args={[1, 18, 10]} /></mesh>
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
/** World placement: a fixed bearing off the road heading at Perspective entry, so the hill sits on the horizon ahead-left (never hidden by roadside buildings). */
function NamsanAnchor() {
  const pos = useMemo(() => {
    const t = tAtZ(NAMSAN.entryZ), p = pointAt(t), tan = tangentAt(t)
    const a = (NAMSAN.bearing * Math.PI) / 180
    const dx = tan.x * Math.cos(a) + tan.z * Math.sin(a), dz = -tan.x * Math.sin(a) + tan.z * Math.cos(a)
    return [p.x + dx * NAMSAN.dist, 0, p.z + dz * NAMSAN.dist] as [number, number, number]
  }, [])
  return <group position={pos}><NamsanTower /></group>
}
/** Myeongdong Cathedral: seen from the Connection entry, 25 deg off the heading, 180 m ahead (PM directive). Faces the approaching rider (glTF front = +Z). */
export const CATHEDRAL = { fromZ: -950, dist: 180, bearing: -25 }
export const cathedralPose = (() => {
  const t = tAtZ(CATHEDRAL.fromZ), p = pointAt(t), tan = tangentAt(t), r = rightOf(tan), a = (CATHEDRAL.bearing * Math.PI) / 180
  const x = p.x + (tan.x * Math.cos(a) + r.x * Math.sin(a)) * CATHEDRAL.dist, z = p.z + (tan.z * Math.cos(a) + r.z * Math.sin(a)) * CATHEDRAL.dist
  return { x, z, yaw: Math.atan2(p.x - x, p.z - z), from: { x: p.x, z: p.z } }
})()
const NeonUnit = ({ i }: { i: number }) => {
  const colors = ['#ff4d6d', '#ffd23f', '#3ddc97', '#4cc9f0', '#b980f0']
  const c = colors[i % colors.length]
  return <Box p={[0, 4.5 + (i % 3) * 1.5, 0]} s={[0.25, 2.6 + (i % 3), 1]} c={c} e={c} />
}
/** Gwanghwamun-style gate spanning the road: stone piers, red pavilion, double tiled roof. Road passes under y = 5. */
const Gate = () => (
  <>
    {[-1, 1].map((s) => <Box key={s} p={[s * 9.3, 2.5, 0]} s={[9.4, 5, 9]} c="#bdb8aa" />)}
    {[-1, 1].map((s) => <Box key={s + 'w'} p={[s * 26, 1.6, 0]} s={[25, 3.2, 3]} c="#cfc9ba" />)}
    <Box p={[0, 7.25, 0]} s={[32, 4.5, 7]} c="#a4403a" />
    {[-14, -9, -4.5, 4.5, 9, 14].map((x) => <Box key={x} p={[x, 7.25, 3.6]} s={[0.7, 4.5, 0.7]} c="#7c2c28" />)}
    <Box p={[0, 10.2, 0]} s={[38, 1.1, 11]} c="#3f4a52" />
    <Box p={[0, 12.2, 0]} s={[26, 2.6, 6]} c="#a4403a" />
    <Box p={[0, 14.1, 0]} s={[31, 1.1, 9]} c="#3f4a52" />
    <Box p={[0, 15.0, 0]} s={[14, 0.9, 5]} c="#2f383e" />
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
  return (
    <>
      {/* 01 Roots — apartments + school */}
      <At z={-45} off={24}><Apartments /></At>
      <At z={-105} off={-22}><School /></At>
      {/* 02 Ambition — Gangnam towers */}
      <At z={-205} off={34}><Tower /></At>
      <At z={-250} off={-36}><Tower h={90} w={14} c="#6f86a3" /></At>
      <At z={-300} off={46}><Tower h={55} w={11} c="#9fb4cc" /></At>
      {/* 03 Change — hero section lives in HanRiver.tsx */}
      {/* 04 Diversity — Itaewon shop row */}
      {Array.from({ length: 9 }).map((_, i) => <At key={i} z={-610 - i * 5.2} off={EDGE + 2.8}><Shop i={i} /></At>)}
      {/* 05 Perspective — Namsan + tower (world coordinates: also the skyline anchor seen from the bridge) */}
      <NamsanAnchor />
      {/* 06 Connection — Myeongdong neon */}
      {Array.from({ length: 12 }).map((_, i) => <At key={'a' + i} z={-1000 - i * 4.5} off={EDGE + 2.4}><NeonUnit i={i} /></At>)}
      {Array.from({ length: 12 }).map((_, i) => <At key={'b' + i} z={-1045 - i * 4.5} off={-(EDGE + 2.4)}><NeonUnit i={i} /></At>)}
      {/* 07 Identity — Gwanghwamun gate */}
      <At z={-1190}><Slot k="geunjeongmun"><Gate /></Slot></At>
      {/* 08 Beyond Borders — Sydney */}
      <At z={-1385} off={46}><Slot k="opera_house"><Sails /></Slot></At>
      {LANDMARKS.itaewon_shop && <At z={-640} off={8.5}><Slot k="itaewon_shop"><group /></Slot></At>}
      {LANDMARKS.myeongdong_cathedral && <group position={[cathedralPose.x, 0, cathedralPose.z]} rotation={[0, cathedralPose.yaw, 0]}><Slot k="myeongdong_cathedral"><group /></Slot></group>}
      {[-1425, -1455].map((z, i) => <At key={z} z={z}><Arch r={i ? 15 : 17} tube={i ? 0.9 : 1.4} c="#c9d3da" /></At>)}
      {/* 09 My Work */}
      <At z={-1570} off={16}><Plaza /></At>
    </>
  )
}
