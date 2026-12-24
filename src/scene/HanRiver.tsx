import { crownGeometry, foliage } from './Foliage'
import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { journey } from '../store/journey'
import * as THREE from 'three'
import Water from './Water'
import Inst, { xf, seg, type InstItem } from './Inst'
import { concreteMaterial, facadeMaterial, groundMaterial, lawnMaterial, mat } from './materials'
import { RIVER, LENGTH, pointAt, sydP, tAtWorldZ, GATE_Z } from './path'
const T_GATE_IN = tAtWorldZ(GATE_Z + 4) // owner 12/18: inside Gwanghwamun only sky and cloud, no skyline

/**
 * HERO SECTION — Han River bridge & Seoul skyline (chapter 03 "Change").
 * Layout (world z): south bank → arch bridge over the water → north bank. Everything is axis-aligned around x = RIVER.x.
 * One facade shader for all buildings, layered skyline rows for atmospheric depth, analytic water, tied-arch bridge with hangers.
 */
const BX = RIVER.x, ZS = RIVER.zSouth, ZN = RIVER.zNorth
const WATER_Y = -9
const ZC = (ZS + ZN) / 2
function rng(seed: number) { return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 } }
const col = (h: string) => new THREE.Color(h)

// ---------- geometry helpers
function slope(z0: number, z1: number, y0: number, y1: number, width = 5000, cx = 0) {
  const g = new THREE.BufferGeometry()
  const hw = width / 2, xa = cx - hw, xb = cx + hw
  g.setAttribute('position', new THREE.Float32BufferAttribute([xa, y0, z0, xb, y0, z0, xa, y1, z1, xb, y1, z1], 3))
  g.setIndex(z1 < z0 ? [0, 1, 2, 1, 3, 2] : [0, 2, 1, 1, 2, 3]); g.computeVertexNormals(); return g
}

/** Riverbank as a rounded grassy shoulder (owner 12/18: the straight ramp read as a folded triangle): level at the top, rolling over
 *  into the slope and easing out flat again at the waterline. */
function bank(z0: number, z1: number, width = 5000) {
  const N = 20, pos: number[] = [], idx: number[] = []
  for (let i = 0; i <= N; i++) { const u = i / N, s = u * u * u * (u * (u * 6 - 15) + 10); for (const x of [-width / 2, width / 2]) pos.push(x, -0.02 + (WATER_Y + 0.02) * s, z0 + (z1 - z0) * u) }
  for (let i = 0; i < N; i++) { const a = i * 2; idx.push(...(z1 < z0 ? [a, a + 1, a + 2, a + 1, a + 3, a + 2] : [a, a + 2, a + 1, a + 1, a + 2, a + 3])) }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals(); return g
}


/** NATURAL-SHORE (owner 12/18): the lawn used to meet the water in one ruler-straight line. Like a real river bank the grass now
 *  gives way to dry reeds and then wet mud towards the water (wavering height thresholds), and a translucent band of muddy shallows
 *  with a noisy edge lies over the first metres of water, so the visible shoreline wanders instead of being the mesh edge. */
function shoreLawn(near = false) {
  const m = lawnMaterial(near ? '#7c9a62' : '#7f9669'); if (!near) { m.emissive.set('#5f7350'); m.emissiveIntensity = .55 } // near bank: same lawn as the park above it, so no lighter rectangle shows where they meet
  const prev = m.onBeforeCompile
  m.customProgramCacheKey = () => 'lawn-shore3'
  m.onBeforeCompile = (sh, r) => {
    prev.call(m, sh, r)
    sh.vertexShader = 'varying float shY;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nshY = (modelMatrix * vec4(position,1.)).y;')
    sh.fragmentShader = 'varying float shY;\n' + sh.fragmentShader.replace('diffuseColor.rgb = lawn;', `diffuseColor.rgb = lawn;
      { float n = vnoise21(site * .035) * 2.6 + vnoise21(site * .16) * .9 + vnoise21(site * .7) * .25, h = shY - (${WATER_Y.toFixed(1)});
        vec3 reed = vec3(.52, .50, .30) * (.8 + .4 * vnoise21(site * 2.5)), mud = vec3(.27, .25, .19) * (.85 + .3 * vnoise21(site * 1.3));
        diffuseColor.rgb = mix(diffuseColor.rgb, reed, (1. - smoothstep(.6 + n * .4, 1.8 + n * .8, h)) * .7); // low on the slope only: the top stays lawn green and joins the park lawns
        diffuseColor.rgb = mix(diffuseColor.rgb, mud, 1. - smoothstep(.05 + n * .4, .5 + n * .8, h)); }`)
  }
  return m
}
function shallows(zShore: number, dir: number) {
  const g = new THREE.PlaneGeometry(5000, 36, 1, 1); g.rotateX(-Math.PI / 2)
  const m = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: { z0: { value: zShore }, dir: { value: dir } },
    vertexShader: 'varying vec3 w; void main(){ w = (modelMatrix * vec4(position,1.)).xyz; gl_Position = projectionMatrix * viewMatrix * vec4(w,1.); }',
    fragmentShader: `varying vec3 w; uniform float z0, dir;
      float h(vec2 p){ p = fract(p*vec2(123.34, 456.21)); p += dot(p, p+45.32); return fract(p.x*p.y); }
      float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+1.),f.x),f.y); }
      void main(){ float d = (w.z - z0) * dir;                                  // metres out from the bank's foot (negative = up the bank)
        float reach = 2. + 17. * n(vec2(w.x * .021, 3.)) + 5. * n(vec2(w.x * .11, 9.)) + 1.2 * n(w.xz * .9);
        float a = (1. - smoothstep(reach * .45, reach, d)) * smoothstep(-1.5, 1.5 + 5. * n(vec2(w.x * .07, 21.)), d); // fades in over a wavering width: no straight inner edge
        vec3 c = mix(vec3(.36, .33, .23), vec3(.30, .47, .43), smoothstep(0., reach, d));
        gl_FragColor = vec4(c, a * .8); }`,
  })
  const mesh = new THREE.Mesh(g, m); mesh.position.set(0, WATER_Y + 0.06, zShore + dir * 14); mesh.renderOrder = 2
  return mesh
}

// ---------- skyline
/** keep the skyline off the actual road: the path wanders (e.g. x≈+40 near z=-830), so a fixed x-window is not enough */
const ROAD_PTS: [number, number][] = (() => { const o: [number, number][] = [], v = new THREE.Vector3(); for (let d = 0; d < LENGTH; d += 4) { pointAt(d / LENGTH, v); o.push([v.x, v.z]) } return o })()
const onRoad = (x: number, z: number, r = 12) => { const lim = 9 + r; for (const [px, pz] of ROAD_PTS) { const dx = px - x, dz = pz - z; if (dx * dx + dz * dz < lim * lim) return true } return false }
/** Low-frequency "district" field: 0 = low-rise / park gap, 1 = dense tower cluster. Keeps the skyline from reading as a uniform wall. */
const district = (x: number, seed: number) => {
  const v = 0.5 + 0.5 * Math.sin(x * 0.0105 + seed) * Math.sin(x * 0.0041 + seed * 2.1) + 0.22 * Math.sin(x * 0.027 + seed * 3.7)
  return Math.min(1, Math.max(0, v))
}
function skyline() {
  const r = rng(11)
  const palette = ['#a8b3c1', '#c6c1b6', '#8c9ab0', '#d6d0c2', '#7d8ba0', '#b6bdc8', '#cdbfae', '#5f7389', '#b79f8c', '#e2dccf'].map(col)
  const items: InstItem[] = []
  const add = (x: number, z: number, w: number, h: number, d: number, c: THREE.Color) => items.push({ m: xf(x, h / 2, z, w, h, d), c })
  const row = (zBase: number, dirZ: number, rows: number, hMin: number, hSpan: number, towerP: number, towerH: [number, number], clear: (x: number, z: number) => boolean, seed: number) => {
    for (let rr = 0; rr < rows; rr++) {
      const z0 = zBase + dirZ * (rr * 46 + r() * 8)
      for (let x = -1150; x < 1150; ) {
        const f = district(x, seed + rr * 0.7)
        const w = 9 + r() * 15 + f * 6, d = 12 + r() * 18
        const z = z0 + dirZ * r() * 16
        const gap = f < 0.16 && r() < 0.7                                                 // plazas / parks between districts
        const tower = r() < towerP * (0.25 + f * 1.9) * (rr < 2 ? 0.4 : 1.2)
        const base = (hMin + r() * hSpan * (0.35 + f)) * (1 + rr * 0.14)
        if (!gap && !clear(x, z)) {
          const c = palette[Math.floor(r() * palette.length)]
          if (tower) {
            const H = towerH[0] + r() * (towerH[1] - towerH[0]) * (0.5 + f)
            const kind = r()
            if (kind < 0.55) { add(x + w / 2, z, w * 0.9, H, d * 0.9, c) }
            else {                                                                         // setback tower: podium + shaft + crown
              add(x + w / 2, z, w * 1.25, H * 0.28, d * 1.2, c)
              add(x + w / 2, z, w * 0.85, H * 0.78, d * 0.8, c)
              items.push({ m: xf(x + w / 2, H * 0.78 + (H * 0.22) / 2, z, w * 0.5, H * 0.22, d * 0.5), c })
            }
          } else add(x + w / 2, z, w, base, d, c)
        }
        x += w + (gap ? 10 + r() * 18 : 1.5 + r() * 5)
      }
    }
  }
  // north bank (ahead): mid-rise Seoul with clustered towers
  row(ZN - 44, -1, 8, 10, 26, 0.07, [55, 125], (x, z) => Math.abs(x - BX) < 420 /* owner 12/18: no buildings beside the road past the bridge */ || x > BX || Math.abs(x - BX) < 34 || onRoad(x, z) || (z < ZN - 56 && (onRoad(x, z, 78) || (x < 0 && x > -195))), 0.6) // beyond the first rows keep a wide view corridor around the (tightened) road so Namsan stays visible
  // south bank (behind): Gangnam — denser, taller, different district phase
  row(ZS + 44, +1, 8, 16, 34, 0.11, [75, 175], (x, z) => (Math.abs(x - BX) < 64 && z > ZS - 8) || onRoad(x, z, 38), 2.4)
  // Lotte-World-Tower-like tapered landmark
  const lotte: InstItem[] = []
  const lc = col('#cfd6df')
  for (let i = 0; i < 9; i++) { const w = 24 - i * 2.4, h = 20; lotte.push({ m: xf(190, 20 * i + h / 2, ZS + 150, w, h, w, 0.2), c: lc }) }
  lotte.push({ m: xf(190, 192, ZS + 150, 2.2, 36, 2.2, 0.2), c: col('#e6e9ee') })
  return { items, lotte }
}

// ---------- bridge
const ARCH_Z0 = ZS + 12, ARCH_Z1 = ZN - 12, ARCH_H = 17, ARCH_X = 7.5, ARCH_LEAN = 3.4
const archC = (ARCH_Z0 + ARCH_Z1) / 2, archHalf = (ARCH_Z0 - ARCH_Z1) / 2
const archY = (z: number) => ARCH_H * (1 - Math.pow((z - archC) / archHalf, 2))
const archX = (y: number) => ARCH_X - ARCH_LEAN * (y / ARCH_H)

function Bridge() {
  const steel = '#f1ede4'
  const ribs = useMemo(() => [-1, 1].map((s) => {
    const pts: THREE.Vector3[] = []
    for (let k = 0; k <= 26; k++) { const z = ARCH_Z0 - (k / 26) * (ARCH_Z0 - ARCH_Z1), y = archY(z); pts.push(new THREE.Vector3(BX + s * archX(y), y, z)) }
    return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 52, 0.5, 6, false)
  }), [])
  const hangers = useMemo(() => {
    const l: InstItem[] = [], c = col('#ece6d6')
    for (let k = 1; k < 26; k++) {                                   // 25 hangers at an even 5.0 spacing
      const z = ARCH_Z0 - k * 5, y = archY(z); if (y < 1.5) continue
      for (const s of [-1, 1]) l.push({ m: seg(new THREE.Vector3(BX + s * 6.6, 0.8, z), new THREE.Vector3(BX + s * archX(y), y, z), 0.09), c })
    }
    return l
  }, [])
  const braces = useMemo(() => {
    const l: InstItem[] = [], c = col(steel)
    for (const z of [40, 20, 0, -20, -40].map(d => ZC + d)) { const y = archY(z), x = archX(y); l.push({ m: xf(BX, y - 0.2, z, x * 2, 0.34, 0.34), c }) }
    return l
  }, [])
  const deck = useMemo(() => {
    const l: InstItem[] = []
    l.push({ m: xf(BX, -0.75, ZC, 15.4, 1.3, 146), c: col('#e2ddd3') })     // deck slab
    l.push({ m: xf(BX, -1.95, ZC, 12.6, 1.1, 146), c: col('#7d776d') })     // under-girder (darker: reads as a shadowed underside)
    for (const s of [-1, 1]) {
      l.push({ m: xf(BX + s * 7.55, 0.45, ZC, 0.35, 1.2, 146), c: col('#f3efe7') })      // parapet / fascia
      l.push({ m: xf(BX + s * 6.5, 1.05, ZC, 0.14, 0.12, 146), c: col('#8e8a82') })      // hand rail (darker for contrast)
    }
    for (const z of [ZC + 30, ZC, ZC - 30]) for (const s of [-1, 1]) l.push({ m: xf(BX + s * 4.4, (WATER_Y - 0.6 - 2.5) / 2, z, 2.1, 6.2 + Math.abs(WATER_Y) - 8.6, 7.5), c: col('#d3cdc2') })
    for (const z of [ZC + 30, ZC, ZC - 30]) l.push({ m: xf(BX, -2.9, z, 12.4, 0.9, 5.2), c: col('#c6c0b4') })   // pier caps
    return l
  }, [])
  const box = useMemo(() => new THREE.BoxGeometry(1, 1, 1), [])
  const cyl = useMemo(() => new THREE.CylinderGeometry(1, 1, 1, 6), [])
  const m = useMemo(() => new THREE.MeshStandardMaterial({ color: steel, roughness: 0.38, metalness: 0.35, envMapIntensity: 1.2 }), [steel]) // painted steel: smooth, catches the sky
  const deckConcrete = useMemo(() => concreteMaterial(0.9), [])
  const warm = mat('#e9e2d0', { emissive: '#d9c79c', ei: 0.18, rough: 0.7 })
  return (
    <>
      {ribs.map((g, i) => <mesh key={i} geometry={g} material={m} castShadow />)}
      <Inst list={deck} geometry={box} material={deckConcrete} />
      <Inst list={braces} geometry={box} material={m} />
      <Inst list={hangers} geometry={cyl} material={warm} cast={false} />
    </>
  )
}

const LAWN_X: [number, number][] = [[-2500, -22], [2, 2500]]
// ---------- banks, embankments, promenade
function Banks() {
  const geos = useMemo(() => ({
    south: bank(ZS, ZS - 24),
    north: bank(ZN, ZN + 24),
    // lawns leave a corridor around the road (x in [-22, 2]): they used to sit above the road surface and cover it on the bridge approaches
    parkS: LAWN_X.map(([a, b]) => slope(ZS + 4, ZS + 40, 0.03, 0.03, b - a, (a + b) / 2)),
    parkN: LAWN_X.map(([a, b]) => slope(ZN - 4, ZN - 40, 0.03, 0.03, b - a, (a + b) / 2)),
  }), [])
  const stuff = useMemo(() => {
    const r = rng(5), g = rng(77), trees: InstItem[] = [], trunks: InstItem[] = [], walk: InstItem[] = [], poles: InstItem[] = []
    const greens = ['#6f9a63', '#7fae6f', '#5d8a58', '#86b074'].map(col)
    for (const [z, side] of [[ZS + 10, 1], [ZN - 10, -1]] as const) {
      for (const [xa, xb] of LAWN_X) walk.push({ m: xf((xa + xb) / 2, 0.02, z - side * -2.5, xb - xa, 0.04, 5), c: col('#d8cfbd') })    // promenade strip, split around the road corridor (it used to cross the carriageway and hide the lane lines)
      for (let x = -520; x < 520; x += 8 + r() * 5) {
        if (Math.abs(x - BX) < 15) continue
        const s = 0.9 + r() * 0.8
        trunks.push({ m: xf(x, 0.7 * s, z + side * (r() * 3), s, s, s), c: col('#6e5640') })
        trees.push({ m: xf(x, 2.5 * s, z + side * (r() * 3), s * 1.15, s * 1.2, s * 1.15, r() * 3), c: greens[Math.floor(r() * greens.length)] })
      }
      // riverside park: tree clumps of varied size inland from the promenade (fills the flat band between bank and city)
      for (let k = 0; k < 220; k++) {
        const cx = -560 + r() * 1120; if (Math.abs(cx - BX) < 30) continue
        const n = 2 + Math.floor(r() * 4)
        for (let q = 0; q < n; q++) {
          const x = cx + (r() - 0.5) * 12, zz = z - side * (7 + r() * 26), s = 0.8 + r() * 1.5
          trunks.push({ m: xf(x, 0.7 * s, zz, s, s, s), c: col('#6e5640') })
          trees.push({ m: xf(x, 2.5 * s, zz, s * 1.15, s * 1.25, s * 1.15, r() * 3), c: greens[Math.floor(r() * greens.length)] })
        }
      }
      // riverside woods: a deep, dense belt inland of the promenade so the banks read as a planted park, not a bare lawn
      for (let k = 0; k < 840; k++) {
        const x = -620 + g() * 1240, zz = z + side * (5 + g() * g() * 85), sc = 1 + g() * 1.9
        if (onRoad(x, zz, 4)) continue
        trunks.push({ m: xf(x, 0.7 * sc, zz, sc, sc, sc), c: col('#6e5640') })
        trees.push({ m: xf(x, 2.5 * sc, zz, sc * 1.2, sc * 1.3, sc * 1.2, g() * 3), c: greens[Math.floor(g() * greens.length)].clone().multiplyScalar(0.8 + g() * 0.3) })
      }
      // REAL-PARK (owner 12/18): the bank is planted and edged like the real Han riverside - shrubs and reed clumps down the slope,
      // a riprap toe at the waterline, benches along the promenade facing the water (own RNG stream: nothing above moves)
      {
        const q = rng(side > 0 ? 311 : 733), zb = side > 0 ? ZS : ZN, bankY = (u: number) => -0.02 + (WATER_Y + 0.02) * (u * u * u * (u * (u * 6 - 15) + 10))
        const olive = ['#5f7a45', '#6d8650', '#4f6a3e', '#7b8a52', '#8a8f58'].map(col)
        for (let x = -420; x < 420; x += 2.2 + q() * 3.5) {
          const u = 0.12 + q() * 0.55, s = 0.35 + q() * 0.55
          if (Math.abs(x - BX) < 16) continue // never under / on the bridge deck
          if (side) continue // owner 12/24: no small bank shrubs
          trees.push({ m: xf(x, bankY(u) + 0.9 * s, zb - side * 24 * u, s * 1.5, s * 0.8, s * 1.5, q() * 3), c: olive[Math.floor(q() * olive.length)] })
        }
        // (riprap stones removed, owner 12/18: they read as debris)
        for (let x = -300; x < 300; x += 17 + q() * 6) {
          if (Math.abs(x - BX) < 16) continue
          const bz = z - side * -0.2
          walk.push({ m: xf(x, 0.45, bz, 1.7, 0.07, 0.48), c: col('#8a5a3a') }, { m: xf(x, 0.8, bz + side * 0.22, 1.7, 0.4, 0.06), c: col('#8a5a3a') })
          for (const o of [-0.7, 0.7]) walk.push({ m: xf(x + o, 0.22, bz, 0.07, 0.44, 0.44), c: col('#2f3136') })
        }
      }
      for (let x = -500; x < 500; x += 26) if (Math.abs(x - BX) > 12) poles.push({ m: xf(x, 3.1, z - side * 2.5, 0.12, 6.2, 0.12), c: col('#4b4f57') })
    }
    return { trees, trunks, walk, poles }
  }, [])
  const box = useMemo(() => new THREE.BoxGeometry(1, 1, 1), [])
  const trunk = useMemo(() => new THREE.CylinderGeometry(0.13, 0.2, 1.4, 6), [])
  const crown = useMemo(() => crownGeometry(), [])
  const pole = useMemo(() => new THREE.CylinderGeometry(1, 1, 1, 6), [])
  const lawn = useMemo(() => { const m = lawnMaterial('#7c9a62'); m.polygonOffset = true; m.polygonOffsetFactor = m.polygonOffsetUnits = -2; return m }, [])
  const bankLawn = useMemo(() => shoreLawn(), [])
  const bankNear = useMemo(() => shoreLawn(true), [])
  const shoal = useMemo(() => [shallows(ZS - 24, -1), shallows(ZN + 24, 1)], []) // far bank faces away from the sun: fill so it is not a black band
  return (
    <>
      <mesh geometry={geos.south} material={bankNear} receiveShadow />
      <mesh geometry={geos.north} material={bankLawn} receiveShadow />
      {/* owner 12/24: the teal shallows bands that followed the ground are gone */}
      {geos.parkS.map((g, i) => <mesh key={'s' + i} geometry={g} material={lawn} receiveShadow />)}
      {geos.parkN.map((g, i) => <mesh key={'n' + i} geometry={g} material={lawn} receiveShadow />)}
      <Inst list={stuff.walk} geometry={box} material={mat('#ffffff', { rough: 1 })} cast={false} />
      <Inst list={stuff.trunks} geometry={trunk} material={mat('#ffffff')} cast={false} />
      <Inst list={stuff.trees} geometry={crown} material={foliage} cast={false} />
      <Inst list={stuff.poles} geometry={pole} material={mat('#ffffff')} cast={false} />
    </>
  )
}

export default function HanRiver() {
  const sky = useMemo(skyline, [])
  const box = useMemo(() => new THREE.BoxGeometry(1, 1, 1), [])
  const fm = facadeMaterial()
  // The north-bank rows reach z≈-800, under the Sydney harbour water (from z≈-606): hide Seoul's skyline at the same swap point as Namsan.
  const seoul = useRef<THREE.Group>(null!)
  useFrame(() => { seoul.current.visible = sydP(journey.current) < .5 && journey.current < T_GATE_IN })
  return (
    <>
      {/* ground on both sides (the river valley is left open) */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.02, (ZS + 700) / 2]} renderOrder={-20} material={groundMaterial} receiveShadow><planeGeometry args={[5000, 700 - ZS, 125, 32]} /></mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.02, (ZN - 3200) / 2]} renderOrder={-20} material={groundMaterial} receiveShadow><planeGeometry args={[5000, 3200 + ZN, 125, 72]} /></mesh>
      <Water position={[0, WATER_Y, ZC]} size={[5000, ZS - ZN - 30]} />
      <Banks />
      <Bridge />
      <group ref={seoul}>
        <Inst list={sky.items} geometry={box} material={fm} cast={false} receive={false} />
        <Inst list={sky.lotte} geometry={box} material={fm} cast={false} receive={false} />
      </group>
    </>
  )
}
