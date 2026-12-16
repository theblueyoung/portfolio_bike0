import { useEffect, useMemo } from 'react'
import * as THREE from 'three'
import Inst, { xf, type InstItem } from './Inst'
import { pointAt, tangentAt, rightOf, tAtZ } from './path'

/**
 * Gangnam pedestrian poster signs (standalone module — not wired into the app yet).
 * - Section: original z -150 … -320, positions resolved through tAtZ / pointAt / tangentAt / rightOf.
 * - Both sides of the road, 6.8 m from the centre line, ≥ 35 m apart per side (sides are staggered by half a step).
 * - 3 fictional poster designs (no real brands, no personal data) drawn once into ONE shared canvas atlas.
 * - Instancing: 3 poster meshes (one per atlas cell) + 1 frame mesh + 1 pole mesh = 5 draw calls for the whole section.
 * - Soft night glow: the atlas is reused as a low-intensity emissive map (no lights, no shadows from the posters).
 * All visible strings are fixed decorative artwork painted into the texture (event posters), not UI copy.
 */

const Z_FROM = -150, Z_TO = -320
const SIDE_OFFSET = 6.8          // m from the centre line
const MIN_GAP = 35               // m between signs on the same side
const POSTER_W = 0.8, POSTER_H = 1.3, POSTER_Y = 1.85
const CELL_W = 512, CELL_H = 832 // px per poster in the atlas (aspect 0.615 ≈ 0.8/1.3)
const FONT = "Pretendard, 'Noto Sans KR', 'Apple SD Gothic Neo', 'Malgun Gothic', sans-serif"

interface Poster { bg: [string, string]; ink: string; accent: string; kicker: string; title: string[]; sub: string; foot: string; art: (c: CanvasRenderingContext2D, w: number, h: number, p: Poster) => void }

const POSTERS: Poster[] = [
  {
    bg: ['#14213d', '#27406e'], ink: '#f6f1e6', accent: '#ffb347', kicker: 'DESIGN WEEK 2026', title: ['도시를', '걷는 빛'], sub: '빛과 거리를 주제로 한 디자인 전시', foot: '12.12 – 12.28  ·  강남 디자인 스트리트',
    art: (c, w, h, p) => { // stacked arcs, like a rising sun over the street
      c.save(); c.translate(w / 2, h * 0.58)
      for (let i = 6; i >= 1; i--) { c.beginPath(); c.arc(0, 0, i * 30, Math.PI, 0); c.fillStyle = i % 2 ? p.accent : '#e8553a'; c.globalAlpha = 0.28 + i * 0.11; c.fill() }
      c.globalAlpha = 1; c.fillStyle = p.ink; c.fillRect(-w * 0.4, 0, w * 0.8, 3); c.restore()
    },
  },
  {
    bg: ['#f2ead8', '#e6d9bd'], ink: '#1d2b2a', accent: '#d94f30', kicker: 'TYPE & MOTION', title: ['움직이는', '글자들'], sub: '타이포그래피 · 모션 워크숍과 토크', foot: '매주 토요일  ·  무료 참가',
    art: (c, w, h, p) => { // big offset letter blocks
      c.save(); c.translate(w * 0.14, h * 0.44)
      const g = ['가', '나', '다']
      g.forEach((ch, i) => {
        const x = i * 120, y = (i % 2) * 36
        c.fillStyle = i === 1 ? p.accent : p.ink
        c.fillRect(x, y, 104, 126)
        c.fillStyle = i === 1 ? '#fff6ea' : '#f2ead8'
        c.font = `800 92px ${FONT}`; c.textAlign = 'center'; c.textBaseline = 'middle'
        c.fillText(ch, x + 52, y + 66)
      })
      c.restore()
    },
  },
  {
    bg: ['#0f3d3a', '#1c6b60'], ink: '#eefaf4', accent: '#ff9aa8', kicker: 'URBAN GREEN FESTA', title: ['도시 정원', '페스타'], sub: '골목마다 피어나는 작은 정원', foot: '5.1 – 5.5  ·  테헤란로 일대',
    art: (c, w, h, p) => { // leaf / petal rosette
      c.save(); c.translate(w / 2, h * 0.52)
      for (let i = 0; i < 10; i++) {
        c.rotate((Math.PI * 2) / 10); c.beginPath(); c.ellipse(0, -58, 20, 54, 0, 0, Math.PI * 2)
        c.fillStyle = i % 2 ? p.accent : '#b9f0d4'; c.globalAlpha = 0.9; c.fill()
      }
      c.globalAlpha = 1; c.beginPath(); c.arc(0, 0, 16, 0, Math.PI * 2); c.fillStyle = '#fff6c9'; c.fill(); c.restore()
    },
  },
]

function wrapFit(c: CanvasRenderingContext2D, text: string, maxW: number, size: number, weight: number): number {
  let s = size
  c.font = `${weight} ${s}px ${FONT}`
  while (c.measureText(text).width > maxW && s > 12) { s -= 2; c.font = `${weight} ${s}px ${FONT}` }
  return s
}

function paint(canvas: HTMLCanvasElement) {
  const c = canvas.getContext('2d')!
  c.clearRect(0, 0, canvas.width, canvas.height)
  POSTERS.forEach((p, i) => {
    c.save(); c.translate(i * CELL_W, 0)
    c.beginPath(); c.rect(0, 0, CELL_W, CELL_H); c.clip()
    const g = c.createLinearGradient(0, 0, 0, CELL_H); g.addColorStop(0, p.bg[0]); g.addColorStop(1, p.bg[1])
    c.fillStyle = g; c.fillRect(0, 0, CELL_W, CELL_H)
    // paper grain-free, flat: thin inner keyline + accent bar
    c.strokeStyle = p.ink; c.globalAlpha = 0.35; c.lineWidth = 2; c.strokeRect(22, 22, CELL_W - 44, CELL_H - 44); c.globalAlpha = 1
    c.fillStyle = p.accent; c.fillRect(44, 56, 56, 8)
    c.textAlign = 'left'; c.textBaseline = 'alphabetic'; c.fillStyle = p.ink
    c.font = `700 22px ${FONT}`; c.globalAlpha = 0.85; c.fillText(p.kicker, 44, 100); c.globalAlpha = 1
    // title (Korean, tight leading, keep-all feel: explicit line array)
    let y = 176
    for (const line of p.title) { const s = wrapFit(c, line, CELL_W - 88, 78, 800); c.fillText(line, 44, y); y += s * 1.12 }
    c.save(); c.translate(0, 60); p.art(c, CELL_W, CELL_H, p); c.restore()
    // subtitle + footer
    c.font = `500 25px ${FONT}`; c.fillStyle = p.ink; c.globalAlpha = 0.92
    const sub = p.sub; wrapFit(c, sub, CELL_W - 88, 25, 500); c.fillText(sub, 44, CELL_H - 112)
    c.fillStyle = p.accent; c.globalAlpha = 1; c.fillRect(44, CELL_H - 92, CELL_W - 88, 2)
    c.fillStyle = p.ink; c.globalAlpha = 0.8; wrapFit(c, p.foot, CELL_W - 88, 20, 600); c.fillText(p.foot, 44, CELL_H - 58)
    c.restore()
  })
}

function posterGeo(i: number) {
  const g = new THREE.PlaneGeometry(POSTER_W, POSTER_H)
  const uv = g.attributes.uv as THREE.BufferAttribute
  for (let k = 0; k < uv.count; k++) uv.setX(k, (uv.getX(k) + i) / POSTERS.length)
  return g
}

const _b = new THREE.Matrix4()
/** child transform in the sign's local frame (x = along the pavement, y = up, z = toward the road) */
const local = (base: THREE.Matrix4, x: number, y: number, z: number, sx: number, sy: number, sz: number) =>
  new THREE.Matrix4().multiplyMatrices(base, _b.copy(xf(x, y, z, sx, sy, sz)))

interface Place { x: number; z: number; yaw: number; poster: number }

function layout(): Place[] {
  const t0 = tAtZ(Z_FROM), t1 = tAtZ(Z_TO)
  const N = 400
  const p = new THREE.Vector3(), tan = new THREE.Vector3(), r = new THREE.Vector3()
  // cumulative arc length along the section
  const ts: number[] = [], ds: number[] = []
  let prev: THREE.Vector3 | null = null, acc = 0
  for (let i = 0; i <= N; i++) {
    const t = t0 + ((t1 - t0) * i) / N
    pointAt(t, p)
    if (prev) acc += p.distanceTo(prev)
    prev = (prev ?? new THREE.Vector3()).copy(p)
    ts.push(t); ds.push(acc)
  }
  const at = (s: number) => { // t for arc length s
    let i = 1; while (i < ds.length - 1 && ds[i] < s) i++
    const k = (s - ds[i - 1]) / Math.max(1e-6, ds[i] - ds[i - 1])
    return ts[i - 1] + (ts[i] - ts[i - 1]) * Math.min(1, Math.max(0, k))
  }
  const out: Place[] = []
  let n = 0
  for (const side of [1, -1]) {                      // +1 = right-hand pavement, -1 = left
    const start = 8 + (side === 1 ? 0 : MIN_GAP / 2) // staggered
    for (let s = start; s <= acc - 8; s += MIN_GAP + 2.5) {
      const t = at(s)
      pointAt(t, p); tangentAt(t, tan); rightOf(tan, r)
      const x = p.x + r.x * side * SIDE_OFFSET, z = p.z + r.z * side * SIDE_OFFSET
      const dx = -r.x * side, dz = -r.z * side       // facing the road
      out.push({ x, z, yaw: Math.atan2(dx, dz), poster: n++ % POSTERS.length })
    }
  }
  return out
}

export default function StreetSigns() {
  const places = useMemo(layout, [])
  const atlas = useMemo(() => {
    const canvas = document.createElement('canvas'); canvas.width = CELL_W * POSTERS.length; canvas.height = CELL_H
    paint(canvas)
    const tex = new THREE.CanvasTexture(canvas)
    tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4; tex.generateMipmaps = true; tex.minFilter = THREE.LinearMipmapLinearFilter
    return { canvas, tex }
  }, [])
  // repaint once the Korean web font is available (first paint may use the fallback face)
  useEffect(() => {
    let alive = true
    const fonts = (document as Document & { fonts?: FontFaceSet }).fonts
    fonts?.load(`800 40px ${FONT}`).then(() => fonts.ready).then(() => { if (alive) { paint(atlas.canvas); atlas.tex.needsUpdate = true } }).catch(() => {})
    return () => { alive = false }
  }, [atlas])
  useEffect(() => () => atlas.tex.dispose(), [atlas])

  const posterMat = useMemo(() => new THREE.MeshStandardMaterial({
    map: atlas.tex, emissiveMap: atlas.tex, emissive: new THREE.Color('#ffffff'), emissiveIntensity: 0.3, roughness: 0.6, metalness: 0,
  }), [atlas])
  const metal = useMemo(() => new THREE.MeshStandardMaterial({ color: '#69727e', metalness: 0.55, roughness: 0.42 }), [])
  const geo = useMemo(() => ({
    posters: POSTERS.map((_, i) => posterGeo(i)),
    box: new THREE.BoxGeometry(1, 1, 1),
    pole: new THREE.CylinderGeometry(0.5, 0.5, 1, 8),
  }), [])
  // geometry / materials are handed to <instancedMesh args>, which R3F does not dispose: free them on unmount
  useEffect(() => () => { geo.posters.forEach((g) => g.dispose()); geo.box.dispose(); geo.pole.dispose() }, [geo])
  useEffect(() => () => posterMat.dispose(), [posterMat])
  useEffect(() => () => metal.dispose(), [metal])

  const lists = useMemo(() => {
    const posters: InstItem[][] = POSTERS.map(() => [])
    const frames: InstItem[] = [], poles: InstItem[] = []
    const white = new THREE.Color('#ffffff')
    const bw = POSTER_W + 0.1, bh = POSTER_H + 0.1
    for (const pl of places) {
      const base = xf(pl.x, 0, pl.z, 1, 1, 1, pl.yaw)
      posters[pl.poster].push({ m: local(base, 0, POSTER_Y, -0.012, 1, 1, 1), c: white })
      frames.push({ m: local(base, 0, POSTER_Y, -0.03, bw, bh, 0.03), c: white })                                   // back panel
      frames.push({ m: local(base, 0, POSTER_Y + bh / 2 - 0.025, 0, bw, 0.05, 0.06), c: white })                    // top
      frames.push({ m: local(base, 0, POSTER_Y - bh / 2 + 0.025, 0, bw, 0.05, 0.06), c: white })                    // bottom
      frames.push({ m: local(base, -bw / 2 + 0.025, POSTER_Y, 0, 0.05, bh, 0.06), c: white })                       // left
      frames.push({ m: local(base, bw / 2 - 0.025, POSTER_Y, 0, 0.05, bh, 0.06), c: white })                        // right
      frames.push({ m: local(base, 0, 0.08, -0.07, 0.34, 0.16, 0.2), c: white })                                    // base plate
      poles.push({ m: local(base, 0, 1.3, -0.07, 0.08, 2.6, 0.08), c: white })
      poles.push({ m: local(base, 0, 2.6, -0.02, 0.1, 0.06, 0.16), c: white })                                      // cap
    }
    return { posters, frames, poles }
  }, [places])

  return (
    <group name="street-signs">
      {geo.posters.map((g, i) => <Inst key={i} list={lists.posters[i]} geometry={g} material={posterMat} cast={false} />)}
      <Inst list={lists.frames} geometry={geo.box} material={metal} />
      <Inst list={lists.poles} geometry={geo.pole} material={metal} />
    </group>
  )
}

/** exposed for tests / tooling (placement only; no rendering) */
export const __streetSignPlaces = layout
