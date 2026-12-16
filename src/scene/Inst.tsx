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

/**
 * Instanced list as one InstancedMesh per spatial cell (`chunk` m, xz): each cell gets real bounds and is frustum-culled
 * in both the camera and the shadow pass. A single InstancedMesh spanning the whole route can't be culled, so every
 * tree / building / dash was drawn every frame (and again into the shadow map). Small or compact lists stay one mesh.
 */
const CHUNK = 240
export function cells(list: InstItem[], size: number) {
  const map = new Map<string, InstItem[]>()
  for (const it of list) {
    const e = it.m.elements, k = `${Math.floor(e[12] / size)},${Math.floor(e[14] / size)}`
    let c = map.get(k); if (!c) map.set(k, (c = [])); c.push(it)
  }
  return [...map.values()]
}

function InstChunk({ list, geometry, material, cast, receive }: { list: InstItem[]; geometry: THREE.BufferGeometry; material: THREE.Material; cast: boolean; receive: boolean }) {
  const ref = useRef<THREE.InstancedMesh>(null!)
  useLayoutEffect(() => {
    const im = ref.current
    list.forEach((it, i) => { im.setMatrixAt(i, it.m); im.setColorAt(i, it.c) })
    im.instanceMatrix.needsUpdate = true
    if (im.instanceColor) im.instanceColor.needsUpdate = true
    im.computeBoundingSphere(); im.computeBoundingBox()
  }, [list])
  return <instancedMesh ref={ref} args={[geometry, material, list.length]} castShadow={cast} receiveShadow={receive} />
}

export default function Inst({ list, geometry, material, cast = true, receive = true, chunk = CHUNK }: { list: InstItem[]; geometry: THREE.BufferGeometry; material: THREE.Material; cast?: boolean; receive?: boolean; chunk?: number }) {
  const parts = useMemo(() => (list.length ? cells(list, chunk) : []), [list, chunk])
  return <>{parts.map((p, i) => <InstChunk key={i} list={p} geometry={geometry} material={material} cast={cast} receive={receive} />)}</>
}
