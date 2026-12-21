import { useLayoutEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'

export interface InstItem { m: THREE.Matrix4; c: THREE.Color }
const _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _p = new THREE.Vector3(), _e = new THREE.Euler()
const Y = new THREE.Vector3(0, 1, 0)

/** transform builder: position, scale, yaw (about Y) and optional full rotation */
export function xf(x: number, y: number, z: number, sx = 1, sy = 1, sz = 1, yaw = 0, rx = 0, rz = 0) {
  if (rx || rz) { _e.set(rx, yaw, rz); _q.setFromEuler(_e) } else _q.setFromAxisAngle(Y, yaw)
  return new THREE.Matrix4().compose(_p.set(x, y, z), _q, _s.set(sx, sy, sz))
}
/** cylinder/box segment from a to b (geometry must be unit-height along Y) */
export function seg(a: THREE.Vector3, b: THREE.Vector3, thick: number) {
  const d = new THREE.Vector3().subVectors(b, a), len = d.length()
  _q.setFromUnitVectors(Y, d.clone().normalize())
  return new THREE.Matrix4().compose(a.clone().addScaledVector(d, 0.5), _q.clone(), new THREE.Vector3(thick, len, thick))
}

const BUCKET_Z = 120 // m per z group (100~160 range)
const SPLIT_TRIS = 30000 // lists lighter than this stay one always-drawn mesh (no extra drawcalls)
const CULL_PAD = 4 // m, covers wind/sway vertex displacement beyond the static bounds

type Props = { list: InstItem[]; geometry: THREE.BufferGeometry; material: THREE.Material; cast?: boolean; receive?: boolean }

function Chunk({ list, geometry, material, cast, receive, cull }: Props & { cull: boolean }) {
  const ref = useRef<THREE.InstancedMesh>(null!)
  useLayoutEffect(() => {
    if (!ref.current) return // empty list renders nothing
    list.forEach((it, i) => { ref.current.setMatrixAt(i, it.m); ref.current.setColorAt(i, it.c) })
    ref.current.instanceMatrix.needsUpdate = true
    if (ref.current.instanceColor) ref.current.instanceColor.needsUpdate = true
    ref.current.computeBoundingSphere()
    if (ref.current.boundingSphere) ref.current.boundingSphere.radius += CULL_PAD
  }, [list])
  return <instancedMesh ref={ref} args={[geometry, material, list.length]} castShadow={cast} receiveShadow={receive} frustumCulled={cull} />
}

export default function Inst({ list, geometry, material, cast = true, receive = true }: Props) {
  const groups = useMemo(() => {
    const tris = (geometry.index ? geometry.index.count : geometry.attributes.position.count) / 3
    if (list.length < 2 || tris * list.length < SPLIT_TRIS) return null
    const by = new Map<number, InstItem[]>()
    for (const it of list) {
      const k = Math.floor(it.m.elements[14] / BUCKET_Z) // world z of the instance
      const g = by.get(k)
      if (g) g.push(it); else by.set(k, [it])
    }
    return by.size > 1 ? [...by.entries()].sort((a, b) => a[0] - b[0]) : null
  }, [list, geometry])
  if (!list.length) return null
  if (!groups) return <Chunk list={list} geometry={geometry} material={material} cast={cast} receive={receive} cull={false} />
  return <>{groups.map(([k, l]) => <Chunk key={k} list={l} geometry={geometry} material={material} cast={cast} receive={receive} cull />)}</>
}
