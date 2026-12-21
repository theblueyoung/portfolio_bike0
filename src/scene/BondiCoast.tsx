import { useLayoutEffect, useMemo, useRef, type ReactNode } from 'react'
import * as T from 'three'
import { useFrame } from '@react-three/fiber'

// Bondi coast detail: dune sand, eroded sandstone headlands, boulders, dune grass and wrack-line litter.
// Everything here stays low (< 0.7 m) in the middle |x| < 14 so the open sea is never blocked.

/** Crescent waterline, z relative to the rail (negative = out to sea). Keep in step with the GLSL copy in Bondi.tsx. */
export const waterline = (x: number) => -12 - 36 * (x / 70) ** 2
export const BEACH_X = 110
/** Dry sand always ends landward of the sea shader's waterline (wig >= 0), with cusps along the edge. */
const wig = (x: number) => .4 + .4 * Math.sin(x * .45) * Math.cos(x * .13)
const shoreZ = (x: number) => waterline(x) + wig(x)

const sm = (a: number, b: number, v: number) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t) }
const rng = (seed: number) => () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296 }

/** t: 0 at the rail, 1 at the shore. Dune mounds fade to ripples toward the middle of the bay. */
function sandH(x: number, t: number) {
  const m = sm(.04, .2, t) * (1 - sm(.45, .75, t))
  const A = .1 + .55 * sm(10, 40, Math.abs(x))
  const a = Math.sin(x * .11 + t * 3) * Math.sin(x * .047 + 1.7 + t * 2)
  const mound = a > 0 ? a * a : 0
  const ripple = .015 * Math.sin(x * 1.3 + t * 40) * sm(.1, .3, t)
  return .17 - .05 * sm(.7, 1, t) + A * m * mound + ripple
}

const NX = 160, NZ = 24
export function sandGeometry() {
  const pos: number[] = [], col: number[] = [], idx: number[] = []
  const dry = new T.Color('#edc678'), pale = new T.Color('#f4d794'), wet = new T.Color('#9c7a4c'), damp = new T.Color('#cfa96d'), c = new T.Color()
  for (let i = 0; i <= NX; i++) {
    const x = (i / NX - .5) * 2 * BEACH_X, e = shoreZ(x)
    for (let j = 0; j <= NZ + 1; j++) {
      if (j > NZ) { // submerged shelf: hides the seam under the sea plane
        pos.push(x, -.05, e - 1.5); c.copy(wet).multiplyScalar(.8)
      } else {
        const t = j / NZ, y = sandH(x, t)
        pos.push(x, y, e * t)
        c.copy(dry).lerp(pale, .5 + .5 * Math.sin(x * .9 + t * 12) * Math.sin(x * .31 + 1))
        c.multiplyScalar(.93 + (y - .17) * .35)
        c.lerp(damp, sm(.72, .86, t)).lerp(wet, sm(.9, 1, t))
      }
      col.push(c.r, c.g, c.b)
      if (i < NX && j <= NZ) { const a = i * (NZ + 2) + j, b = a + NZ + 2; idx.push(a, b, a + 1, a + 1, b, b + 1) }
    }
  }
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3))
  g.setAttribute('color', new T.Float32BufferAttribute(col, 3))
  g.setIndex(idx)
  g.computeVertexNormals()
  return g
}

const STRATA = ['#d9b27c', '#c58f5a', '#e4c696', '#b7794a'].map(h => new T.Color(h))

/** Unit headland: stepped sandstone beds, undercut ledges and vertical gullies. Scale by [r, h, r*.8]. */
function cliffGeometry(seed: number) {
  const RA = 44, HS = 24, pos: number[] = [], col: number[] = [], idx: number[] = [], c = new T.Color()
  for (let k = 0; k <= HS; k++) {
    const y = k / HS
    for (let a = 0; a < RA; a++) {
      const ang = a / RA * Math.PI * 2
      const lobe = (Math.sin(ang * 3 + seed) + .6 * Math.sin(ang * 7 + seed * 2.1 + y * 2)) / 1.6
      const gully = Math.sin(ang * 9 + seed * 1.7) * (.04 + .06 * y)
      const bed = y * 11 + .5 * Math.sin(ang * 2 + seed), saw = bed - Math.floor(bed)
      const r = (1 - .3 * y ** 3.5) * (1 + .1 * lobe + gully + .06 * (saw - .5))
      pos.push(Math.cos(ang) * r, y, Math.sin(ang) * r)
      c.copy(STRATA[(Math.floor(bed) % 4 + 4) % 4]).multiplyScalar((gully < 0 ? .88 : 1) * (y < .08 ? .8 : 1) * (.94 + .1 * saw))
      col.push(c.r, c.g, c.b)
    }
  }
  const top = pos.length / 3
  pos.push(0, 1, 0); col.push(.85, .7, .5)
  for (let k = 0; k < HS; k++) for (let a = 0; a < RA; a++) {
    const A = k * RA + a, B = k * RA + (a + 1) % RA, C = A + RA, D = B + RA
    idx.push(A, C, B, B, C, D)
  }
  for (let a = 0; a < RA; a++) idx.push(top, HS * RA + (a + 1) % RA, HS * RA + a)
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3))
  g.setAttribute('color', new T.Float32BufferAttribute(col, 3))
  g.setIndex(idx)
  g.computeVertexNormals()
  return g
}

/** Boulder: noisy icosphere with a flat base; displacement is a function of position so no cracks open. */
function rockGeometry() {
  const g = new T.IcosahedronGeometry(1, 2), p = g.attributes.position, col: number[] = [], c = new T.Color()
  const lo = new T.Color('#8a6a4a'), mid = new T.Color('#b98c5c'), hi = new T.Color('#d7b283')
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i)
    const d = 1 + .18 * Math.sin(x * 4.1 + z * 2.3) + .12 * Math.sin(y * 5.3 + x * 3.7) + .08 * Math.sin(z * 7.1)
    const ny = Math.max(y * d, -.3)
    p.setXYZ(i, x * d, ny, z * d)
    c.copy(lo).lerp(mid, sm(-.3, .3, ny)).lerp(hi, sm(.3, 1, ny)).multiplyScalar(.92 + .1 * Math.sin(ny * 14))
    col.push(c.r, c.g, c.b)
  }
  g.setAttribute('color', new T.Float32BufferAttribute(col, 3))
  g.computeVertexNormals()
  return g
}

/** Seven blades bending outward, dark at the root and pale at the tip. */
function tuftGeometry() {
  const pos: number[] = [], col: number[] = [], root = new T.Color('#5d7a38'), tip = new T.Color('#c3bd72')
  for (let b = 0; b < 7; b++) {
    const a = b * 2.4, h = .28 + (b % 3) * .09, lean = .1 + (b % 2) * .12, w = .035
    const cx = Math.cos(a), cz = Math.sin(a), sx = -cz * w, sz = cx * w
    pos.push(cx * .04 - sx, 0, cz * .04 - sz, cx * .04 + sx, 0, cz * .04 + sz, cx * (.04 + lean), h, cz * (.04 + lean))
    col.push(root.r, root.g, root.b, root.r, root.g, root.b, tip.r, tip.g, tip.b)
  }
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3))
  g.setAttribute('color', new T.Float32BufferAttribute(col, 3))
  g.computeVertexNormals()
  return g
}

type Item = { p: [number, number, number]; s: [number, number, number]; r: number; c?: T.Color }
const _m = new T.Matrix4(), _q = new T.Quaternion(), _e = new T.Euler(), _v = new T.Vector3(), _s = new T.Vector3(), _w = new T.Vector3()

/** One instanced batch that hides itself when the camera is farther than `far` from its centre. */
function Batch({ geometry, items, far, z, children }: { geometry: T.BufferGeometry; items: Item[]; far: number; z: number; children: ReactNode }) {
  const ref = useRef<T.InstancedMesh>(null)
  const centre = useMemo(() => {
    const o = new T.Vector3()
    for (const it of items) o.x += it.p[0] / items.length, o.z += it.p[2] / items.length
    return o
  }, [items])
  useLayoutEffect(() => {
    const m = ref.current!
    items.forEach((it, i) => {
      _q.setFromEuler(_e.set(0, it.r, 0))
      m.setMatrixAt(i, _m.compose(_v.set(...it.p), _q, _s.set(...it.s)))
      if (it.c) m.setColorAt(i, it.c)
    })
    m.instanceMatrix.needsUpdate = true
    if (m.instanceColor) m.instanceColor.needsUpdate = true
  }, [items])
  useFrame(({ camera }) => { if (ref.current) ref.current.visible = camera.position.distanceTo(_w.set(centre.x, 0, z + centre.z)) < far })
  // instance bounds are not computed from the matrices, so culling is handled by the distance test above
  return <instancedMesh ref={ref} args={[geometry, undefined, items.length]} frustumCulled={false}>{children}</instancedMesh>
}

/** Split items into x-bands so far bands drop out independently. */
function Bands({ items, far, z, geometry, children }: { items: Item[]; far: number; z: number; geometry: T.BufferGeometry; children: ReactNode }) {
  const bands = useMemo(() => {
    const m = new Map<number, Item[]>()
    for (const it of items) { const k = Math.floor((it.p[0] + 150) / 60); (m.get(k) ?? m.set(k, []).get(k)!).push(it) }
    return [...m.values()]
  }, [items])
  return <>{bands.map((b, i) => <Batch key={i} geometry={geometry} items={b} far={far} z={z}>{children}</Batch>)}</>
}

// x, z, radius, height, matching the headlands the story camera sees at the bay ends
const capes: [number, number, number, number][] = [[-112, -102, 34, 15], [-96, -138, 24, 9], [-130, -70, 36, 19], [112, -108, 32, 12], [101, -142, 20, 7], [134, -76, 38, 17]]

export default function BondiCoast({ z }: { z: number }) {
  const cliffs = useMemo(() => capes.map((_, i) => cliffGeometry(i * 1.7 + 1)), [])
  const rock = useMemo(rockGeometry, [])
  const tuft = useMemo(tuftGeometry, [])
  const pebble = useMemo(() => new T.IcosahedronGeometry(1, 0), [])
  const log = useMemo(() => new T.CylinderGeometry(.5, .42, 1, 6).rotateZ(Math.PI / 2), [])
  const data = useMemo(() => {
    const r = rng(7), tint = (lo: number) => new T.Color().setScalar(lo + r() * (1 - lo))
    // boulder fields at the foot of each headland, plus a few in the surf at the bay ends
    const rocks: Item[] = []
    for (const [cx, cz, cr] of capes) for (let k = 0; k < 9; k++) {
      const a = r() * Math.PI * 2, d = cr * (.9 + r() * .35), s = 1.2 + r() * 3.2
      rocks.push({ p: [cx + Math.cos(a) * d, .2, cz + Math.sin(a) * d * .8], s: [s * 1.2, s * .8, s], r: r() * 6.3, c: tint(.75) })
    }
    for (let k = 0; k < 26; k++) {
      const x = (r() < .5 ? -1 : 1) * (50 + r() * 54), s = .5 + r() * 1.1, tt = .95 + r() * .1
      rocks.push({ p: [x, sandH(x, 1) - .1, shoreZ(x) * tt], s: [s * 1.2, s * .7, s], r: r() * 6.3, c: tint(.75) })
    }
    // dune grass: clumps, thicker on mound crests, none across the middle of the bay
    const grass: Item[] = []
    for (let n = 0; grass.length < 520 && n < 6000; n++) {
      const x = (r() * 2 - 1) * 104, t = .08 + r() * .38
      if (Math.abs(x) < 14 || r() > (sandH(x, t) - .17) * 3 + .12) continue
      for (let k = 0; k < 4; k++) {
        const gx = x + (r() - .5) * 1.6, gt = t + (r() - .5) * .03, s = .7 + r() * .9
        grass.push({ p: [gx, sandH(gx, gt) - .02, shoreZ(gx) * gt], s: [s, s * (.8 + r() * .7), s], r: r() * 6.3, c: tint(.7) })
      }
    }
    // wrack line: pebbles, shell and weed flecks where the damp band ends
    const bits: Item[] = []
    const cols = ['#4a3f33', '#6b5a45', '#f1e8d6', '#d9c7a8', '#3f5a3a', '#8a7358']
    for (let k = 0; k < 190; k++) {
      const x = (r() * 2 - 1) * 102, t = .82 + r() * .13, s = .05 + r() * .13
      bits.push({ p: [x, sandH(x, t) + s * .1, shoreZ(x) * t], s: [s * 1.5, s * .6, s], r: r() * 6.3, c: new T.Color(cols[Math.floor(r() * cols.length)]) })
    }
    const logs: Item[] = []
    for (let k = 0; k < 6; k++) {
      const x = (r() < .5 ? -1 : 1) * (22 + r() * 70), t = .74 + r() * .06
      logs.push({ p: [x, sandH(x, t) + .1, shoreZ(x) * t], s: [1.6 + r() * 2.4, .32, .32], r: r() * 3.1, c: new T.Color('#9a8a74') })
    }
    return { rocks, grass, bits, logs }
  }, [])

  // `z` is only the parent group's world offset, used by the distance test; the parent already positions this group
  return <group>
    {capes.map(([x, cz, r, h], i) => <group key={x} position={[x, 0, cz]} rotation={[0, x, 0]}>
      <mesh geometry={cliffs[i]} scale={[r, h, r * .8]} receiveShadow><meshStandardMaterial vertexColors flatShading roughness={1} /></mesh>
      {/* scrub-covered plateau */}
      <mesh position={[0, h * .98, 0]} scale={[r * .8, h * .12, r * .64]}><icosahedronGeometry args={[1, 1]} /><meshStandardMaterial color="#66935a" flatShading roughness={1} /></mesh>
    </group>)}
    <Bands items={data.rocks} far={320} z={z} geometry={rock}><meshStandardMaterial vertexColors flatShading roughness={1} /></Bands>
    <Bands items={data.grass} far={110} z={z} geometry={tuft}><meshStandardMaterial vertexColors side={T.DoubleSide} roughness={1} /></Bands>
    <Bands items={data.bits} far={70} z={z} geometry={pebble}><meshStandardMaterial flatShading roughness={.9} /></Bands>
    <Bands items={data.logs} far={140} z={z} geometry={log}><meshStandardMaterial flatShading roughness={1} /></Bands>
  </group>
}
