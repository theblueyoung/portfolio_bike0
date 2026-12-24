import { skyUniforms } from './Sky'
import { useEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { xf, seg } from './Inst'
import { TIER } from '../config/quality'
import { film } from './RouteFilm'

/*
  Ending set: a fictional inner-Sydney lane (no addresses, numbers, place names or sign lettering anywhere).
  Sandstone / pale-apricot rendered two-storey terraces either side (dark vertical windows, black iron
  railings, flowering jacaranda shade); the centre house is weathered red-brown exposed brick with a silver-grey
  corrugated roof and small chimney, a narrow paved courtyard (apricot brick wall left, beige corrugated
  fence + planting bed right), a grey multi-trunk jacaranda leaning over from the right neighbour, and a
  light-grey timber balcony on a black steel beam whose open tall window the camera flies through into
  a minimal, sunlit, empty first-floor bedroom (ivory plaster, white chimney breast with a
  cast-iron arched grate and no fire, deep white sash windows with part-lowered roller blinds, satin
  honey-brown aged boards, a warm ivory pendant).
  Ground ownership: z -510 .. -600. Camera x=0, -Z: (8,-510) -> (5,-550) -> (5,-560) -> (5,-565) hold.
  Front wall face exactly z=-560, opening x[-1.3,1.3] y[3.0,6.45] (path box x±1, y 4..6 kept empty), back wall z=-571.
  Static geometry is merged per material (one draw call each, ~15 total).
*/

// ---------------- constants ----------------
const FZ = -560 // front wall face
const WT = 0.35 // facade thickness
const IZ = FZ - WT // inner face of facade
const BZ = -565.5 // back wall inner face (room halved in depth; the old shell ran to -571)
const FL = 3.0 // first floor level
const CE = 6.8 // ceiling
const RX = 4.8 // room half width (party wall inner faces)
const BAL = -556.8 // balcony / wing wall front
const FENCE = -550
const SUN = new THREE.Vector3(0.32, -0.55, -1) // afternoon sun direction through the front windows (unnormalised, y-drop 0.55 per -1 z)

/** camera path height at z (for clearance clipping of tree parts) */
const py = (z: number) => (z >= -510 ? 8 : z >= -550 ? 8 - (3 * (-510 - z)) / 40 : 5)
const nearPath = (x: number, y: number, z: number, m = 1.6) => z > -566 && Math.abs(x) < m && Math.abs(y - py(z)) < m + 0.4

function rng(seed: number) {
  let s = seed | 0
  return () => {
    s = (s + 0x6d2b79f5) | 0
    let t = Math.imul(s ^ (s >>> 15), 1 | s)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

// ---------------- procedural textures ----------------
function canvas(w: number, h: number) {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  return [c, c.getContext('2d')!] as const
}
function tex(c: HTMLCanvasElement, srgb = true, wrap = true) {
  const t = new THREE.CanvasTexture(c)
  if (srgb) t.colorSpace = THREE.SRGBColorSpace
  if (wrap) t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.anisotropy = 8
  return t
}

function makeTextures() {
  const r = rng(7)
  // brick: 1.2m x 0.86m tile, 5 stretchers x 10 courses, tuck-pointed Sydney red-brown
  // BRICK-MORTAR (balcony close-up t50): the joints read as a flat, bright, perfectly regular grid (one pale fill,
  // a hard 0x20 bump trench, brick specks bleeding into it). The mortar is now a darker weathered lime with sand /
  // grime mottle, each bed joint sits in the shadow of the brick arris above it (deepest right under the arris,
  // easing down the joint) and each head joint is shaded on its left brick's side, brick edges are eased (lit top
  // arris, shaded lower / right arris, bevel step in the bump instead of a cliff), and every brick edge sits up to
  // ~0.6 px off the regular grid so the joints wander slightly. Aged faces get soft tonal drift, chips, shallow pits
  // + raised grit in the bump, and a new roughness map (matte mortar, per-brick satin-to-dry faces, worn patches).
  // All extras run on their own stream `mr`: the shared `r` draws (and so the noise texture below) are unchanged.
  const BW = 512, BH = 368
  const [bc, bg] = canvas(BW, BH)
  const [hc, hg] = canvas(BW, BH)
  const [rc, rg] = canvas(BW, BH)
  const mr = rng(9157), M = (a: number, b: number) => a + (b - a) * mr()
  const gry = (v: number) => { const c = Math.round(THREE.MathUtils.clamp(v, 0, 255)); return `rgb(${c},${c},${c})` }
  /** fillRect repeated one tile over in every direction so joint strips / grit wrap seamlessly */
  const wrapRect = (g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) => {
    for (const dx of [-BW, 0, BW]) for (const dy of [-BH, 0, BH]) g.fillRect(x + dx, y + dy, w, h)
  }
  bg.fillStyle = '#978c7b' // weathered lime mortar (was a bright flat '#b3a692')
  bg.fillRect(0, 0, BW, BH)
  for (let i = 0; i < 900; i++) {
    bg.fillStyle = `rgba(${mr() < 0.5 ? '72,60,46' : '192,180,160'},${M(0.05, 0.14)})` // sand grain + grime mottle
    wrapRect(bg, M(0, BW), M(0, BH), M(1, 3), M(1, 2.5))
  }
  hg.fillStyle = gry(58) // recessed joint face (was a flat 0x20 trench)
  hg.fillRect(0, 0, BW, BH)
  for (let i = 0; i < 1400; i++) {
    const v = mr() < 0.5 ? 24 : 96
    hg.fillStyle = `rgba(${v},${v},${v},${M(0.2, 0.5)})` // sandy mortar grit
    wrapRect(hg, M(0, BW), M(0, BH), 1, 1)
  }
  rg.fillStyle = gry(247) // matte mortar
  rg.fillRect(0, 0, BW, BH)
  const bw = BW / 5, bh = BH / 10, j = 4
  for (let row = 0; row < 10; row++) {
    const off = row % 2 ? bw / 2 : 0
    for (let k = -1; k < 6; k++) {
      const x = k * bw + off, y = row * bh
      const l = 0.78 + r() * 0.3, hue = r()
      // sunlit Sydney stock: dark clinker / terracotta / ochre-honey / burnt orange / red-brown
      const pal = hue < 0.1 ? [96, 52, 40] : hue < 0.38 ? [152, 72, 46] : hue < 0.58 ? [170, 108, 62] : hue < 0.78 ? [162, 86, 52] : [134, 66, 44]
      const cr = Math.round(pal[0] * l), cg = Math.round(pal[1] * l), cb = Math.round(pal[2] * l)
      // slightly irregular brick edges (joints wander a little instead of a ruled grid)
      const ex0 = x + j / 2 + M(-0.6, 0.6), ex1 = x + bw - j / 2 + M(-0.6, 0.6), ey0 = y + j / 2 + M(-0.5, 0.5), ey1 = y + bh - j / 2 + M(-0.5, 0.5)
      const ew = ex1 - ex0, eh = ey1 - ey0
      bg.save()
      bg.beginPath(); bg.rect(ex0, ey0, ew, eh); bg.clip() // specks stay on the brick face, not in the joints
      bg.fillStyle = `rgb(${cr},${cg},${cb})`
      bg.fillRect(ex0, ey0, ew, eh)
      for (let s = 0; s < 40; s++) {
        bg.fillStyle = `rgba(${r() < 0.5 ? '30,15,10' : '200,140,110'},${0.06 + r() * 0.1})`
        bg.fillRect(x + r() * bw, y + r() * bh, 2 + r() * 8, 1 + r() * 4)
      }
      // aged face: soft tonal drift across the brick, a few chips / dark weathering spots
      const drift = bg.createLinearGradient(ex0, ey0, ex1, ey1)
      drift.addColorStop(0, `rgba(30,16,8,${M(0, 0.12)})`)
      drift.addColorStop(1, `rgba(255,228,196,${M(0, 0.06)})`)
      bg.fillStyle = drift
      bg.fillRect(ex0, ey0, ew, eh)
      for (let s = 0; s < 3; s++) {
        bg.fillStyle = `rgba(42,24,14,${M(0.12, 0.28)})`
        bg.beginPath(); bg.ellipse(M(ex0, ex1), M(ey0, ey1), M(0.8, 2.4), M(0.6, 1.6), 0, 0, 6.3); bg.fill()
      }
      // eased arrises: lit top edge, shaded lower + right edges
      bg.fillStyle = 'rgba(255,222,190,0.1)'; bg.fillRect(ex0, ey0, ew, 1)
      bg.fillStyle = 'rgba(35,18,10,0.22)'; bg.fillRect(ex0, ey1 - 1, ew, 1); bg.fillRect(ex1 - 1, ey0, 1, eh)
      bg.restore()
      // recessed joint shading: bed joint below in the brick's shadow, head joint shaded on this brick's side
      bg.fillStyle = 'rgba(38,26,16,0.34)'; wrapRect(bg, ex0 - 1, ey1, ew + 2, 1.2)
      bg.fillStyle = 'rgba(38,26,16,0.16)'; wrapRect(bg, ex0 - 1, ey1 + 1.2, ew + 2, 1.2)
      bg.fillStyle = 'rgba(38,26,16,0.22)'; wrapRect(bg, ex1, ey0, 1.2, eh + 1)
      const hv = 170 + r() * 60
      hg.fillStyle = gry((58 + hv) / 2) // bevelled arris step down into the joint
      hg.fillRect(ex0, ey0, ew, eh)
      hg.fillStyle = gry(hv)
      hg.fillRect(ex0 + 1, ey0 + 1, ew - 2, eh - 2)
      for (let s = 0; s < 18; s++) { // shallow pits + raised grit on the aged face
        hg.fillStyle = mr() < 0.6 ? `rgba(0,0,0,${M(0.08, 0.22)})` : `rgba(255,255,255,${M(0.06, 0.16)})`
        hg.fillRect(M(ex0 + 1, ex1 - 3), M(ey0 + 1, ey1 - 3), M(1, 2.5), M(1, 2))
      }
      // roughness: per-brick satin-to-dry face, slightly rougher eased arris, worn smoother / pitted rougher patches
      const rb = M(0.8, 0.92) * 255
      rg.fillStyle = gry(rb + 12); rg.fillRect(ex0, ey0, ew, eh)
      rg.fillStyle = gry(rb); rg.fillRect(ex0 + 1, ey0 + 1, ew - 2, eh - 2)
      for (let s = 0; s < 10; s++) {
        rg.fillStyle = mr() < 0.5 ? `rgba(0,0,0,${M(0.04, 0.1)})` : `rgba(255,255,255,${M(0.05, 0.12)})`
        rg.fillRect(M(ex0 + 1, ex1 - 8), M(ey0 + 1, ey1 - 4), M(2, 8), M(1, 3))
      }
    }
  }
  const brick = tex(bc), brickBump = tex(hc, false), brickRough = tex(rc, false)
  brick.repeat.set(1 / 1.2, 1 / 0.86)
  brickBump.repeat.copy(brick.repeat)
  brickRough.repeat.copy(brick.repeat)

  // floorboards: FLOOR-SHEEN honey-brown aged timber (own seed, see floorTextures). Burn exactly the draws the old
  // red-brown board texture took so the shared stream `r` - and the noise texture below - is unchanged.
  for (let k = 0; k < 7; k++) {
    let y = -r() * 600
    while (y < 1024) {
      const len = 330 + r() * 500
      r()
      for (let g = 0; g < 26 * 7; g++) r()
      if (r() < 0.5) { r(); r(); r(); r() }
      y += len
    }
  }
  const { wood, woodRough, woodBump } = floorTextures()

  // value-ish noise for stucco / paint / ground
  const [nc, ng] = canvas(256, 256)
  ng.fillStyle = '#efefef'
  ng.fillRect(0, 0, 256, 256)
  for (let i = 0; i < 2200; i++) {
    const v = r() < 0.5 ? 255 : 212 + r() * 30 // gentle tonal variation, no dark smudges
    ng.fillStyle = `rgba(${v},${v},${v},${0.03 + r() * 0.04})`
    const x = r() * 256, y = r() * 256, s = 1 + r() * (i < 300 ? 40 : 6)
    for (const dx of [-256, 0, 256]) for (const dy of [-256, 0, 256]) { ng.beginPath(); ng.arc(x + dx, y + dy, s, 0, 6.3); ng.fill() }
  }
  const noise = tex(nc)
  noise.repeat.set(1 / 1.6, 1 / 1.6)
  const noise2 = noise.clone()
  noise2.needsUpdate = true
  noise2.repeat.set(1 / 3.5, 1 / 3.5)

  // cast-iron lace atlas: balustrade (0,0,256,256) frieze (256,0,256,128) bracket (256,128,128,128)
  const [lc, lg] = canvas(512, 512)
  lg.strokeStyle = lg.fillStyle = '#ffffff'
  lg.lineCap = 'round'
  const ring = (x: number, y: number, rr: number, w: number) => { lg.lineWidth = w; lg.beginPath(); lg.arc(x, y, rr, 0, 6.3); lg.stroke() }
  const dot = (x: number, y: number, rr: number) => { lg.beginPath(); lg.arc(x, y, rr, 0, 6.3); lg.fill() }
  // balustrade panel
  lg.lineWidth = 12
  lg.strokeRect(6, 6, 244, 244)
  lg.lineWidth = 5
  lg.strokeRect(22, 22, 212, 212)
  ring(128, 128, 64, 8)
  ring(128, 128, 30, 6)
  dot(128, 128, 12)
  for (let a = 0; a < 8; a++) {
    const ang = (a * Math.PI) / 4, cx = 128 + Math.cos(ang) * 47, cy = 128 + Math.sin(ang) * 47
    lg.lineWidth = 5
    lg.beginPath(); lg.ellipse(cx, cy, 15, 7, ang, 0, 6.3); lg.stroke()
  }
  for (const [cx, cy, sa] of [[22, 22, 0], [234, 22, 0.5], [234, 234, 1], [22, 234, 1.5]] as const) {
    lg.lineWidth = 6
    lg.beginPath(); lg.arc(cx, cy, 52, sa * Math.PI, (sa + 0.5) * Math.PI); lg.stroke()
    lg.beginPath(); lg.arc(cx, cy, 30, sa * Math.PI, (sa + 0.5) * Math.PI); lg.stroke()
    const mx = cx + Math.cos((sa + 0.25) * Math.PI) * 41, my = cy + Math.sin((sa + 0.25) * Math.PI) * 41
    dot(mx, my, 7)
  }
  for (const [x1, y1, x2, y2] of [[128, 22, 128, 64], [128, 192, 128, 234], [22, 128, 64, 128], [192, 128, 234, 128]]) { lg.lineWidth = 7; lg.beginPath(); lg.moveTo(x1, y1); lg.lineTo(x2, y2); lg.stroke() }
  // frieze
  lg.fillRect(256, 0, 256, 16)
  lg.lineWidth = 5
  lg.strokeRect(258, 20, 252, 40)
  for (let k = 0; k < 6; k++) { ring(277 + k * 43, 40, 14, 5); dot(277 + k * 43, 40, 5) }
  for (let k = 0; k < 4; k++) {
    const x = 256 + 32 + k * 64
    lg.lineWidth = 6
    lg.beginPath(); lg.arc(x, 60, 32, 0, Math.PI); lg.stroke()
    lg.lineWidth = 4
    lg.beginPath(); lg.arc(x, 60, 18, 0, Math.PI); lg.stroke()
    lg.beginPath(); lg.moveTo(x, 92); lg.lineTo(x, 112); lg.stroke()
    dot(x, 116, 7)
  }
  // bracket (quarter fan, top + left edge solid)
  lg.fillRect(256, 128, 128, 12)
  lg.fillRect(256, 128, 12, 128)
  lg.lineWidth = 7
  lg.beginPath(); lg.arc(256, 128, 118, 0, Math.PI / 2); lg.stroke()
  lg.lineWidth = 5
  lg.beginPath(); lg.arc(256, 128, 80, 0, Math.PI / 2); lg.stroke()
  for (let a = 0; a < 4; a++) { const ang = ((a + 0.5) * Math.PI) / 8; ring(256 + Math.cos(ang) * 99, 128 + Math.sin(ang) * 99, 10, 4) }
  for (let a = 0; a < 3; a++) { const ang = ((a + 1) * Math.PI) / 8; lg.lineWidth = 4; lg.beginPath(); lg.moveTo(256, 128); lg.lineTo(256 + Math.cos(ang) * 80, 128 + Math.sin(ang) * 80); lg.stroke() }
  dot(300, 172, 10)
  const lace = tex(lc, false, false)

  // decal atlas: radial blob (0,0,128,128) + soft line (128,0,128,128, peak at centre row)
  const [dc, dg] = canvas(256, 128)
  const rad = dg.createRadialGradient(64, 64, 0, 64, 64, 62)
  rad.addColorStop(0, 'rgba(255,255,255,1)')
  rad.addColorStop(0.45, 'rgba(255,255,255,0.55)')
  rad.addColorStop(1, 'rgba(255,255,255,0)')
  dg.fillStyle = rad
  dg.fillRect(0, 0, 128, 128)
  const lin = dg.createLinearGradient(0, 0, 0, 128)
  lin.addColorStop(0, 'rgba(255,255,255,0)')
  lin.addColorStop(0.5, 'rgba(255,255,255,1)')
  lin.addColorStop(1, 'rgba(255,255,255,0)')
  dg.fillStyle = lin
  dg.fillRect(132, 0, 120, 128)
  const decal = tex(dc, false, false)

  // LEAF-DETAIL botanical atlas for alpha-tested jacaranda cards (near-white so the vertex colours tint them):
  // panicle (0,0,256,256) | bipinnate compound leaf (256,0,256,128) | small bloom cluster (256,128,128,128) |
  // loose nodding sprig (384,128,128,128). Own seed; open gaps between florets let the sky through.
  const [fc, fg] = canvas(512, 256)
  const fr = rng(5309), FR = (a: number, b: number) => a + (b - a) * fr()
  fg.fillStyle = 'rgba(200,200,200,0.012)' // near-invisible grey bleed: no dark fringes from filtering into alpha 0
  fg.fillRect(0, 0, 512, 256)
  fg.lineCap = 'round'
  const grey = (v: number) => `rgb(${v | 0},${v | 0},${v | 0})`
  /** nodding trumpet floret: tube + 5-lobed flared mouth + pale throat; mouth along (-sin rot, cos rot) */
  const floret = (x: number, y: number, s: number, rot: number) => {
    fg.save(); fg.translate(x, y); fg.rotate(rot)
    fg.fillStyle = grey(FR(192, 226))
    fg.beginPath(); fg.ellipse(0, s * 0.15, s * 0.34, s * 0.72, 0, 0, 6.3); fg.fill() // tube
    fg.fillStyle = grey(FR(230, 255))
    for (let k = 0; k < 5; k++) { const a = (k / 5) * 6.28 + FR(-0.25, 0.25); fg.beginPath(); fg.arc(Math.cos(a) * s * 0.4, s * 0.78 + Math.sin(a) * s * 0.28, s * 0.32, 0, 6.3); fg.fill() }
    fg.fillStyle = grey(255); fg.beginPath(); fg.ellipse(0, s * 0.78, s * 0.18, s * 0.12, 0, 0, 6.3); fg.fill()
    fg.restore()
  }
  const stem = (x0: number, y0: number, x1: number, y1: number, w: number, v = 150) => {
    fg.strokeStyle = grey(v); fg.lineWidth = w
    fg.beginPath(); fg.moveTo(x0, y0); fg.quadraticCurveTo((x0 + x1) / 2 + FR(-3, 3), (y0 + y1) / 2 + FR(-3, 3), x1, y1); fg.stroke()
  }
  const out = (dx: number, dy: number) => Math.atan2(-dx, dy) // floret rotation pointing its mouth along (dx,dy)
  {
    // panicle: loose pyramid of nodding florets on alternate side branchlets, rachis base (bottom) -> tip (top)
    const bx = 128, by = 250, tx = 128 + FR(-10, 10), ty = 16
    stem(bx, by, tx, ty, 3.5)
    for (let i = 0; i < 13; i++) {
      const t = 0.06 + (i / 13) * 0.88, px = bx + (tx - bx) * t, pyy = by + (ty - by) * t
      const side = i % 2 ? 1 : -1, reach = (1 - t) * 84 + 12
      const ex = px + side * reach * FR(0.7, 1.0), ey = pyy - FR(4, 20)
      stem(px, pyy, ex, ey, 2)
      const nf = 2 + Math.floor(fr() * 3)
      for (let k = 0; k < nf; k++) {
        const u = (k + 1) / nf, fx = px + (ex - px) * u + FR(-6, 6), fy = pyy + (ey - pyy) * u + FR(-4, 8)
        floret(fx, fy, FR(9, 13) * (1 - 0.35 * t), out(side * FR(0.3, 0.9), 1))
      }
    }
    for (let k = 0; k < 4; k++) floret(tx + FR(-8, 8), ty + 4 + k * 7, FR(5, 7), FR(-0.6, 0.6)) // buds at the tip
  }
  {
    // bipinnate compound leaf: gently curved rachis, paired pinnae of tiny fern-like leaflets
    const x0 = 262, x1 = 506, yc = 64
    const at = (t: number) => [x0 + (x1 - x0) * t, yc + Math.sin(t * 3.1) * 6] as const
    fg.strokeStyle = grey(170); fg.lineWidth = 2.5; fg.beginPath()
    for (let t = 0; t <= 1.001; t += 0.05) { const [x, y] = at(t); if (t === 0) fg.moveTo(x, y); else fg.lineTo(x, y) }
    fg.stroke()
    for (let i = 0; i < 11; i++) {
      const t = 0.08 + i * 0.083, [px, pyy] = at(t), L = 50 * (1 - 0.5 * t)
      for (const side of [-1, 1]) {
        const ph = FR(0.9, 1.15), ex = px + Math.cos(ph) * L, ey = pyy + side * Math.sin(ph) * L
        fg.strokeStyle = grey(175); fg.lineWidth = 1.2; fg.beginPath(); fg.moveTo(px, pyy); fg.lineTo(ex, ey); fg.stroke()
        const ang = Math.atan2(ey - pyy, ex - px)
        for (let u = 0.14; u <= 1.0; u += 0.1) {
          const lx = px + (ex - px) * u, ly = pyy + (ey - pyy) * u, ll = 5.2 * (1 - 0.35 * u)
          fg.fillStyle = grey(FR(196, 240))
          for (const s2 of [-1, 1]) {
            const la = ang + s2 * 1.0
            fg.beginPath(); fg.ellipse(lx + Math.cos(la) * ll * 0.8, ly + Math.sin(la) * ll * 0.8, ll, ll * 0.42, la, 0, 6.3); fg.fill()
          }
        }
        fg.beginPath(); fg.ellipse(ex, ey, 3.6, 1.6, ang, 0, 6.3); fg.fill() // terminal leaflet
      }
    }
  }
  {
    // small irregular bloom cluster: 7-10 florets radiating on short pedicels
    const cx = 320, cy = 190, n = 7 + Math.floor(fr() * 4)
    for (let k = 0; k < n; k++) {
      const a = FR(0, 6.28), d = FR(14, 36), fx = cx + Math.cos(a) * d, fy = cy + Math.sin(a) * d * 0.85 + 6
      stem(cx, cy - 4, fx, fy, 1.6)
      floret(fx, fy, FR(9, 13), out(Math.cos(a), Math.sin(a) + 0.6))
    }
  }
  {
    // loose nodding sprig: arching stem, florets hanging beneath on fine pedicels + a couple of buds
    stem(394, 246, 486, 150, 2.2)
    const n = 4 + Math.floor(fr() * 3)
    for (let k = 0; k < n; k++) {
      const u = 0.2 + (k / n) * 0.75, sx = 394 + 92 * u, sy = 246 - 96 * u - Math.sin(u * 3.1) * 8
      const fx = sx + FR(-8, 8), fy = sy + FR(12, 22)
      stem(sx, sy, fx, fy - 6, 1.2)
      floret(fx, fy, FR(8, 12), out(FR(-0.4, 0.4), 1))
    }
    for (let k = 0; k < 2; k++) floret(484 + FR(-6, 4), 150 + k * 8, FR(4, 6), FR(-0.5, 0.5))
  }
  const bloomTex = tex(fc, true, false)
  // LEAF-COHESION: coverage-preserving mip chain for the alpha-tested cards. Plain box-filtered mips thin the
  // florets/leaflets below the 0.45 cut at distance (sparse speckle); each level is filtered from the full-res
  // atlas, then its alpha is rescaled so the fraction of texels passing the cut matches level 0. Same texture,
  // same draw, level 0 untouched.
  // BLOOM-MIPS (t47-49 pinholes): the chain used to come from one canvas drawImage straight off full res. WebKit
  // ignores imageSmoothingQuality and point/bilinear-samples a 512px source into a 16px target (aliased, sparse
  // speckle), and the alpha fit was atlas-wide, so the dense compound leaf hid the thin lavender sprays' loss. Now:
  // explicit 2x2 box chain in float, alpha-weighted (premultiplied) colour so cutout edges keep floret colour (no
  // dark/grey fringes), and the coverage fit is per atlas region (regions are 128px-aligned, so the box chain never
  // mixes them while they are >= 2 texels) - falling back to the whole atlas only at the last 1-2 tiny levels.
  // Scale bounded [1,4] and matched to level-0 coverage, so cut-outs don't thicken into solid sheets.
  {
    const CUT = 0.45, W0 = fc.width, H0 = fc.height
    const REG = [[0, 0, 256, 256], [256, 0, 256, 128], [256, 128, 128, 128], [384, 128, 128, 128]] as const
    const src = fg.getImageData(0, 0, W0, H0).data
    let w = W0, h = H0, P = new Float32Array(W0 * H0 * 4) // premultiplied rgb (0..255) + alpha (0..1)
    for (let i = 0; i < W0 * H0; i++) {
      const a = src[i * 4 + 3] / 255
      P[i * 4] = src[i * 4] * a; P[i * 4 + 1] = src[i * 4 + 1] * a; P[i * 4 + 2] = src[i * 4 + 2] * a; P[i * 4 + 3] = a
    }
    /** fraction of texels in [x0,x1)x[y0,y1) passing the cut once alpha is scaled by s */
    const cov = (A: Float32Array, aw: number, x0: number, y0: number, x1: number, y1: number, s: number) => {
      let n = 0
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) if (A[(y * aw + x) * 4 + 3] * s > CUT) n++
      return n / Math.max(1, (x1 - x0) * (y1 - y0))
    }
    const refReg = REG.map(([x, y, rw, rh]) => cov(P, W0, x, y, x + rw, y + rh, 1))
    const refAll = cov(P, W0, 0, 0, W0, H0, 1)
    const fit = (A: Float32Array, aw: number, x0: number, y0: number, x1: number, y1: number, ref: number) => {
      if (ref <= 0 || cov(A, aw, x0, y0, x1, y1, 1) >= ref) return 1
      let lo = 1, hi = 4
      for (let it = 0; it < 12; it++) { const m = (lo + hi) / 2; if (cov(A, aw, x0, y0, x1, y1, m) < ref) lo = m; else hi = m }
      return hi
    }
    const mips: HTMLCanvasElement[] = [fc]
    for (let L = 1; w > 1 || h > 1; L++) {
      const nw = Math.max(1, w >> 1), nh = Math.max(1, h >> 1), Q = new Float32Array(nw * nh * 4)
      for (let y = 0; y < nh; y++) for (let x = 0; x < nw; x++) {
        const o = (y * nw + x) * 4
        for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) {
          const i = (Math.min(h - 1, y * 2 + dy) * w + Math.min(w - 1, x * 2 + dx)) * 4
          Q[o] += P[i] * 0.25; Q[o + 1] += P[i + 1] * 0.25; Q[o + 2] += P[i + 2] * 0.25; Q[o + 3] += P[i + 3] * 0.25
        }
      }
      P = Q; w = nw; h = nh
      const k = 1 << L, S = new Float32Array(w * h).fill(1)
      if (REG.every(([, , rw, rh]) => rw / k >= 2 && rh / k >= 2)) {
        REG.forEach(([rx, ry, rw, rh], j) => {
          const x0 = rx / k, y0 = ry / k, x1 = (rx + rw) / k, y1 = (ry + rh) / k
          const s = fit(P, w, x0, y0, x1, y1, refReg[j])
          for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) S[y * w + x] = s
        })
      } else S.fill(fit(P, w, 0, 0, w, h, refAll))
      const [mc, mg] = canvas(w, h)
      const img = mg.createImageData(w, h), d = img.data
      for (let i = 0; i < w * h; i++) {
        const a = P[i * 4 + 3]
        if (a > 1e-4) { d[i * 4] = P[i * 4] / a; d[i * 4 + 1] = P[i * 4 + 1] / a; d[i * 4 + 2] = P[i * 4 + 2] / a }
        else d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = 200 // same pale bleed grey as level 0
        d[i * 4 + 3] = Math.min(1, a * S[i]) * 255
      }
      mg.putImageData(img, 0, 0)
      mips.push(mc)
    }
    bloomTex.mipmaps = mips
    bloomTex.generateMipmaps = false
  }
  const { ironMap, ironRough, ironBump } = ironTextures()
  return { brick, brickBump, brickRough, wood, woodRough, woodBump, noise, noise2, lace, decal, bloom: bloomTex, ironMap, ironRough, ironBump }
}

/*
  IRON-MATERIAL (PM t54 final hold): the fireplace insert read as one flat dark grate. Its own world-UV maps (0.35 m
  tile, ~1.4 mm/texel, own seed): near-white albedo mottle (vertex colours keep the authentic stove-black), a
  restrained roughness map (worn-polish satin patches vs dry matte ones, pits a touch rougher) and a sand-cast bump
  (fine pitting + raised grains) so the arch mouldings catch grazing window light instead of reading as flat tone.
*/
function ironTextures() {
  const S = 256
  const [mc, mg] = canvas(S, S), [rc, rg] = canvas(S, S), [hc, hg] = canvas(S, S)
  const f = rng(4021), F = (a: number, b: number) => a + (b - a) * f()
  const g8 = (v: number) => { const c = Math.round(THREE.MathUtils.clamp(v, 0, 1) * 255); return `rgb(${c},${c},${c})` }
  mg.fillStyle = '#f2f2f2'; mg.fillRect(0, 0, S, S)
  rg.fillStyle = g8(0.6); rg.fillRect(0, 0, S, S)
  hg.fillStyle = g8(0.5); hg.fillRect(0, 0, S, S)
  const dot = (c: CanvasRenderingContext2D, x: number, y: number, s: number) => {
    for (const dx of [-S, 0, S]) for (const dy of [-S, 0, S]) { c.beginPath(); c.arc(x + dx, y + dy, s, 0, 6.3); c.fill() }
  }
  // broad mottling: worn stove-polish (smoother, faintly lifted) vs dry matte patches
  for (let i = 0; i < 90; i++) {
    const x = f() * S, y = f() * S, s = F(12, 46), pol = f() < 0.5
    mg.fillStyle = pol ? `rgba(255,255,255,${F(0.04, 0.08)})` : `rgba(190,190,190,${F(0.03, 0.07)})`; dot(mg, x, y, s)
    rg.fillStyle = pol ? `rgba(0,0,0,${F(0.08, 0.14)})` : `rgba(255,255,255,${F(0.06, 0.11)})`; dot(rg, x, y, s)
    hg.fillStyle = `rgba(${pol ? 255 : 0},${pol ? 255 : 0},${pol ? 255 : 0},${F(0.03, 0.06)})`; dot(hg, x, y, s)
  }
  // sand-cast pitting: small dark pits in height, a little rougher and darker in tone
  for (let i = 0; i < 2600; i++) {
    const x = f() * S, y = f() * S, s = F(0.6, 1.8)
    hg.fillStyle = `rgba(0,0,0,${F(0.15, 0.4)})`; dot(hg, x, y, s)
    rg.fillStyle = `rgba(255,255,255,${F(0.05, 0.14)})`; dot(rg, x, y, s)
    mg.fillStyle = `rgba(150,150,150,${F(0.04, 0.1)})`; dot(mg, x, y, s)
  }
  // fine raised grains
  for (let i = 0; i < 1400; i++) {
    const x = f() * S, y = f() * S
    hg.fillStyle = `rgba(255,255,255,${F(0.08, 0.2)})`; dot(hg, x, y, F(0.5, 1.2))
  }
  const ironMap = tex(mc), ironRough = tex(rc, false), ironBump = tex(hc, false)
  for (const t of [ironMap, ironRough, ironBump]) t.repeat.set(1 / 0.35, 1 / 0.35)
  return { ironMap, ironRough, ironBump }
}

/*
  FLOOR-SHEEN (PM t54 first-person QA): the bedroom boards read as uniformly saturated red under one broad blurry
  white reflection. Same tile (0.91 m = 7 boards across x, 3.66 m along z, boards still run along z), now natural
  warm honey-brown aged timber: per-board tone, fine directional grain + soft figure, occasional knots, butt joints.
  A matching roughness map (G) gives each board its own satin sheen with grain-level variation, and a bump map adds
  small arris bevels / board-to-board height steps, so the specular breaks up board by board instead of pooling.
  One seeded layout drives all three canvases; same mesh / draw call, no external files.
*/
function floorTextures() {
  const W = 512, H = 2048, NB = 7, pw = W / NB // ~1.8 mm per texel
  const [wc, wg] = canvas(W, H), [rc, rg] = canvas(W, H), [hc, hg] = canvas(W, H)
  const f = rng(2207), F = (a: number, b: number) => a + (b - a) * f()
  const HONEY = [[178, 124, 70], [190, 136, 80], [166, 113, 63], [174, 127, 83], [184, 129, 73], [160, 112, 68]] as const
  const g8 = (v: number) => { const c = Math.round(THREE.MathUtils.clamp(v, 0, 1) * 255); return `rgb(${c},${c},${c})` }
  wg.fillStyle = 'rgb(52,32,16)'; wg.fillRect(0, 0, W, H)
  rg.fillStyle = g8(0.85); rg.fillRect(0, 0, W, H)
  hg.fillStyle = g8(0.15); hg.fillRect(0, 0, W, H)
  // FLOOR-STAGGER (t51): every column used to be cut at the tile edge, so all 7 boards ended on the same line once per
  // 3.66 m repeat (conspicuous horizontal bands). Each column is now a closed loop of deterministic board lengths that
  // sums to exactly one tile height (seamless wrap, no forced joint at the edge), and its joints are kept clear of
  // the neighbouring columns' joints (x wraps too) so end joints stagger board by board in a random, non-stepped bond.
  const cdist = (a: number, b: number) => { const d = Math.abs(a - b) % H; return Math.min(d, H - d) }
  const layout: number[][] = [] // per column: [start, len] pairs, starts in [0, H)
  for (let k = 0; k < NB; k++) {
    let best: number[] = [], bestScore = -1
    for (let tries = 0; tries < 48; tries++) {
      const p0 = f() * H, joints: number[] = []
      let j = p0
      for (;;) {
        joints.push(j)
        const rem = p0 + H - j
        if (rem <= 1660) break
        j += F(660, Math.min(1660, rem - 660))
      }
      const near = [layout[k - 1], k === NB - 1 ? layout[0] : undefined].filter(Boolean) as number[][]
      const far = [layout[k - 2]].filter(Boolean) as number[][]
      let score = Infinity
      for (const a of joints) {
        for (const c of near) for (let i = 0; i < c.length; i += 2) score = Math.min(score, cdist(a, c[i]))
        for (const c of far) for (let i = 0; i < c.length; i += 2) score = Math.min(score, cdist(a, c[i]) * 2.2)
      }
      if (score > bestScore) { bestScore = score; best = joints.map((v) => v % H) }
      if (score >= 300) break
    }
    const sorted = [...best].sort((a, b) => a - b), cols: number[] = []
    for (let i = 0; i < sorted.length; i++) cols.push(sorted[i], (i + 1 < sorted.length ? sorted[i + 1] : sorted[0] + H) - sorted[i])
    layout.push(cols)
  }
  for (let k = 0; k < NB; k++) {
    const x0 = Math.round(k * pw), x1 = Math.round((k + 1) * pw), bw = x1 - x0
    const col = layout[k]
    for (let bi = 0; bi < col.length; bi += 2) {
     const y0 = col[bi], len = col[bi + 1], seed = Math.floor(f() * 2147483647)
     // boards crossing the tile edge are drawn again one tile up so the wrap is seamless (same per-board stream)
     for (const off of y0 + len > H ? [0, -H] : [0]) {
      const q = rng(seed), F = (a: number, b: number) => a + (b - a) * q(), f = q
      const y = y0 + off
      const base = HONEY[Math.floor(f() * HONEY.length)], l = F(0.88, 1.08)
      const rough = F(0.5, 0.7), lift = F(0.72, 0.84) // per-board sheen + slight height step (cupping / wear)
      const ya = Math.max(y, 0), yb = Math.min(y + len, H)
      // board body (a gentle along-board tone drift so long boards aren't flat)
      const lg = wg.createLinearGradient(0, y, 0, y + len), d = F(-0.05, 0.05) // full board span: wrapped halves match
      lg.addColorStop(0, `rgb(${Math.round(base[0] * l * (1 - d))},${Math.round(base[1] * l * (1 - d))},${Math.round(base[2] * l * (1 - d))})`)
      lg.addColorStop(1, `rgb(${Math.round(base[0] * l * (1 + d))},${Math.round(base[1] * l * (1 + d))},${Math.round(base[2] * l * (1 + d))})`)
      wg.fillStyle = lg; wg.fillRect(x0, ya, bw, yb - ya)
      rg.fillStyle = g8(rough); rg.fillRect(x0, ya, bw, yb - ya)
      hg.fillStyle = g8(lift); hg.fillRect(x0, ya, bw, yb - ya)
      // soft figure bands (colour only)
      for (let b = 0; b < 4; b++) {
        const gx = x0 + F(6, bw - 6), w1 = F(-8, 8), w2 = F(-8, 8)
        wg.strokeStyle = f() < 0.6 ? `rgba(120,72,32,${F(0.04, 0.09)})` : `rgba(226,178,116,${F(0.04, 0.08)})`
        wg.lineWidth = F(3, 8)
        wg.beginPath(); wg.moveTo(gx, y); wg.bezierCurveTo(gx + w1, y + len * 0.35, gx + w2, y + len * 0.7, gx + F(-4, 4), y + len); wg.stroke()
      }
      // fine directional grain, echoed in roughness (dark lines a touch rougher) and height
      for (let g = 0; g < 110; g++) {
        const gx = x0 + 2 + f() * (bw - 4), dark = f() < 0.62, a = F(0.04, 0.15), lw = F(0.4, 1.4)
        const w1 = (f() - 0.5) * 5, w2 = (f() - 0.5) * 5, w3 = (f() - 0.5) * 3
        const path = (c: CanvasRenderingContext2D) => { c.lineWidth = lw; c.beginPath(); c.moveTo(gx, y); c.bezierCurveTo(gx + w1, y + len * 0.33, gx + w2, y + len * 0.66, gx + w3, y + len); c.stroke() }
        wg.strokeStyle = dark ? `rgba(92,54,24,${a})` : `rgba(234,192,132,${a * 0.8})`; path(wg)
        rg.strokeStyle = dark ? `rgba(255,255,255,${a * 0.9})` : `rgba(0,0,0,${a * 0.6})`; path(rg)
        hg.strokeStyle = dark ? `rgba(0,0,0,${a * 0.6})` : `rgba(255,255,255,${a * 0.35})`; path(hg)
      }
      // occasional small knot
      if (f() < 0.3) {
        const kx = x0 + F(10, bw - 10), ky = y + F(0.1, 0.9) * len, rx = F(2, 4), ry = F(6, 12)
        wg.fillStyle = 'rgba(78,44,18,0.5)'; wg.beginPath(); wg.ellipse(kx, ky, rx, ry, 0, 0, 6.3); wg.fill()
        wg.strokeStyle = 'rgba(96,58,26,0.22)'; wg.lineWidth = 1.2; wg.beginPath(); wg.ellipse(kx, ky, rx * 2.2, ry * 2.4, 0, 0, 6.3); wg.stroke()
        rg.fillStyle = g8(0.82); rg.beginPath(); rg.ellipse(kx, ky, rx, ry, 0, 0, 6.3); rg.fill()
      }
      // bevelled long edges: lit arris on one side, shaded bevel on the other; edges ease down + read rougher
      for (let i = 0; i < 4; i++) {
        const t = 1 - i / 4
        wg.fillStyle = `rgba(255,226,178,${0.16 * t})`; wg.fillRect(x0 + i, ya, 1, yb - ya)
        wg.fillStyle = `rgba(48,26,10,${0.32 * t})`; wg.fillRect(x1 - 1 - i, ya, 1, yb - ya)
        rg.fillStyle = g8(0.8 - 0.06 * i); rg.fillRect(x0 + i, ya, 1, yb - ya); rg.fillRect(x1 - 1 - i, ya, 1, yb - ya)
        hg.fillStyle = g8(lift * (0.3 + 0.175 * i)); hg.fillRect(x0 + i, ya, 1, yb - ya); hg.fillRect(x1 - 1 - i, ya, 1, yb - ya)
      }
      // butt joint with eased ends
      if (y >= 0) {
        for (let i = 0; i < 3; i++) {
          const t = 1 - i / 3
          wg.fillStyle = `rgba(36,20,8,${0.85 * t})`; wg.fillRect(x0, y + i, bw, 1)
          hg.fillStyle = g8(lift * (0.25 + 0.25 * i)); hg.fillRect(x0, y + i, bw, 1)
          rg.fillStyle = g8(0.82); rg.fillRect(x0, y + i, bw, 1)
        }
      }
     }
    }
    // dark gap between boards
    wg.fillStyle = 'rgba(30,17,7,0.9)'; wg.fillRect(x0, 0, 1.5, H)
    hg.fillStyle = g8(0.1); hg.fillRect(x0, 0, 1.5, H)
  }
  const wood = tex(wc), woodRough = tex(rc, false), woodBump = tex(hc, false)
  for (const t of [wood, woodRough, woodBump]) t.repeat.set(1 / 0.91, 1 / 3.66)
  return { wood, woodRough, woodBump }
}

// ---------------- merged-geometry bag ----------------
type Tpl = { p: ArrayLike<number>; n: ArrayLike<number>; uv: ArrayLike<number>; count: number }
const toTpl = (g: THREE.BufferGeometry): Tpl => {
  const q = g.index ? g.toNonIndexed() : g
  return { p: q.attributes.position.array, n: q.attributes.normal.array, uv: q.attributes.uv.array, count: q.attributes.position.count }
}
/** ROOF-RELIEF: corrugated sheet template. x across [-w/2, w/2] with a sine profile (valleys at both edges, smooth
 *  analytic normals so the ribs shade softly instead of aliasing as hard box edges), z along [-0.5, 0.5], profile
 *  rising +y from 0 (valley) to `a` (crest). Single-sided, faces +y. */
const corrSheet = (w: number, pitch: number, a: number, segs: number): Tpl => {
  const n = Math.round(w / pitch) * segs, p: number[] = [], nn: number[] = []
  const at = (i: number) => {
    const x = -w / 2 + (w * i) / n, ph = (2 * Math.PI * (x + w / 2)) / pitch
    const d = a * 0.5 * ((2 * Math.PI) / pitch) * Math.sin(ph), l = Math.hypot(d, 1)
    return [x, a * 0.5 * (1 - Math.cos(ph)), -d / l, 1 / l] as const
  }
  for (let i = 0; i < n; i++) {
    const a0 = at(i), a1 = at(i + 1)
    for (const [q, z] of [[a0, -0.5], [a0, 0.5], [a1, 0.5], [a0, -0.5], [a1, 0.5], [a1, -0.5]] as const) { p.push(q[0], q[1], z); nn.push(q[2], q[3], 0) }
  }
  return { p, n: nn, uv: new Array((p.length / 3) * 2).fill(0), count: p.length / 3 }
}
const _v = new THREE.Vector3(), _n = new THREE.Vector3(), _nm = new THREE.Matrix3(), _c = new THREE.Color()

class Bag {
  p: number[] = []; n: number[] = []; u: number[] = []; c: number[] = []
  constructor(public world = true, public alpha = false) {}
  add(t: Tpl, m: THREE.Matrix4, col: THREE.ColorRepresentation, a = 1, uvr?: readonly number[]) {
    _c.set(col)
    _nm.getNormalMatrix(m)
    for (let i = 0; i < t.count; i++) {
      _v.set(t.p[i * 3], t.p[i * 3 + 1], t.p[i * 3 + 2]).applyMatrix4(m)
      _n.set(t.n[i * 3], t.n[i * 3 + 1], t.n[i * 3 + 2]).applyMatrix3(_nm).normalize()
      this.p.push(_v.x, _v.y, _v.z)
      this.n.push(_n.x, _n.y, _n.z)
      if (this.world) {
        const ax = Math.abs(_n.x), ay = Math.abs(_n.y), az = Math.abs(_n.z)
        if (ax >= ay && ax >= az) this.u.push(_v.z, _v.y)
        else if (ay >= az) this.u.push(_v.x, _v.z)
        else this.u.push(_v.x, _v.y)
      } else {
        const uu = t.uv[i * 2], vv = t.uv[i * 2 + 1]
        if (uvr) this.u.push(uvr[0] + uu * uvr[2], uvr[1] + vv * uvr[3])
        else this.u.push(uu, vv)
      }
      if (this.alpha) this.c.push(_c.r, _c.g, _c.b, a)
      else this.c.push(_c.r, _c.g, _c.b)
    }
  }
  /** `color`: optional prebuilt colour attribute (BAG-UPLOAD); omitted -> float copy of `c` */
  geo(color?: THREE.BufferAttribute) {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3))
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3))
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.u, 2))
    g.setAttribute('color', color ?? new THREE.Float32BufferAttribute(this.c, this.alpha ? 4 : 3))
    g.computeBoundingSphere()
    return g
  }
}

type V3 = [number, number, number]
const V = (a: V3) => new THREE.Vector3(a[0], a[1], a[2])
/** atlas rect (px) -> uv rect [u0,v0,su,sv] on a WxH canvas (flipY) */
const rect = (x: number, y: number, w: number, h: number, W: number, H: number) => [x / W, 1 - (y + h) / H, w / W, h / H] as const

// ---------------- scene construction ----------------
function build() {
  const T = {
    box: toTpl(new THREE.BoxGeometry(1, 1, 1)),
    cyl: toTpl(new THREE.CylinderGeometry(0.5, 0.5, 1, 12, 1)),
    cyl6: toTpl(new THREE.CylinderGeometry(0.5, 0.5, 1, 6, 1)),
    cone: toTpl(new THREE.ConeGeometry(0.5, 1, 8, 1)),
    ico: toTpl(new THREE.IcosahedronGeometry(0.5, 0)),
    sph: toTpl(new THREE.SphereGeometry(0.5, 12, 8)),
    plane: toTpl(new THREE.PlaneGeometry(1, 1)),
    torus: toTpl(new THREE.TorusGeometry(0.5, 0.045, 6, 28)),
    // PENDANT-SHADE: open spun shade (no base cap), its smooth-falloff interior and a thin rolled-lip bead
    shade: toTpl(new THREE.CylinderGeometry(0.1, 0.5, 1, 28, 1, true)),
    shadeIn: toTpl(new THREE.CylinderGeometry(0.1, 0.5, 1, 28, 6, true)),
    lip: toTpl(new THREE.TorusGeometry(0.5, 0.02, 6, 32)),
  }
  /** PENDANT-SHADE: same surface seen from inside (reversed winding, inward normals) */
  const inward = (t: Tpl): Tpl => {
    const p: number[] = [], n: number[] = [], uv: number[] = []
    for (let i = 0; i < t.count; i += 3) for (const k of [0, 2, 1]) {
      const j = i + k
      p.push(t.p[j * 3], t.p[j * 3 + 1], t.p[j * 3 + 2])
      n.push(-t.n[j * 3], -t.n[j * 3 + 1], -t.n[j * 3 + 2])
      uv.push(t.uv[j * 2], t.uv[j * 2 + 1])
    }
    return { p, n, uv, count: t.count }
  }
  const bags = {
    brick: new Bag(), plain: new Bag(), wood: new Bag(), metal: new Bag(), ground: new Bag(),
    foliage: new Bag(), glass: new Bag(), glow: new Bag(),
    lace: new Bag(false), decal: new Bag(false, true), roof: new Bag(),
    bloom: new class extends Bag { // owner 12/24: twice the jacaranda foliage: every card gets a jittered, re-oriented twin
      add(t: Tpl, m: THREE.Matrix4, col: THREE.ColorRepresentation, a = 1, uvr?: readonly number[]) {
        super.add(t, m, col, a, uvr)
        if (m.elements[13] < 2.4) return // owner 12/24: indoor plants and low hedges keep single leaves (the twins made the desk plant look doubled)
        const e = m.elements, s = Math.hypot(e[0], e[1], e[2]), h = Math.sin(e[12] * 12.9898 + e[13] * 78.233 + e[14] * 37.719) * 43758.5453, f = h - Math.floor(h)
        for (const q of [0]) { // owner 12/24: twice again: two jittered twins per card
          const g = (f * (7 + q * 5)) % 1
          const j = new THREE.Matrix4().makeTranslation((g - .5) * s * .8, (((g * 7) % 1) - .5) * s * .55, (((g * 13) % 1) - .5) * s * .8)
          super.add(t, j.multiply(m).multiply(new THREE.Matrix4().makeRotationY(1.1 + q + g * 2)), col, a, uvr)
        }
      }
    }(false), // LEAF-DETAIL: alpha-tested panicle / compound-leaf cards (one extra draw call)
    glaze: new Bag(), // WINDOW-GLAZING: closed terrace window panes with angle-dependent sky / jacaranda reflections (one extra draw call)
    iron: new Bag(), // IRON-MATERIAL: bedroom fireplace cast-iron insert (one extra draw call)
  }
  const { brick, plain, wood, metal, ground, foliage, glass, glow, lace, decal, roof, glaze } = bags
  const r = rng(1149)
  const R = (a: number, b: number) => a + (b - a) * r()
  const pick = <U,>(a: readonly U[]) => a[Math.floor(r() * a.length)]

  const A = (bag: Bag, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, col: THREE.ColorRepresentation) =>
    bag.add(T.box, xf((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, Math.abs(x1 - x0), Math.abs(y1 - y0), Math.abs(z1 - z0)), col)
  const Bx = (bag: Bag, x: number, y: number, z: number, sx: number, sy: number, sz: number, col: THREE.ColorRepresentation, yaw = 0, rx = 0, rz = 0) =>
    bag.add(T.box, xf(x, y, z, sx, sy, sz, yaw, rx, rz), col)
  const Cy = (bag: Bag, x: number, y: number, z: number, rad: number, h: number, col: THREE.ColorRepresentation, t = T.cyl) =>
    bag.add(t, xf(x, y, z, rad * 2, h, rad * 2), col)
  const Sg = (bag: Bag, a: V3, b: V3, rad: number, col: THREE.ColorRepresentation, t = T.cyl6) => bag.add(t, seg(V(a), V(b), rad * 2), col)
  const Sp = (bag: Bag, x: number, y: number, z: number, sx: number, sy: number, sz: number, col: THREE.ColorRepresentation, t = T.ico, yaw = 0) =>
    bag.add(t, xf(x, y, z, sx, sy, sz, yaw), col)
  /** local-frame helper (furniture, cars, bike): place a template relative to a parent transform */
  const L = (M: THREE.Matrix4) => ({
    box: (bag: Bag, x: number, y: number, z: number, sx: number, sy: number, sz: number, col: THREE.ColorRepresentation, yaw = 0, rx = 0, rz = 0) =>
      bag.add(T.box, M.clone().multiply(xf(x, y, z, sx, sy, sz, yaw, rx, rz)), col),
    t: (bag: Bag, t: Tpl, x: number, y: number, z: number, sx: number, sy: number, sz: number, col: THREE.ColorRepresentation, yaw = 0, rx = 0, rz = 0) =>
      bag.add(t, M.clone().multiply(xf(x, y, z, sx, sy, sz, yaw, rx, rz)), col),
    seg: (bag: Bag, a: V3, b: V3, rad: number, col: THREE.ColorRepresentation) => bag.add(T.cyl6, M.clone().multiply(seg(V(a), V(b), rad * 2)), col),
  })
  // decals: flat blob on a horizontal surface / soft line strip
  const BLOB = rect(0, 0, 128, 128, 256, 128), LINE = rect(136, 0, 112, 128, 256, 128)
  // Euler XYZ applies rz first, then lays the plane flat with rx: rz = rotation about world Y on the ground
  const blob = (x: number, y: number, z: number, sx: number, sz: number, a = 0.55, yaw = 0) =>
    decal.add(T.plane, xf(x, y, z, sx, sz, 1, 0, -Math.PI / 2, yaw), '#000000', a, BLOB)
  /** soft dark line on the floor, peak along the long axis centre */
  const aoFloor = (x0: number, x1: number, z0: number, z1: number, y: number, a = 0.5) => {
    const alongX = Math.abs(x1 - x0) > Math.abs(z1 - z0)
    if (alongX) decal.add(T.plane, xf((x0 + x1) / 2, y, (z0 + z1) / 2, Math.abs(x1 - x0), Math.abs(z1 - z0), 1, 0, -Math.PI / 2), '#000000', a, LINE)
    else decal.add(T.plane, xf((x0 + x1) / 2, y, (z0 + z1) / 2, Math.abs(z1 - z0), Math.abs(x1 - x0), 1, 0, -Math.PI / 2, Math.PI / 2), '#000000', a, LINE)
  }
  /** vertical soft line on a wall plane: facing +z (yaw 0) / +x (yaw pi/2) etc; u along width, line peak along height centre */
  const aoWall = (x: number, y: number, z: number, w: number, h: number, yaw: number, a = 0.4, vertical = false) =>
    decal.add(T.plane, xf(x, y, z, vertical ? h : w, vertical ? w : h, 1, yaw, 0, vertical ? Math.PI / 2 : 0), '#000000', a, LINE)
  /** BALCONY-DEPTH: bake soft shading into the vertex colours `plain` received from vertex `from` on (no new draws) */
  const shadePlain = (from: number, f: (x: number, y: number, z: number, nx: number, ny: number, nz: number) => number) => {
    const P = plain.p, N = plain.n, C = plain.c
    for (let i = from; i < P.length / 3; i++) {
      const k = f(P[i * 3], P[i * 3 + 1], P[i * 3 + 2], N[i * 3], N[i * 3 + 1], N[i * 3 + 2])
      C[i * 3] *= k; C[i * 3 + 1] *= k; C[i * 3 + 2] *= k
    }
  }

  // FX52-BARK-TONE (t47 balcony approach): the jacaranda trunks flanking the balcony (right courtyard tree's three
  // stems, the left tree's twin stems, the neighbours' garden trees) still read as pale, featureless tubes - their
  // stems were 7-9 sided cylinders with one height segment, so the baked bark tones had no vertices to live on. The
  // stems now use finer templates and `fx52Ridge` sculpts interlacing longitudinal bark ridges into them: crests
  // lifted / furrows sunk along the stem's own radial direction, normals tilted to match so the key light models the
  // relief, furrows baked darker + warmer and crests a touch lighter, with soft scaly plate bands breaking the
  // ridges up the stem (overall a little deeper than the old flat grey). `fx52Limb` adds branching tonal variation:
  // thick scaffold wood deeper and browner, slender young wood lighter and greyer, each limb shaded darker where it
  // leaves its fork, with a small deterministic per-limb tint. Position / angle functions only (no RNG draws, every
  // seeded layout unchanged), `plain` vertices from `from` on only, existing bag (no new draws, no timing touched).
  const fx52Ridge = (from: number, a: THREE.Vector3, b: THREE.Vector3, ph: number, amp = 1) => {
    const P = plain.p, N = plain.n, C = plain.c, ss = THREE.MathUtils.smoothstep
    const u = b.clone().sub(a), L0 = u.length()
    if (L0 < 1e-4) return
    u.divideScalar(L0)
    // angular frame from the world x axis, height from world y: ridges run on continuously across stacked pieces
    const e1 = new THREE.Vector3(1, 0, 0).addScaledVector(u, -u.x)
    if (e1.lengthSq() < 1e-6) return
    e1.normalize()
    const e2 = new THREE.Vector3().crossVectors(u, e1)
    const prof = (th: number, h: number) =>
      0.5 * Math.sin(5 * th + ph + 0.9 * Math.sin(h * 1.3 + ph)) + 0.35 * Math.sin(8 * th - 1.7 * ph + h * 0.8 + 1.1 * Math.sin(h * 2.1 + ph)) + 0.15 * Math.sin(2 * th + 2.3 * ph - h * 0.35)
    /** relative radial offset: crest lifted, furrow sunk */
    const dep = (w: number) => 0.06 * ss(w, 0.1, 0.75) - 0.085 * ss(-w, 0.1, 0.75)
    for (let i = from; i < P.length / 3; i++) {
      const nx = N[i * 3], ny = N[i * 3 + 1], nz = N[i * 3 + 2]
      if (Math.abs(nx * u.x + ny * u.y + nz * u.z) > 0.6) continue // end caps (buried in the ground / collars)
      const dx = P[i * 3] - a.x, dy = P[i * 3 + 1] - a.y, dz = P[i * 3 + 2] - a.z
      const s = dx * u.x + dy * u.y + dz * u.z
      const rx = dx - u.x * s, ry = dy - u.y * s, rz = dz - u.z * s, R = Math.hypot(rx, ry, rz)
      if (R < 1e-4) continue
      const ox = rx / R, oy = ry / R, oz = rz / R
      const th = Math.atan2(ox * e2.x + oy * e2.y + oz * e2.z, ox * e1.x + oy * e1.y + oz * e1.z), h = P[i * 3 + 1]
      const w = prof(th, h), crest = ss(w, 0.1, 0.75), furrow = ss(-w, 0.1, 0.75)
      const d = R * amp * dep(w)
      P[i * 3] += ox * d; P[i * 3 + 1] += oy * d; P[i * 3 + 2] += oz * d
      // tilt the normal against the ridge slope (dR/dth / R) along the tangent u x r
      const sl = 0.7 * THREE.MathUtils.clamp((amp * (dep(prof(th + 0.04, h)) - dep(prof(th - 0.04, h)))) / 0.08, -0.8, 0.8)
      const tx = u.y * oz - u.z * oy, ty = u.z * ox - u.x * oz, tz = u.x * oy - u.y * ox
      const mx = nx - sl * tx, my = ny - sl * ty, mz = nz - sl * tz, ml = Math.hypot(mx, my, mz) || 1
      N[i * 3] = mx / ml; N[i * 3 + 1] = my / ml; N[i * 3 + 2] = mz / ml
      const plate = 0.5 + 0.5 * Math.sin(h * 4.3 + 2.2 * Math.sin(th * 2 + ph)) // scaly plate bands up the stem
      const f = (0.9 + 0.1 * crest - 0.2 * furrow) * (0.95 + 0.09 * plate)
      C[i * 3] *= f * (1 + 0.05 * furrow)
      C[i * 3 + 1] *= f
      C[i * 3 + 2] *= f * (1 - 0.09 * furrow - 0.03 * (1 - plate))
    }
  }
  /** FX52-BARK-TONE: tone a limb just added to `plain` by its order (radius vs the tree's scaffold radius `ref`),
   *  darker toward its fork end `a`, plus a small per-limb tint from an endpoint hash */
  const fx52Limb = (from: number, a: THREE.Vector3, b: THREE.Vector3, rad: number, ref: number) => {
    const P = plain.p, C = plain.c, ss = THREE.MathUtils.smoothstep
    const ux = b.x - a.x, uy = b.y - a.y, uz = b.z - a.z, L2 = ux * ux + uy * uy + uz * uz
    if (L2 < 1e-8) return
    const hv = Math.sin(a.x * 12.9898 + b.y * 78.233 + a.z * 37.719 + b.x * 4.581) * 43758.5453, h1 = hv - Math.floor(hv)
    const order = ss(rad, ref * 0.12, ref) // 0 slender young wood -> 1 scaffold
    const base = (1 - 0.15 * order) * (0.94 + 0.1 * h1), warm = 0.65 * order + 0.35 * h1
    for (let i = from; i < P.length / 3; i++) {
      const t = THREE.MathUtils.clamp(((P[i * 3] - a.x) * ux + (P[i * 3 + 1] - a.y) * uy + (P[i * 3 + 2] - a.z) * uz) / L2, 0, 1)
      const f = base * (0.85 + 0.15 * ss(t, 0, 0.5))
      C[i * 3] *= f * (1 + 0.05 * warm)
      C[i * 3 + 1] *= f
      C[i * 3 + 2] *= f * (1 - 0.08 * warm)
    }
  }

  /** box wall with rectangular holes, holes [x0,x1,y0,y1] */
  const wallHoles = (bag: Bag, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, holes: number[][], col: THREE.ColorRepresentation) => {
    const xs = [...new Set([x0, x1, ...holes.flatMap((h) => [h[0], h[1]])].filter((v) => v >= x0 && v <= x1))].sort((a, b) => a - b)
    const ys = [...new Set([y0, y1, ...holes.flatMap((h) => [h[2], h[3]])].filter((v) => v >= y0 && v <= y1))].sort((a, b) => a - b)
    for (let j = 0; j < ys.length - 1; j++) {
      // merge horizontal runs of solid cells
      let run = -1
      for (let i = 0; i <= xs.length - 1; i++) {
        const solid = i < xs.length - 1 && !holes.some((h) => (xs[i] + xs[i + 1]) / 2 > h[0] && (xs[i] + xs[i + 1]) / 2 < h[1] && (ys[j] + ys[j + 1]) / 2 > h[2] && (ys[j] + ys[j + 1]) / 2 < h[3])
        if (solid && run < 0) run = i
        if (!solid && run >= 0) { A(bag, xs[run], xs[i], ys[j], ys[j + 1], z0, z1, col); run = -1 }
      }
    }
  }

  // ========== GROUND & STREETS ==========
  const ASPH = '#3b3c3e', CONC = '#b1ada3', GRASS = '#5d6e37', KERB = '#c3bfb4'
  A(ground, -75, 75, -0.4, -0.02, -510, -600, '#4f5b31')
  A(ground, -75, 75, -0.2, 0.0, -536, -545.4, ASPH) // the lane (KERB-DRAIN: stops at the house-side gutter edge)
  A(ground, -4.6, 4.6, -0.2, 0.0, -510, -536, ASPH) // approach street
  for (let x = -73; x < 73; x += 6) if (Math.abs(x + 1.5) > 6) A(plain, x, x + 3, 0, 0.012, -540.95, -541.05, '#e4e2da') // centre dashes
  for (let z = -512; z > -534; z -= 6) A(plain, -0.06, 0.06, 0, 0.012, z, z - 3, '#e4e2da')
  // give way line
  // JUNCTION-WEAR (t43): the give-way dashes were crisp, bright boxes against the worn lane. Same dash layout
  // (x -4.2 .. 0, 0.5 m on / 0.4 m off, z -535.3 .. -535.6), now each a flat subdivided sheet lying on the asphalt
  // (y .006, inside the old box's 12 mm, no side faces) in the `ground` bag so its tone can feather into the exact
  // road colour: per-dash paint survival, low-frequency scuffing, slightly heavier loss in the two wheel tracks, and
  // an eroded, nibbled rim that blends toward the asphalt. Interior cover is kept high so each dash still reads as a
  // lane marking. Own seed (no `r` draws), existing bag only (no new draws), clear of the asphalt patches (z <= -537).
  {
    const wr = rng(30517), W = (a: number, b: number) => a + (b - a) * wr()
    const PAINT = new THREE.Color('#e4e2da'), lane = new THREE.Color(ASPH), I4 = new THREE.Matrix4()
    const NU = 10, NV = 4, PY = 0.006, Z0 = -535.3, Z1 = -535.6
    for (let x = -4.2; x < 0; x += 0.9) {
      const fade = W(0.76, 0.94), ph = W(0, 6.28), ph2 = W(0, 6.28)
      const vx: number[] = [], vz: number[] = [], vc: number[] = []
      for (let j = 0; j <= NV; j++) for (let i = 0; i <= NU; i++) {
        const u = i / NU, v = j / NV, eu = i === 0 || i === NU, ev = j === 0 || j === NV
        let px = x + u * 0.5, pz = Z0 + v * (Z1 - Z0)
        const nib = W(0, 0.028) + (eu && ev ? 0.02 : 0), chip = W(0, 1)
        if (i === 0) px += nib; else if (i === NU) px -= nib
        if (j === 0) pz -= nib * 0.8; else if (j === NV) pz += nib * 0.8
        const scuff = 0.5 + 0.5 * Math.sin(px * 7.3 + ph) * Math.sin(pz * 23.1 + px * 2.9 + ph2)
        const track = Math.exp(-(((px + 1.05) / 0.32) ** 2)) + Math.exp(-(((px + 2.85) / 0.32) ** 2))
        let c = fade * (1 - 0.16 * scuff - 0.14 * track) - 0.06 * chip
        if (eu || ev) c = c * W(0.3, 0.68) // eroded rim feathers toward the asphalt
        vx.push(px); vz.push(pz); vc.push(THREE.MathUtils.clamp(c, eu || ev ? 0.12 : 0.5, 1))
      }
      const p: number[] = [], n: number[] = [], wt: number[] = []
      const k = (i: number, j: number) => j * (NU + 1) + i
      const tri = (a: number, b: number, c: number) => { for (const q of [a, b, c]) { p.push(vx[q], PY, vz[q]); n.push(0, 1, 0); wt.push(vc[q]) } }
      for (let j = 0; j < NV; j++) for (let i = 0; i < NU; i++) {
        tri(k(i, j), k(i + 1, j), k(i, j + 1))
        tri(k(i + 1, j), k(i + 1, j + 1), k(i, j + 1))
      }
      const v0 = ground.p.length / 3
      ground.add({ p, n, uv: new Array((p.length / 3) * 2).fill(0), count: p.length / 3 }, I4, '#ffffff')
      const C = ground.c
      for (let q = 0; q < wt.length; q++) {
        const o = (v0 + q) * 3, w = wt[q]
        C[o] = lane.r + (PAINT.r - lane.r) * w; C[o + 1] = lane.g + (PAINT.g - lane.g) * w; C[o + 2] = lane.b + (PAINT.b - lane.b) * w
      }
    }
  }
  // asphalt patches / tyre wear
  // ASPHALT-PATCH: the 26 axis-aligned resurfacing boxes read geometric and overlapped (coplanar tops -> flicker).
  // Each patch now takes exactly its old `r` draws (same order: x, z, length, depth, tone) and becomes a flat,
  // irregular outline at y .004 (harmonic-wobbled ellipse, slight yaw) whose tone feathers into the lane asphalt via
  // vertex colours (core = patch tone, rim = lane ASPH). Shape / tone jitter runs on its own stream `pr`; footprints
  // are kept inside the lane (clear of the gutter) and never overlap each other (shrunk, else dropped), so no two
  // surfaces share a plane. Existing `ground` bag only (no new draw calls).
  {
    const pr = rng(88211), P = (a: number, b: number) => a + (b - a) * pr()
    const NS = 16, RINGS = [0.55, 0.85, 1] as const, FEATHER = [1, 0.72, 0.2] as const
    const LZ0 = -545.3, LZ1 = -536.25, GAP = 0.12, PY = 0.004
    const lane = new THREE.Color(ASPH), core = new THREE.Color(), I4 = new THREE.Matrix4()
    const placed: [number, number, number, number][] = [] // x0, x1, z0, z1 footprints
    for (let i = 0; i < 26; i++) {
      const cx = R(-60, 60), cz = R(-537, -545), sx = R(1, 5), sz = R(0.4, 1.4), tone = pick(['#333436', '#434446', '#2f3032'])
      // own-stream shape: gentle yaw (less on long strips), low-order outline wobble + per-vertex nibble
      const yaw = P(-0.25, 0.25) / Math.max(1, sx / 2), cy = Math.cos(yaw), syw = Math.sin(yaw)
      const hk = [[2, P(0.04, 0.1), P(0, 6.28)], [3, P(0.03, 0.08), P(0, 6.28)], [5, P(0.01, 0.04), P(0, 6.28)]] as const
      const rr: number[] = [], th: number[] = []
      for (let j = 0; j < NS; j++) {
        const t = ((j + P(-0.25, 0.25)) / NS) * Math.PI * 2
        th.push(t)
        rr.push(1 + hk.reduce((s, [k, a, ph]) => s + a * Math.sin(k * t + ph), 0) + P(-0.04, 0.04))
      }
      core.set(tone).multiplyScalar(P(0.97, 1.03))
      const mott = Array.from({ length: NS }, () => P(0.88, 1))
      const pt = (sc: number, ring: number, j: number): [number, number] => {
        const q = 1 + (rr[j] - 1) * (0.5 + 0.5 * ring), u = (sx / 2) * sc * q * Math.cos(th[j]), w = (sz / 2) * sc * q * Math.sin(th[j])
        return [cx + cy * u - syw * w, cz + syw * u + cy * w]
      }
      // fit: shrink until inside the lane and clear of earlier patches, else drop (draws already taken)
      let fit = 0
      for (const sc of [1, 0.82, 0.66, 0.52]) {
        let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity
        for (let j = 0; j < NS; j++) { const [x, z] = pt(sc, 1, j); x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z) }
        if (z0 < LZ0 || z1 > LZ1) continue
        if (placed.some((b) => x0 < b[1] + GAP && x1 > b[0] - GAP && z0 < b[3] + GAP && z1 > b[2] - GAP)) continue
        placed.push([x0, x1, z0, z1]); fit = sc; break
      }
      if (!fit) continue
      // fan (centre + 3 concentric rings), wound to face +y
      const vp: [number, number][] = [[cx, cz]], vw: number[] = [1]
      RINGS.forEach((s, ri) => { for (let j = 0; j < NS; j++) { vp.push(pt(s * fit, ri / (RINGS.length - 1), j)); vw.push(FEATHER[ri] * (ri < 2 ? mott[j] : 1)) } })
      const p: number[] = [], n: number[] = [], wt: number[] = []
      const tri = (a: number, b: number, c: number) => { for (const k of [a, b, c]) { p.push(vp[k][0], PY, vp[k][1]); n.push(0, 1, 0); wt.push(vw[k]) } }
      const ix = (ri: number, j: number) => 1 + ri * NS + (j % NS)
      for (let j = 0; j < NS; j++) {
        tri(0, ix(0, j + 1), ix(0, j))
        for (let ri = 0; ri < RINGS.length - 1; ri++) {
          tri(ix(ri, j), ix(ri, j + 1), ix(ri + 1, j + 1))
          tri(ix(ri, j), ix(ri + 1, j + 1), ix(ri + 1, j))
        }
      }
      const v0 = ground.p.length / 3
      ground.add({ p, n, uv: new Array((p.length / 3) * 2).fill(0), count: p.length / 3 }, I4, '#ffffff')
      const C = ground.c
      for (let k = 0; k < wt.length; k++) {
        const o = (v0 + k) * 3, w = wt[k]
        C[o] = lane.r + (core.r - lane.r) * w; C[o + 1] = lane.g + (core.g - lane.g) * w; C[o + 2] = lane.b + (core.b - lane.b) * w
      }
    }
  }
  // kerbs + gutters
  // KERB-DRAIN: the house-side kerb + gutter (z -545.4 .. -546.15) read as one unbroken flat strip for 150 m. Near the
  // flight line (|x| <= 15) both are now cut into 3 m bays by recessed contraction joints (filler set 6 mm back from the
  // kerb face / top and 6 mm below the gutter top, overlapping into the pieces either side so no faces are coplanar),
  // and three recessed slotted stormwater pits (>= 10 m apart, all within ~14 m of x 0 so the ~5 cm bar pitch stays
  // above pixel size; far runs stay single plain boxes) sit against the kerb: cast-iron frame 7 mm below the gutter
  // top, cycle-safe bars across the flow 2 mm lower again, a near-black pit floor seen through the slots (5 mm over the
  // ground slab), and a precast kerb-inlet unit (lintel over a dark throat). The lane asphalt now stops at the gutter
  // edge so it can't show through the pits. Existing `ground` / `decal` bags only (no new draws), no `r` draws.
  {
    const GZ0 = -545.4, GZ1 = -545.85, KZ1 = -546.15, GUT = '#6f6e6a'
    const PITS = [-13.2, -2.4, 10.8], GH = 0.45 // pit centres (x) / half length along the kerb
    const JOINTS: number[] = []
    for (let j = -15; j <= 15.001; j += 3) if (PITS.every((p) => Math.abs(j - p) > GH + 0.4)) JOINTS.push(j)
    /** solid runs of [-75, 75] minus disjoint cut intervals */
    const runs = (cuts: [number, number][]) => {
      const out: [number, number][] = []
      let a = -75
      for (const [c0, c1] of [...cuts].sort((p, q) => p[0] - q[0])) { if (c0 > a) out.push([a, c0]); a = Math.max(a, c1) }
      if (a < 75) out.push([a, 75])
      return out
    }
    const holes = PITS.map((p) => [p - GH, p + GH] as [number, number])
    for (const [a, b] of runs([...JOINTS.map((j) => [j - 0.006, j + 0.006] as [number, number]), ...holes])) A(ground, a, b, -0.03, 0.005, GZ0, GZ1, GUT)
    for (const j of JOINTS) A(ground, j - 0.009, j + 0.009, -0.025, -0.001, GZ0, GZ1 - 0.01, '#55544f') // gutter joint filler
    for (const [a, b] of runs([...JOINTS.map((j) => [j - 0.008, j + 0.008] as [number, number]), ...holes])) A(ground, a, b, -0.05, 0.15, GZ1, KZ1, KERB)
    for (const j of JOINTS) A(ground, j - 0.011, j + 0.011, -0.05, 0.144, GZ1 - 0.006, KZ1 + 0.006, '#8f8b82') // kerb joint filler
    const vPit = ground.p.length / 3
    for (const p of PITS) {
      const x0 = p - GH, x1 = p + GH, FR = 0.045, IR = '#3b3a37', ZR = -545.45, ZK = GZ1 - 0.002 // frame road / kerb edges
      A(ground, x0, x1, -0.03, 0.005, GZ0, ZR, GUT) // gutter lip left on the road side of the pit
      A(ground, x0, x1, -0.025, -0.015, ZR, ZK, '#151413') // pit floor
      // frame: outer edges 3 mm into the gutter / lip / kerb line, top 7 mm below the gutter
      A(ground, x0 - 0.003, x1 + 0.003, -0.03, -0.002, ZR + 0.003, ZR - FR, IR)
      A(ground, x0 - 0.003, x1 + 0.003, -0.03, -0.002, ZK + FR, ZK, IR)
      for (const [a, b] of [[x0 - 0.003, x0 + FR], [x1 - FR, x1 + 0.003]]) A(ground, a, b, -0.03, -0.002, ZR - FR, ZK + FR, IR)
      // slotted bars across the flow (ends buried in the side rails), stiffener rib underneath
      const n = 16, pitch = (x1 - x0 - 2 * FR) / n, BW = 0.022
      for (let k = 0; k < n; k++) {
        const bx = x0 + FR + pitch * (k + 0.5)
        A(ground, bx - BW / 2, bx + BW / 2, -0.026, -0.004, ZR - FR + 0.005, ZK + FR - 0.005, '#45433f')
      }
      A(ground, x0 + FR - 0.003, x1 - FR + 0.003, -0.026, -0.012, (ZR + ZK) / 2 + 0.008, (ZR + ZK) / 2 - 0.008, IR)
      // precast kerb-inlet unit: dark throat under a lintel, kerb body behind
      const ZT = GZ1 - 0.12, ZB = ZT - 0.03
      A(ground, x0, x1, -0.05, -0.006, GZ1, ZT, '#2a2926') // throat floor
      A(ground, x0, x1, -0.05, 0.1, ZT, ZB, '#141311') // throat back
      A(ground, x0, x1, 0.1, 0.15, GZ1, ZB, '#b9b5aa') // lintel
      A(ground, x0, x1, -0.05, 0.15, ZB, KZ1, KERB) // kerb body
      aoFloor(p - 1.4, p + 1.4, GZ0 - 0.04, GZ1 + 0.03, 0.012, 0.14) // damp silt streak along the gutter at the pit
    }
    // lit tops / shaded sides / dark undersides (lintel face kept light), faint cast mottle on the iron
    {
      const P = ground.p, N = ground.n, C = ground.c
      for (let i = vPit; i < P.length / 3; i++) {
        const x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2], ny = N[i * 3 + 1], nz = N[i * 3 + 2]
        let k = ny > 0.5 ? 1 : ny < -0.5 ? 0.55 : nz > 0.5 && y > 0.09 ? 0.94 : 0.72
        if (y < 0 && ny > 0.5) k *= 1 + 0.06 * Math.sin(x * 41.3 + z * 17.9) * Math.sin(x * 7.1 - z * 29.3)
        C[i * 3] *= k; C[i * 3 + 1] *= k; C[i * 3 + 2] *= k
      }
    }
  }
  // KERB-JUNCTION: the approach / lane kerbs used to overlap in the corner square (coplanar tops -> z-fighting). Now
  // each straight run stops at the square, which is filled by one pentagonal kerb block with a short 45deg chamfered
  // return on the road face (square back against the footpath corner, width never under 0.3). A dark gutter line is
  // seated along both road faces and follows the chamfer as one hexagonal piece (same height/colour as the house-side
  // gutter). No top faces overlap; asphalt boxes (road widths) are unchanged.
  const slab = (bag: Bag, pts: readonly (readonly [number, number])[], y0: number, y1: number, col: THREE.ColorRepresentation) => {
    const g = new THREE.ExtrudeGeometry(new THREE.Shape(pts.map(([x, z]) => new THREE.Vector2(x, -z))), { depth: y1 - y0, bevelEnabled: false })
    bag.add(toTpl(g), new THREE.Matrix4().makeTranslation(0, y0, 0).multiply(new THREE.Matrix4().makeRotationX(-Math.PI / 2)), col)
    g.dispose()
  }
  const KW = 0.3, KC = 0.17, GW = 0.4, GD = KC - GW * Math.SQRT2 + GW // kerb width, chamfer leg, gutter width, gutter chamfer end
  for (const s of [-1, 1]) {
    /** corner-local (a across from the approach kerb face, b along from the lane kerb face) -> world [x, z] */
    const cw = (a: number, b: number) => [s * (4.6 + a), -536.15 + b] as const
    A(ground, s * (4.6 + KW), s * 75, -0.05, 0.15, -535.85, -536.15, KERB)
    A(ground, s * 4.6, s * 4.9, -0.05, 0.15, -510, -536.15 + KW, KERB)
    slab(ground, [cw(KC, 0), cw(KW, 0), cw(KW, KW), cw(0, KW), cw(0, KC)], -0.05, 0.15, KERB)
    A(ground, s * (4.6 - GW), s * 4.6, -0.03, 0.005, -510, -536.15 + KC, '#6f6e6a')
    A(ground, s * (4.6 + KC), s * 75, -0.03, 0.005, -536.15, -536.15 - GW, '#6f6e6a')
    slab(ground, [cw(0, KC), cw(KC, 0), cw(KC, -GW), cw(GD, -GW), cw(-GW, GD), cw(-GW, KC)], -0.03, 0.005, '#6f6e6a')
    A(ground, s * 4.9, s * 7.6, 0, 0.15, -510, -532, CONC) // approach footpaths
    A(ground, s * 4.9, s * 75, 0, 0.15, -532, -535.85, CONC) // opposite lane footpath
    for (let z = -511.5; z > -532; z -= 1.5) A(plain, s * 4.9, s * 7.6, 0.15, 0.153, z, z - 0.02, '#8e8a80')
  }
  // STREET-JOIN (t41): a grass strip showed across the entry lane where the approach meets the Glebe asphalt at the
  // z -510 ground edge (every street piece stopped dead on that line). A short lead-in of the same cross-section -
  // asphalt, gutters, kerbs and footpaths on the exact x lines of the approach street - now runs from 0.6 m under the
  // Glebe pieces out past the edge, so the lane reads continuous. Every top sits 4 mm below its Glebe twin (and so
  // under any coplanar incoming road), so no faces are coplanar where they overlap. Existing `ground` bag, no `r` draws.
  {
    const JZ0 = -504, JZ1 = -510.6, DY = 0.004 // lead-in from z -504 to 0.6 m inside the Glebe edge
    A(ground, -4.6, 4.6, -0.2, -DY, JZ0, JZ1, ASPH)
    for (const s of [-1, 1]) {
      A(ground, s * (4.6 - 0.4), s * 4.6, -0.03, 0.005 - DY, JZ0, JZ1, '#6f6e6a') // gutter
      A(ground, s * 4.6, s * 4.9, -0.05, 0.15 - DY, JZ0, JZ1, KERB) // kerb
      A(ground, s * 4.9, s * 7.6, -0.02, 0.15 - DY, JZ0, JZ1, CONC) // footpath
    }
  }
  // house-side footpath with nature strip
  A(ground, -75, 75, 0, 0.12, -546.15, -547.4, GRASS)
  A(ground, -75, 75, 0, 0.15, -547.4, -549.85, CONC)
  for (let x = -73.5; x < 75; x += 1.5) A(plain, x, x + 0.02, 0.15, 0.153, -547.4, -549.85, '#8e8a80')
  aoFloor(-75, 75, -549.55, -550.15, 0.155, 0.35)

  // ========== CORNER LOTS / OPPOSITE HOUSES (backs + sides seen from the approach) ==========
  for (const s of [-1, 1]) {
    A(ground, s * 7.6, s * 75, 0, 0.1, -510, -532, GRASS)
    // low brick fences along approach + lane
    // FENCE-CORNER: the approach wall + coping used to run on through the lane return's corner square (coplanar
    // tops / outer faces -> z-fighting). The lane return now owns the corner (wall from the approach wall's outer
    // face x 7.6, coping from its outer edge x 7.55) and the approach wall / coping butt against its +z faces.
    A(brick, s * 7.6, s * 7.9, 0, 0.95, -510, -531.6, '#f4ece6')
    A(plain, s * 7.55, s * 7.95, 0.95, 1.02, -510, -531.55, '#d9cfbd')
    A(brick, s * 7.6, s * 75, 0, 0.95, -531.6, -531.9, '#f4ece6')
    A(plain, s * 7.55, s * 75, 0.95, 1.02, -531.55, -531.95, '#d9cfbd')
    // HEDGE-CONTOUR: the hedge behind the low brick walls read as a row of repeated smooth lumps. Each bush keeps its
    // exact `r` draws (same order: step, x, y, 3x scale, colour) but becomes a smaller shaded inner mass + a dark
    // contact skirt at its foot, with clustered tapered sprays breaking the outline (brighter up top, darker low and
    // inside). Extra variation runs on its own stream `hr`; existing `foliage` bag only (no new draw calls).
    {
      const hr = rng(52817 + (s > 0 ? 11 : 0)), H = (a: number, b: number) => a + (b - a) * hr()
      const HEDGE_UV = [rect(256, 128, 128, 128, 512, 256), rect(384, 128, 128, 128, 512, 256)] // SP_CLU / SP_SPR cells
      const a3 = new THREE.Vector3(), b3 = new THREE.Vector3()
      for (let z = -511; z > -531; z -= R(0.6, 1.2)) {
        const x = s * R(8.4, 9.0), y = R(1.0, 1.6), sx = R(0.9, 1.4), sy = R(1.0, 1.6), sz = R(0.9, 1.4)
        const base = new THREE.Color(pick(['#3f5a2a', '#4b6630', '#36502a']))
        const top = y + sy * 0.5
        /** contact depth: darker toward the ground / wall foot and deeper into the mass */
        const tone = (yy: number, depth: number) => (0.55 + 0.45 * THREE.MathUtils.smoothstep(yy, 0.15, top)) * (1 - 0.3 * depth)
        // dense shaded inner mass, smaller than the old envelope so the sprays define the silhouette
        Sp(foliage, x + s * 0.06, y - 0.08, z, sx * 0.78, sy * 0.8, sz * 0.82, base.clone().multiplyScalar(tone(y - 0.08, 0.6)), T.ico, H(0, 6.28))
        // dark contact skirt where the hedge meets the ground behind the wall
        Sp(foliage, x + s * 0.1, Math.max(0.3, y - sy * 0.38), z, sx * 0.86, 0.32, sz * 0.9, base.clone().multiplyScalar(0.42), T.ico, H(0, 6.28))
        // clustered tapered sprays radiating from inside the mass past the old envelope
        const n = 5 + Math.floor(hr() * 3), rx = sx * 0.5, ry = sy * 0.5, rz = sz * 0.5
        for (let j = 0; j < n; j++) {
          const az = (j / n) * 6.28 + H(-0.45, 0.45), el = H(-0.2, 1.2)
          const dx = Math.cos(az) * Math.cos(el), dy = Math.sin(el), dz = Math.sin(az) * Math.cos(el)
          a3.set(x + dx * rx * 0.45, y + dy * ry * 0.45, z + dz * rz * 0.45)
          const reach = H(1.0, 1.28), tx = x + dx * rx * reach, ty = y + dy * ry * reach, tz = z + dz * rz * reach
          const m = 2 + (hr() < 0.45 ? 1 : 0)
          for (let k = 0; k < m; k++) {
            b3.set(tx + H(-0.14, 0.14), ty + H(-0.06, 0.16), tz + H(-0.14, 0.14))
            // stay behind the wall face below its cap and clear of the corner-lot house walls
            const lim = b3.y < 1.12 ? 8.0 : 7.7
            b3.x = s * THREE.MathUtils.clamp(Math.abs(b3.x), lim, 9.85)
            const w = H(0.3, 0.46) * Math.min(sx, sz)
            const col = base.clone().multiplyScalar(tone(b3.y, 0) * H(0.92, 1.12) * (dy > 0.5 ? 1.08 : 1))
            // leaf-cluster cards (bloom atlas, alpha-tested) instead of faceted cones: reads as clipped foliage
            const cw = w * 2.6, cy = hr()
            bags.bloom.add(T.plane, xf(b3.x, b3.y, b3.z, cw, cw, 1, az + cy * 3, (cy - .5) * 1.2, 0), col.multiplyScalar(1.15), 1, HEDGE_UV[k % 2])
            bags.bloom.add(T.plane, xf(b3.x, b3.y, b3.z, cw, cw, 1, az + cy * 3 + 1.57, (.5 - cy) * 1.2, 0), col, 1, HEDGE_UV[(k + 1) % 2])
          }
        }
      }
    }
    // two semi-detached blocks per side
    for (let k = 0; k < 3; k++) {
      const xa = s * (10 + k * 13), xb = s * (21 + k * 13)
      const xl = Math.min(xa, xb), xr = Math.max(xa, xb)
      const z0 = -514, z1 = -528
      const tint = pick(['#f6eee8', '#efe0d6', '#f8f2ea'])
      A(brick, xl, xr, 0, 6.6, z0, z1, tint)
      // windows on approach-facing side and +z back
      // GLASS-DEPTH: moulded surrounds proud of the brick so the panes read recessed, inset + projecting sills,
      // two-sash timber frames with meeting rail, muted sky / foliage reflections (never pitch black), part-lowered
      // blinds, head + sill shadows. Own seed per block so the shared stream `r` is untouched.
      const sideX = s > 0 ? xl : xr
      const w = rng(2741 + k * 17 + (s > 0 ? 5 : 0)), W = (a: number, b: number) => a + (b - a) * w(), wp = <U,>(a: readonly U[]) => a[Math.floor(w() * a.length)]
      const SKY = ['#8a99a6', '#7c8c9a', '#95a1ab', '#74858f', '#8592a0'], LEAFR = ['#5e6b52', '#67705c', '#525f4c', '#6c6679', '#5a6358'], DIMR = ['#40464c', '#4a4f55', '#454b46']
      const sash = wp(['#ece5d6', '#e4dccb', '#dcd6c8', '#4f5a4c']), trim = wp(['#e8e0d0', '#ddd3c0', '#e2dacb']), BLIND = ['#e9e0cc', '#ddd2bc', '#efe8da', '#cfc4ad']
      const win = (M: THREE.Matrix4) => {
        const P = L(M)
        // surround (architrave) projecting 0.12: jambs + head; pane sits ~0.1 back from its face
        for (const sx of [-1, 1]) P.box(plain, sx * 0.56, 0, 0.06, 0.12, 1.72, 0.12, trim)
        P.box(plain, 0, 0.87, 0.07, 1.26, 0.12, 0.14, trim)
        P.box(plain, 0, 0.95, 0.09, 1.34, 0.04, 0.18, trim) // drip mould
        // inset sill within the reveal + projecting nosing
        P.box(plain, 0, -0.83, 0.07, 1.0, 0.06, 0.14, trim)
        P.box(plain, 0, -0.895, 0.1, 1.3, 0.07, 0.22, trim)
        // timber sash frames + meeting rail + glazing bar on the upper sash
        for (const sx of [-1, 1]) P.box(plain, sx * 0.47, 0, 0.035, 0.06, 1.6, 0.03, sash)
        P.box(plain, 0, 0.77, 0.035, 1.0, 0.06, 0.03, sash)
        P.box(plain, 0, -0.77, 0.035, 1.0, 0.06, 0.03, sash)
        P.box(plain, 0, 0.02, 0.04, 0.94, 0.06, 0.035, sash)
        P.box(plain, 0, 0.4, 0.033, 0.025, 0.7, 0.02, sash)
        // panes: upper catches sky, lower the street foliage / dim interior
        const lowDim = w() < 0.35
        P.box(glass, 0, 0.395, 0.012, 0.88, 0.71, 0.03, new THREE.Color(wp(SKY)).multiplyScalar(W(0.88, 1.06)))
        P.box(glass, 0, -0.38, 0.012, 0.88, 0.72, 0.03, new THREE.Color(wp(lowDim ? DIMR : LEAFR)).multiplyScalar(W(0.9, 1.05)))
        // blinds behind the glass: part-lowered to varied drops (some fully up)
        if (w() < 0.75) {
          const drop = W(0.12, w() < 0.3 ? 1.3 : 0.7), bc = wp(BLIND)
          P.box(plain, 0, 0.74 - drop / 2, 0.029, 0.86, drop, 0.004, bc)
          P.box(plain, 0, 0.74 - drop, 0.031, 0.86, 0.025, 0.008, new THREE.Color(bc).multiplyScalar(0.8))
        }
        // head shadow under the surround, soft shadow beneath the sill on the brick
        decal.add(T.plane, M.clone().multiply(xf(0, 0.72, 0.034, 0.88, 0.22, 1)), '#000000', 0.38, LINE)
        decal.add(T.plane, M.clone().multiply(xf(0, -1.0, 0.004, 1.3, 0.22, 1)), '#000000', 0.3, LINE)
        for (const sx of [-1, 1]) decal.add(T.plane, M.clone().multiply(xf(sx * 0.43, 0, 0.034, 1.5, 0.12, 1, 0, 0, Math.PI / 2)), '#000000', 0.22, LINE)
      }
      if (k === 0) {
        for (const z of [-516.5, -520, -523.5, -526.5]) for (const y of [1.9, 4.9]) win(xf(sideX, y, z, 1, 1, 1, -s * Math.PI / 2))
        // verge soffit + eave shadow down the street-facing side wall
        A(plain, sideX - 0.3 * s, sideX, 6.5, 6.58, z0 + 0.3, z1 - 0.3, '#ddd5c6')
        aoWall(sideX - 0.012 * s, 6.25, (z0 + z1) / 2, z0 - z1, 0.9, -s * Math.PI / 2, 0.4)
      }
      for (const x of [xl + 2, xl + 5.5, xr - 2]) for (const y of [1.9, 4.9]) win(xf(x, y, z0, 1, 1, 1, 0))
      aoWall((xl + xr) / 2, 6.2, z0 + 0.012, xr - xl, 1.0, 0, 0.45) // eave shadow under the fascia
      // hipped slate roof (ridge along x)
      const ridge = 9.4, rc = (z0 + z1) / 2
      // CORNER-ROOFS (t41): the two nearest corner houses (k 0) showed broad, perfectly flat charcoal planes. Their
      // slopes now carry slate courses (~1 m, low-contrast tone steps, staggered run joints) with soft lap shadow
      // bands, a raised ridge cap + roll, and baked eave shade (darker toward the gutter line). Course / lap bands are
      // deliberately wide (>= 1 px at the grazing approach view) and low contrast so they don't shimmer or moire at
      // distance; farther blocks keep the plain slab. Existing `plain` bag only (no new draws), own seed (no `r` draws).
      const vRoof = plain.p.length / 3
      for (const [za, zb] of [[z0 + 0.4, rc], [z1 - 0.4, rc]]) {
        const ya = 6.5, yb = ridge, len = Math.hypot(zb - za, yb - ya)
        const tilt = Math.atan2(-(yb - ya), zb - za)
        Bx(plain, (xl + xr) / 2, (ya + yb) / 2, (za + zb) / 2, xr - xl + 0.6, 0.12, len, (k === 0 ? '#4a4f57' : '#7d3f2a'), 0, tilt)
        if (k === 0) {
          const dz = (zb - za) / len, dy = (yb - ya) / len
          const nz = dz < 0 ? dy : -dy, ny = Math.abs(dz) // upward slope normal
          const sr = rng(6151 + (s > 0 ? 7 : 0) + (zb > za ? 3 : 0)), SJ = (a: number, b: number) => a + (b - a) * sr()
          /** strip on the slope: x range, along-slope range [ta, tb] from the eave, centre height h above the slab axis */
          const put = (x0: number, x1: number, ta: number, tb: number, h: number, th: number, col: THREE.ColorRepresentation) => {
            const tm = (ta + tb) / 2
            Bx(plain, (x0 + x1) / 2, ya + dy * tm + ny * h, za + dz * tm + nz * h, x1 - x0, th, tb - ta, col, 0, tilt)
          }
          const XA = xl - 0.29, XB = xr + 0.29, WD = XB - XA, NC = 8, cl = (len - 0.03) / NC
          const slate = new THREE.Color('#4a4f57')
          for (let c = 0; c < NC; c++) {
            const t0 = 0.015 + c * cl, t1 = t0 + cl
            // course: three runs with staggered joints, each a slightly different slate tone
            const j1 = XA + WD * (c % 2 ? 0.24 : 0.41) + SJ(-0.5, 0.5), j2 = XA + WD * (c % 2 ? 0.6 : 0.76) + SJ(-0.5, 0.5)
            const ct = c % 2 ? 0.975 : 1.02
            for (const [a, b] of [[XA, j1], [j1, j2], [j2, XB]]) put(a, b, t0, t1, 0.066, 0.02, slate.clone().multiplyScalar(ct * SJ(0.965, 1.035)))
            // soft lap shadow band under the butt of the course above (wide + low contrast: no sub-pixel lines)
            if (c > 0) put(XA, XB, t0, t0 + 0.16, 0.074, 0.02, slate.clone().multiplyScalar(0.84))
          }
        }
      }
      // owner 12/24: close the two open gable triangles under the hipped roof (the roof was hollow at both ends): stepped infill to the ridge
      for (const xe of [xl, xr]) for (let i = 0; i < 10; i++) {
        const ya = 6.5 + (i * (ridge - 6.5)) / 10, yb = 6.5 + ((i + 1) * (ridge - 6.5)) / 10
        const hz = ((z0 - z1) / 2 + 0.1) * (1 - (yb - 6.5) / (ridge - 6.5))
        A(plain, xe - 0.2, xe + 0.2, ya, yb, rc + hz, rc - hz, '#d8cfc0')
      }
      if (k === 0) {
        // eave shade: darker toward the gutter line, a touch lighter up toward the ridge (slabs + courses + laps)
        shadePlain(vRoof, (_x, y) => {
          const t = THREE.MathUtils.clamp((y - 6.5) / (ridge - 6.5), 0, 1)
          return (0.8 + 0.2 * THREE.MathUtils.smoothstep(t, 0, 0.3)) * (0.97 + 0.05 * t)
        })
        // ridge cap: saddle capping both slopes + a rounded roll along its crown
        const RL = xr - xl + 0.56
        Bx(plain, (xl + xr) / 2, ridge + 0.06, rc, RL, 0.14, 0.4, '#3d4148')
        plain.add(T.cyl, xf((xl + xr) / 2, ridge + 0.15, rc, 0.17, RL, 0.17, 0, 0, Math.PI / 2), '#454950')
      }
      A(plain, xl - 0.3, xr + 0.3, 6.45, 6.7, z0 + 0.45, z0 - 0.45, '#ddd5c6') // eave fascia
      A(brick, (xl + xr) / 2 - 0.45, (xl + xr) / 2 + 0.45, 7, 10.6, rc - 0.4, rc + 0.4, '#f0e2d8')
      A(plain, (xl + xr) / 2 - 0.55, (xl + xr) / 2 + 0.55, 10.6, 10.75, rc - 0.5, rc + 0.5, '#cfc6b6')
      for (const dx of [-0.2, 0.2]) Cy(plain, (xl + xr) / 2 + dx, 10.95, rc, 0.1, 0.4, '#a85a3a')
      // CORNER-BASE (t41): the first corner houses (k 0) rose straight out of the bright grass with no foundation read.
      // Their approach-facing walls (front +z face and the street-side wall) now stand on a low painted plinth (4 cm
      // proud, ~0.36 m above the grass, a touch darker than the wall tint) with a soft contact line at its foot on the
      // plinth face and a narrow damp shade band on the grass along the wall base. All inside the lot (z <= -513.5,
      // well clear of the z -510 quay edge and the hedge / fence line), no `r` draws, existing bags only.
      if (k === 0) {
        const PC = new THREE.Color(tint).multiplyScalar(0.8), PT = 0.46, PO = 0.04
        const sx0 = Math.min(sideX, sideX - s * PO), sx1 = Math.max(sideX, sideX - s * PO) // street-side plinth outer strip
        A(brick, xl - PO, xr + PO, 0.04, PT, z0 + PO, z0 - 0.1, PC) // front plinth (wraps the street-side corner)
        A(brick, Math.min(sx0, sideX + s * 0.1), Math.max(sx1, sideX + s * 0.1), 0.04, PT, z0 - 0.1, z1 - PO, PC) // street-side plinth
        aoWall((xl + xr) / 2, 0.1, z0 + PO + 0.004, xr - xl + 2 * PO, 0.36, 0, 0.32) // contact line at the plinth foot
        aoWall(sideX - s * (PO + 0.004), 0.1, (z0 + z1) / 2, z0 - z1, 0.36, -s * Math.PI / 2, 0.32)
        aoFloor(xl - 0.3, xr + 0.3, z0 + 0.5, z0 - 0.5, 0.114, 0.3) // damp shade on the grass along the wall base
        aoFloor(sideX - s * 0.5, sideX + s * 0.5, z0 - 0.3, z1 + 0.3, 0.114, 0.28)
      }
      blob((xl + xr) / 2, 0.11, z0 + 0.6, xr - xl + 1.5, 2.2, 0.35)
    }
    // (former gum / plane corner tree removed: street trees are now all jacarandas, built below on their own
    // seed). Burn exactly the random draws it used so the shared stream `r` - and every later layout - is unchanged.
    {
      const tx = s * 9.5, tz = -530.4
      for (let i = 0; i < 70; i++) {
        const a = r() * 6.28, rr = Math.sqrt(r()) * 3.1
        const x = tx + s * 0.4 + Math.cos(a) * rr, z = tz + Math.sin(a) * rr * 0.8, y = R(4.2, 7.4) - rr * 0.25
        if (Math.abs(x) < 3.2 && Math.abs(y - py(z)) < 2.4) continue
        r(); r(); r(); r() // 3x R() scale + pick() colour
      }
    }
  }

  // ========== JACARANDA AVENUES: approach street (z -510..-532) and both sides of the cross lane, lined
  // exclusively with flowering jacarandas. Independent seed (never touches `r`). Forked grey trunks on the
  // footpaths / nature strip only, umbrella crowns of layered lavender trusses with gaps, V-pruned under the
  // house-side wires; centre flight corridors, the house reveal (z < -549.6) and the hero tree stay clear.
  // The same routine then grows three taller mature jacarandas in the neighbours' front gardens (z ~ -553,
  // replacing the old eucalypts), drawn last from the same seed so every avenue tree above is unchanged.
  // All geometry merged into existing bags (no new draw calls); far trees get a lighter LOD. ==========
  {
    const q = rng(40417), Q = (a: number, b: number) => a + (b - a) * q(), qp = <U,>(a: readonly U[]) => a[Math.floor(q() * a.length)]
    /** garden mode: front-garden trees behind the fence (different clipping, taller crown cap) */
    let garden = false, yCap = 9.8
    const V3n = THREE.Vector3
    const LAV = ['#a48ad6', '#b39be0', '#9a80cf', '#c0a8e8', '#8f76c6', '#b69ee4', '#a98fdc']
    const LAV_L = ['#a58ad9', '#b89ce8', '#9d7fd6', '#c6acee', '#9479cf', '#bba0ea'] // left side: a touch richer for the turn
    const PALE = '#dccff4', LEAFG = ['#6f8a45', '#7d9850', '#62803e']
    // BARK-LIGHT: mid grey-brown scaly jacaranda bark (was pale flat grey)
    const BARKS = ['#6f685f', '#787064', '#6a645c', '#7d7468']
    // tapered limb / trunk / root-flare templates + low-poly joint collar; tone jitter on its own stream (`q` untouched)
    const TAPER = toTpl(new THREE.CylinderGeometry(0.4, 0.5, 1, 6, 1)) // end b = 80% of start radius
    const TRUNK = toTpl(new THREE.CylinderGeometry(0.43, 0.5, 1, 7, 1))
    const FLARE = toTpl(new THREE.CylinderGeometry(0.29, 0.5, 1, 8, 1))
    const KNOT = toTpl(new THREE.SphereGeometry(0.5, 6, 3)) // ~24 tris
    const TRUNK_G = toTpl(new THREE.CylinderGeometry(0.43, 0.5, 1, 20, 10)) // FX52-BARK-TONE: garden trunks (room for bark ridges)
    // AVENUE-BARK (PM t46): near street trunks only - finer trunk (room for longitudinal relief), a collar that swells
    // up into the crotch and tapered sleeves where each leader leaves it, so forks grow out instead of snapping
    const TRUNK_N = toTpl(new THREE.CylinderGeometry(0.43, 0.5, 1, 16, 4))
    const COLLAR = toTpl(new THREE.CylinderGeometry(0.42, 0.34, 1, 12, 2)) // widens toward end b (the fork)
    const SLEEVE = toTpl(new THREE.CylinderGeometry(0.26, 0.5, 1, 10, 2)) // wide at the fork, tapering out along the leader
    const bk = rng(61333), Q0 = (a: number, b: number) => a + (b - a) * bk()
    /** AVENUE-BARK: longitudinal bark relief on near trunk vertices [from, to): fissures / plates running up the stem
     *  (slow drift round it with height), sunk into the geometry and baked into the vertex colours. No stream draws. */
    const barkRelief = (from: number, to: number, g: number, ph: number, k: number) => {
      const P = plain.p, N = plain.n, C = plain.c, ss = THREE.MathUtils.smoothstep
      for (let i = from; i < to; i++) {
        const nx = N[i * 3], ny = N[i * 3 + 1], nz = N[i * 3 + 2]
        if (Math.abs(ny) > 0.7) continue // end caps
        const h = P[i * 3 + 1] - g, th = Math.atan2(nz, nx)
        const w = 0.5 * Math.sin(th * 3 + ph + h * 0.22) + 0.35 * Math.sin(th * 5 - ph * 1.3 + h * 0.37 + 0.8 * Math.sin(h * 0.9 + ph)) + 0.15 * Math.sin(th * 7 + ph * 2.1 - h * 0.15)
        const groove = ss(w, 0.25, 0.85), plate = ss(-w, 0.2, 0.8), lift = 0.5 + 0.5 * ss(h, 0.3, 1.2)
        const d = (-0.022 * groove + 0.006 * plate) * k * lift
        P[i * 3] += nx * d; P[i * 3 + 1] += ny * d; P[i * 3 + 2] += nz * d
        const f = (1 - 0.2 * groove) * (1 + 0.07 * plate) * (0.97 + 0.03 * Math.sin(h * 5.3 + th * 2 + ph))
        C[i * 3] *= f; C[i * 3 + 1] *= f; C[i * 3 + 2] *= f * (1 - 0.03 * groove)
      }
    }
    /** bake bark shading into the vertex colours just added to `plain`: contact darkening at the ground, darker
     *  crotch at the fork, canopy-shaded crown wood, longitudinal tonal streaks round the stem */
    const shadeBark = (from: number, g: number, forkY: number, ph: number) => {
      const P = plain.p, N = plain.n, C = plain.c, ss = THREE.MathUtils.smoothstep
      for (let i = from; i < P.length / 3; i++) {
        const y = P[i * 3 + 1], h = y - g
        const contact = 0.5 + 0.5 * ss(h, -0.02, 1.1)
        const crotch = 1 - 0.14 * Math.exp(-(((y - forkY) / 0.4) ** 2))
        const canopy = 1 - 0.1 * ss(y, forkY + 0.5, forkY + 3)
        const streak = 0.92 + 0.08 * Math.sin(Math.atan2(N[i * 3 + 2], N[i * 3]) * 3 + ph + h * 1.7)
        const f = contact * crotch * canopy * streak
        C[i * 3] *= f
        C[i * 3 + 1] *= f * 0.99
        C[i * 3 + 2] *= f * (0.93 + 0.07 * contact) // damp, warmer-brown base
      }
    }
    const SD = new V3n(-0.3, -1, 0.1) // same sun projection as the hero tree's ground shadows
    /** ground height at (x,z) for litter / shadow decals */
    const gy = (x: number, z: number) => {
      const ax = Math.abs(x)
      if (z > -536.15 && ax < 4.6) return 0 // approach road
      if (z > -532) return ax < 7.6 ? 0.15 : 0.1
      if (z > -536.15) return 0.15
      if (z > -545.85) return 0 // lane
      if (z > -546.15) return 0.15
      if (z > -547.4) return 0.12
      if (z > -549.85) return 0.15
      if (z < FENCE - 0.15) return Math.abs(x) < 4.85 ? 0.104 : 0.08 // front gardens (matches courtyard `surf`)
      return 0.1
    }
    // SHADE-BOUND (t41 isolated Glebe): the approach-street trees stand ~1.8 m inside the quay-side ground edge
    // (z -510) and the sun projection throws their crowns' shade further toward +z, so cluster / crown blobs, limb
    // strips, petals and lilac washes landed past the owned receivers as disconnected decals floating over the
    // adjacent terrain. Every ground footprint from this routine is now fitted to the owned ground (z <= -510,
    // |x| <= 75): flat ellipses shrink about their own centre until their full rotated extent is on owned ground
    // (dropped when that would leave only a speck), limb strips are clipped along their length. Seeded draws are all
    // taken before the test (q / Q order unchanged), ground geometry is not extended. Existing bags only.
    const OWN_Z = -510, OWN_X = 75
    /** scale (<= 1) that keeps a ground ellipse (diameters sx, sz, yawed like `blob`) on owned ground; 0 = drop */
    const ownedFit = (x: number, z: number, sx: number, sz: number, yaw: number) => {
      const c = Math.cos(yaw), s = Math.sin(yaw)
      const hx = 0.5 * Math.hypot(sx * c, sz * s), hz = 0.5 * Math.hypot(sx * s, sz * c)
      const f = Math.min(1, (OWN_Z - z) / hz, (OWN_X - Math.abs(x)) / hx)
      return f < 0.3 || Math.min(sx, sz) * f < 0.4 ? 0 : f
    }
    /** region allowed for crown parts (trunks are placed separately on the footpaths / in the front gardens) */
    const region = (x: number, y: number, z: number) => {
      if (garden) {
        // garden trees: stay in front of the neighbours' verandahs, keep the centre house reveal + courtyard clear
        if (z < BAL + 0.4 || Math.abs(x) < 5.0) return false
      } else {
        if (z > -538 && Math.abs(x) < 3.0) return false // approach-street flight corridor
        if (z < -538.5 && z > -543.6) return false // lane centre corridor
        if (z < -549.6) return false // house reveal, front gardens, hero + left jacarandas
        if (z > -528.6 && Math.abs(x) > 9.6) return false // corner-lot houses
      }
      if (z < -544.8 && z > -548.3 && y > 9.2) return false // top wires
      if (Math.abs(z + 546.55) < 0.95 && y > 6.6) return false // aerial bundle: V-pruned gap
      return !nearPath(x, y, z, 2.2)
    }
    const crownOK = (x: number, y: number, z: number) => y > 2.5 && region(x, y, z)
    // FLOWER-CLUMPS (PM t48): the left garden jacaranda's trusses hanging off the left of the balcony (beside the left
    // sash) read as chunky solid purple ico spheres. In that zone each clump becomes a fine tapered peduncle off its
    // branch tip carrying a short terminal spray of the existing botanical cards (panicles / sprigs / small clusters /
    // the odd frond), tapering outward and nodding, with a dim crossed core on the larger ones. The converted clumps
    // still take exactly their `q` draws (geometry routed into a discarded bag), so every other tree is unchanged; the
    // sprays run on their own stream `fs`. Existing `plain` / `bloom` bags only (no new draws), fewer tris than the icos.
    // Independent of the SASH-VISTA / SASH-CANOPY blocks (different region, different streams).
    // BLOOM-SINK: no-op sink (discarded geometry is never stored); callers still evaluate every argument, so `q` is unchanged
    const SINK: Bag = new (class extends Bag { add() {} })()
    const fs = rng(70913), FS = (a: number, b: number) => a + (b - a) * fs()
    const SP_PAN = rect(0, 0, 256, 256, 512, 256), SP_LEAF = rect(256, 0, 256, 128, 512, 256), SP_CLU = rect(256, 128, 128, 128, 512, 256), SP_SPR = rect(384, 128, 128, 128, 512, 256)
    const sprayZone = (x: number, z: number) => garden && x < 0 && x > -9.2 && z < -552.4
    const terminalSpray = (tip: THREE.Vector3, x: number, y: number, z: number, s: number, col: THREE.Color, bark: THREE.Color, k: number) => {
      const ok = (cx: number, cy: number, cz: number, he: number) => crownOK(cx, cy, cz) && crownOK(cx + he, cy - he, cz - he) && crownOK(cx - he, cy + he, cz + he)
      const e = new V3n(x, y, z), d = e.clone().sub(tip), L0 = d.length(), bc = bark.clone().multiplyScalar(0.85)
      if (L0 > 0.08) {
        // fine tapered peduncle from the branch tip out to the spray, with a slight sag
        const m = tip.clone().lerp(e, 0.5)
        m.y -= Math.min(0.1, L0 * 0.12)
        if (ok(m.x, m.y, m.z, 0.02) && ok(e.x, e.y, e.z, 0.02)) {
          plain.add(TAPER, seg(tip, m, 0.024 * k), bc)
          plain.add(TAPER, seg(m, e, 0.019 * k), bc)
        }
      }
      const dir = L0 > 0.08 ? d.normalize() : new V3n(FS(-1, 1), 0.2, FS(-1, 1)).normalize()
      dir.y = dir.y * 0.5 - 0.35 // arch outward, nodding at the end
      dir.normalize()
      const yaw0 = Math.atan2(-dir.z, dir.x), n = s > 0.5 * k ? 4 : 3
      if (s > 0.5 * k) {
        // dim crossed core keeps a little self-shade at the spray's base (no facets)
        const cw = s * 0.75, cc = col.clone().multiplyScalar(0.7)
        if (ok(e.x, e.y, e.z, cw * 0.5)) for (const j of [0, 1]) bags.bloom.add(T.plane, xf(e.x, e.y, e.z, cw, cw * 0.85, 1, yaw0 + (j * Math.PI) / 2), cc, 1, SP_CLU)
      }
      for (let j = 0; j < n; j++) {
        const u = (j + 1) / n, taper = 1 - 0.35 * u
        const p = e.clone().addScaledVector(dir, s * 0.95 * u).add(new V3n(FS(-0.08, 0.08), FS(-0.06, 0.04), FS(-0.08, 0.08)).multiplyScalar(k))
        const kind = fs(), yaw = yaw0 + FS(-1.0, 1.0), rx = FS(-0.35, 0.35)
        if (kind < 0.12 && j < n - 1) {
          const w = FS(0.3, 0.4) * k * taper
          if (!ok(p.x, p.y, p.z, w * 0.5)) continue
          bags.bloom.add(T.plane, xf(p.x, p.y, p.z, w, w * 0.5, 1, FS(-0.35, 0.35), -Math.PI / 2 + FS(-0.45, 0.45), yaw), new THREE.Color(LEAFG[Math.floor(fs() * LEAFG.length)]).multiplyScalar(FS(0.9, 1.05)), 1, SP_LEAF)
          continue
        }
        const pan = j === n - 1 || kind < 0.5, w = (pan ? FS(0.2, 0.28) : FS(0.22, 0.3)) * k * taper, h = pan ? w * FS(1.2, 1.45) : w
        const rz = pan ? (fs() < 0.55 ? Math.PI : 0) + FS(-0.5, 0.5) : FS(-0.4, 0.4), flip = !pan && fs() < 0.5 ? -1 : 1
        if (!ok(p.x, p.y, p.z, Math.max(w, h) * 0.5)) continue
        const tint = col.clone().multiplyScalar(FS(0.92, 1.06) * (1 - 0.05 * u))
        bags.bloom.add(T.plane, xf(p.x, p.y, p.z, w * flip, h, 1, yaw, rx, rz), tint, 1, pan ? SP_PAN : kind < 0.8 ? SP_SPR : SP_CLU)
        { // owner 12/18: twice the foliage - a second card beside each one (no extra random draws, so the layout is unchanged)
          const a2 = j * 2.4 + u * 9, o2 = 0.2 * k
          const qx = p.x + Math.cos(a2) * o2, qy = p.y + Math.sin(a2 * 1.7) * o2 * 0.6, qz = p.z + Math.sin(a2) * o2
          if (ok(qx, qy, qz, Math.max(w, h) * 0.5)) bags.bloom.add(T.plane, xf(qx, qy, qz, w * flip, h, 1, yaw + 1.4, -rx, rz + 0.6), tint.clone().multiplyScalar(0.94), 1, pan ? SP_SPR : SP_PAN)
        }
      }
    }
    // AVENUE-SILHOUETTE (PM t46): the isolated outer cross-lane jacarandas (left and far right of frame) read as coarse
    // faceted purple ico clumps with bare straight sticks poking out. On those trees only (|x| > 14, avenue mode) the
    // clumps shrink a little (same `q` draws, only scaled) and the contour is broken by small irregular terminal sprays of
    // the existing botanical cards: one nodding spray on a fine drooping twig at every branch tip (covers the stick ends,
    // incl. tips whose clumps were all clipped) plus a few smaller sprays off the clump rims. Own stream `av` (q / fs
    // untouched), bounded per-tree card budgets, existing `plain` / `bloom` bags only (no new draw calls).
    const av = rng(29717), AV = (a: number, b: number) => a + (b - a) * av()
    const AV_TIP = 34, AV_EDGE = 30 // per-tree card caps (tip sprays / rim sprays)
    // CROWN-DENSITY (PM t44): the side garden jacarandas read skeletal beside the dense central courtyard tree - long
    // terminal limbs run bare between the fork and the lavender clumps at their tips. Garden trees only: along each
    // long slender terminal limb, wherever no clump sits nearby, an irregular fan of 2-3 fern-green bipinnate leaf
    // cards hangs just below the wood (shaded under the trusses). Some gaps are skipped on purpose so sky still reads
    // through, and every card passes the same crown clearance (house reveal / roofs / wires / path kept clear) and
    // stays out of the balcony spray zone. Own stream `cd` (q / fs / av untouched), per-tree budget, existing `bloom`
    // atlas bag only (no new draw calls).
    const cd = rng(83101), CD = (a: number, b: number) => a + (b - a) * cd()
    const CD_MAX = 36 // per-tree fan cap
    /** up to n cards fanning out from o along d (nodding); returns the number placed */
    const avSpray = (o: THREE.Vector3, d: THREE.Vector3, s: number, col: THREE.Color, k: number, n: number) => {
      if (n <= 0) return 0
      const dir = new V3n(d.x, d.y * 0.4 - 0.25, d.z)
      if (dir.x * dir.x + dir.z * dir.z < 1e-3) dir.set(AV(-1, 1), -0.25, AV(-1, 1))
      dir.normalize()
      const yaw0 = Math.atan2(-dir.z, dir.x), side = new V3n(-dir.z, 0, dir.x).normalize()
      let placed = 0
      for (let j = 0; j < n; j++) {
        const u = (j + AV(0.55, 1.05)) / n, taper = 1 - 0.35 * u
        const p = o.clone().addScaledVector(dir, s * u).addScaledVector(side, AV(-0.4, 0.4) * s)
        p.y += AV(-0.1, 0.06) * k
        const kind = av(), yaw = yaw0 + AV(-1.1, 1.1), rx = AV(-0.35, 0.35)
        if (kind > 0.9) {
          // the odd fern-green frond lying near-flat under the flowers
          const w = AV(0.22, 0.32) * k * taper
          if (!crownOK(p.x, p.y, p.z)) continue
          bags.bloom.add(T.plane, xf(p.x, p.y - 0.04 * k, p.z, w, w * 0.5, 1, AV(-0.3, 0.3), -Math.PI / 2 + AV(-0.4, 0.4), yaw), new THREE.Color(LEAFG[Math.floor(av() * LEAFG.length)]).multiplyScalar(AV(0.88, 1.02)), 1, SP_LEAF)
          placed++
          continue
        }
        const pan = kind < 0.45, w = (pan ? AV(0.15, 0.23) : AV(0.16, 0.25)) * k * taper, h = pan ? w * AV(1.15, 1.5) : w
        const rz = pan ? (av() < 0.6 ? Math.PI : 0) + AV(-0.5, 0.5) : AV(-0.45, 0.45), flip = !pan && av() < 0.5 ? -1 : 1
        const he = Math.max(w, h) * 0.5
        if (!crownOK(p.x, p.y, p.z) || !crownOK(p.x + he, p.y - he, p.z - he) || !crownOK(p.x - he, p.y + he, p.z + he)) continue
        const tint = col.clone().multiplyScalar(AV(0.9, 1.08) * (1 - 0.06 * u))
        bags.bloom.add(T.plane, xf(p.x, p.y, p.z, w * flip, h, 1, yaw, rx, rz), tint, 1, pan ? SP_PAN : kind < 0.75 ? SP_SPR : SP_CLU)
        placed++
      }
      return placed
    }

    // AVENUE-FLORA: the avenue crowns were faceted ico lumps beside the botanical courtyard tree. Each lump is now a small
    // bunch of floret cards filling (and slightly overflowing) the same volume. Own stream `pf`; `q` draws unchanged.
    const pf = rng(60217), PF = (a: number, b: number) => a + (b - a) * pf()
    const puff = (bag: Bag, x: number, y: number, z: number, sx: number, sy: number, sz: number, yaw: number, _rx: number, _rz: number, col: THREE.Color, n = 6) => {
      const big = Math.max(sx, sz)
      for (let j = 0; j < n; j++) {
        const a = yaw + (j / n) * 6.28 + PF(-0.5, 0.5), rad = Math.sqrt(PF(0.02, 1)) * 0.5, v = PF(-0.55, 0.6)
        const px = x + Math.cos(a) * rad * sx, pz = z + Math.sin(a) * rad * sz, py = y + v * sy
        const pan = pf() < 0.4, w = big * (pan ? PF(0.64, 0.86) : PF(0.78, 1.06)), h = pan ? w * 1.3 : w, ry = a + PF(-0.9, 0.9), rx = PF(-0.6, 0.6), rz = PF(-0.5, 0.5), tone = PF(0.88, 1.06) + 0.14 * v
        if (bag === SINK || !crownOK(px, py - h * 0.5, pz) || !crownOK(px, py + h * 0.5, pz)) continue
        bags.bloom.add(T.plane, xf(px, py, pz, w, h, 1, ry, rx, rz), new THREE.Color(col.r * tone * 0.8, col.g * tone * 0.74, col.b * tone * 0.98), 1, pan ? SP_PAN : j % 2 ? SP_CLU : SP_SPR)
      }
    }

    const puffDark = (bag: Bag, x: number, y: number, z: number, sx: number, sy: number, sz: number, col: THREE.Color, yaw: number) => puff(bag, x, y, z, sx * 1.3, sy, sz * 1.3, yaw, 0, 0, col, 3)

    const tree = (bx: number, bz: number, k: number, axis: 'x' | 'z', az: number[], far: boolean, left: boolean) => {
      const bark = qp(BARKS), pal = left ? LAV_L : LAV
      // AVENUE-SILHOUETTE: outer cross-lane avenue trees only (corner signature tree, approach street + gardens unchanged)
      const outer = !garden && Math.abs(bx) > 14, cs = outer ? 0.76 : 1
      let avTip = 0, avEdge = 0
      const tips: { p: THREE.Vector3; d: THREE.Vector3 }[] = []
      const limbs: [THREE.Vector3, THREE.Vector3, number][] = []
      const blossom: THREE.Vector3[] = [] // CROWN-DENSITY: clump centres (garden trees)
      const barkC = new THREE.Color(bark), v0 = plain.p.length / 3, g0 = gy(bx, bz)
      /** tapered limb; its start is sunk into the parent so joints read continuous (shadow list keeps the true span) */
      const lim = (a: THREE.Vector3, b: THREE.Vector3, rad: number, t = TAPER) => {
        const d = b.clone().sub(a), L0 = d.length()
        const a2 = a.clone().addScaledVector(d.normalize(), -Math.min(rad * 0.9, L0 * 0.3))
        plain.add(t, seg(a2, b, rad * 2), barkC.clone().multiplyScalar(0.94 + bk() * 0.12))
        limbs.push([a, b, rad])
      }
      const knot = (p: THREE.Vector3, rad: number) => plain.add(KNOT, xf(p.x, p.y, p.z, rad * 1.75, rad * 1.95, rad * 1.75, bk() * 6.28), barkC)
      // trunk: leans only along the footpath axis (never into the carriageway), slight kink, root flare
      const ln = Q(-0.35, 0.35)
      const base = new V3n(bx, -0.05, bz)
      const forkH = Q(2.2, 2.8) * k
      const mid = new V3n(bx + (axis === 'x' ? ln * 0.45 : 0) , forkH * 0.5, bz + (axis === 'z' ? ln * 0.45 : 0))
      const fork = new V3n(bx + (axis === 'x' ? ln : 0), forkH, bz + (axis === 'z' ? ln : 0))
      const tr = Q(0.15, 0.2) * k
      // AVENUE-BARK: near street trunks (approach street + inner cross-lane trees) get relief + tapered fork collars
      const nearT = !garden && !outer, vT = plain.p.length / 3
      // FX52-BARK-TONE: garden trunks (beside the balcony approach) get a finer stem + sculpted bark ridges (same
      // `lim` calls, so the `bk` tone draws are unchanged)
      const trunkT = nearT ? TRUNK_N : garden ? TRUNK_G : TRUNK, phB = bx * 1.7 + bz * 0.9
      lim(base, mid, tr, trunkT)
      if (garden) fx52Ridge(vT, base, mid, phB)
      const vT2 = plain.p.length / 3
      lim(mid, fork, tr * 0.88, trunkT)
      if (garden) fx52Ridge(vT2, mid, fork, phB)
      if (nearT) barkRelief(vT, plain.p.length / 3, g0, bx * 1.3 + bz * 0.7, k)
      knot(mid, tr * 0.86) // slight kink swelling
      knot(fork, tr * 0.86) // swollen fork collar the leaders grow out of
      const upT = fork.clone().sub(mid).normalize()
      if (nearT) plain.add(COLLAR, seg(fork.clone().addScaledVector(upT, -0.5 * k), fork.clone().addScaledVector(upT, 0.06 * k), tr * 2.1), barkC)
      // flared root crown: wide at the ground, merging into the trunk ~0.5 m up
      plain.add(FLARE, seg(base, base.clone().lerp(mid, (g0 + 0.5 * k + 0.05) / (mid.y + 0.05)), tr / 0.29), barkC)
      for (let j = 0; j < 4; j++) {
        const a = j * 1.57 + Q(-0.4, 0.4), reach = tr + Q0(0.32, 0.5) * k
        // buttress root: leaves the flare and dives half-buried into the ground
        lim(new V3n(bx + Math.cos(a) * tr * 0.4, g0 + 0.32 * k, bz + Math.sin(a) * tr * 0.35), new V3n(bx + Math.cos(a) * reach, g0 - 0.02, bz + Math.sin(a) * reach * 0.86), 0.085 * k)
        limbs.pop() // roots cast no projected limb shadow
      }
      // owner 12/24: no dark ground blobs under street trees
      // VERGE-ROOT (PM t44): pavement trunks read planted flush in hard concrete. Avenue trees standing on a concrete
      // footpath (approach street + north lane path; the grass nature strip is untouched) now sit in a small irregular
      // recessed tree pit: a mulch bed sunk below a thin worn concrete lip whose inner face drops into shade, mulch
      // darkening toward the root crown and under the lip, plus a tight mulch contact shade at the trunk. Own
      // deterministic stream per tree (q / bk / av / cd / r untouched), existing `ground` / `decal` bags only (no new
      // draw groups).
      if (!garden && g0 === 0.15) {
        const vp = rng((Math.round(bx * 977 + bz * 131) ^ 0x5eed) | 0), VP = (a: number, b: number) => a + (b - a) * vp()
        const NS = 18, along = axis === 'z', ha = VP(0.56, 0.68) * Math.max(0.9, k), hc = VP(0.44, 0.52) // half-size along / across the path
        const hk = [[2, VP(0.02, 0.05), VP(0, 6.28)], [3, VP(0.02, 0.05), VP(0, 6.28)], [5, VP(0.01, 0.03), VP(0, 6.28)]] as const
        const cx = bx + VP(-0.05, 0.05), cz = bz + VP(-0.05, 0.05), yw = VP(-0.07, 0.07), cyw = Math.cos(yw), syw = Math.sin(yw)
        const rad: number[] = [], th: number[] = []
        for (let j = 0; j < NS; j++) {
          const t = ((j + VP(-0.2, 0.2)) / NS) * Math.PI * 2
          th.push(t)
          rad.push(1 + hk.reduce((s, [h2, a, ph]) => s + a * Math.sin(h2 * t + ph), 0) + VP(-0.03, 0.03))
        }
        /** outline point at scale sc: softened rounded rectangle (|cos|^0.6) so it reads as a cut pit, not an ellipse */
        const pt = (j: number, sc: number): [number, number] => {
          const c = Math.cos(th[j]), sn = Math.sin(th[j])
          const u = Math.sign(c) * Math.abs(c) ** 0.6 * sc * rad[j], w = Math.sign(sn) * Math.abs(sn) ** 0.6 * sc * rad[j]
          const ax = (along ? hc : ha) * u, az = (along ? ha : hc) * w
          return [cx + cyw * ax - syw * az, cz + syw * ax + cyw * az]
        }
        const YM = 0.1545, YT = 0.168, YS = 0.15, RINGS = [0.45, 0.8, 1] as const, LIP = 1.12
        const MUL = new THREE.Color('#4b3b2c'), LIPC = new THREE.Color('#a8a398'), WALL = new THREE.Color('#5d5952'), OUT = new THREE.Color('#99958b')
        const mott = RINGS.map(() => Array.from({ length: NS }, () => VP(0.82, 1.08)))
        const ringTone = [0.8, 0.96, 0.72] // brighter mid-bed, shaded under the lip
        const P: number[] = [], N: number[] = [], C: number[] = []
        const tri = (a: V3, b: V3, c: V3, ca: THREE.Color, cb: THREE.Color, cc: THREE.Color, nr: V3) => {
          const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], wx = c[0] - a[0], wy = c[1] - a[1], wz = c[2] - a[2]
          const dn = (uy * wz - uz * wy) * nr[0] + (uz * wx - ux * wz) * nr[1] + (ux * wy - uy * wx) * nr[2]
          const vs: [V3, THREE.Color][] = dn < 0 ? [[a, ca], [c, cc], [b, cb]] : [[a, ca], [b, cb], [c, cc]]
          for (const [v, col] of vs) { P.push(v[0], v[1], v[2]); N.push(nr[0], nr[1], nr[2]); C.push(col.r, col.g, col.b) }
        }
        const UP: V3 = [0, 1, 0]
        const fv = (ri: number, j: number): V3 => { const [x, z] = pt(j % NS, RINGS[ri]); return [x, YM, z] }
        const fc = (ri: number, j: number) => MUL.clone().multiplyScalar(ringTone[ri] * mott[ri][j % NS])
        const ctr: V3 = [cx, YM, cz], cc0 = MUL.clone().multiplyScalar(0.6)
        for (let j = 0; j < NS; j++) {
          // mulch bed: dark at the root crown, lighter mid-bed, shaded again under the lip
          tri(ctr, fv(0, j + 1), fv(0, j), cc0, fc(0, j + 1), fc(0, j), UP)
          for (let ri = 0; ri < RINGS.length - 1; ri++) {
            tri(fv(ri, j), fv(ri, j + 1), fv(ri + 1, j + 1), fc(ri, j), fc(ri, j + 1), fc(ri + 1, j + 1), UP)
            tri(fv(ri, j), fv(ri + 1, j + 1), fv(ri + 1, j), fc(ri, j), fc(ri + 1, j + 1), fc(ri + 1, j), UP)
          }
          // lip: shaded inner face down to the mulch, worn top, short outer face onto the slab
          const [ix0, iz0] = pt(j, 1), [ix1, iz1] = pt((j + 1) % NS, 1), [ox0, oz0] = pt(j, LIP), [ox1, oz1] = pt((j + 1) % NS, LIP)
          const mx = (ix0 + ix1) / 2 - cx, mz = (iz0 + iz1) / 2 - cz, ml = Math.hypot(mx, mz) || 1
          const IN: V3 = [-mx / ml, 0, -mz / ml], OUTN: V3 = [mx / ml, 0, mz / ml]
          const wl = WALL.clone().multiplyScalar(0.85 + 0.15 * mott[2][j]), wt = WALL.clone().multiplyScalar(1.25)
          tri([ix0, YM, iz0], [ix1, YM, iz1], [ix1, YT, iz1], wl, wl, wt, IN)
          tri([ix0, YM, iz0], [ix1, YT, iz1], [ix0, YT, iz0], wl, wt, wt, IN)
          const lt = LIPC.clone().multiplyScalar(0.94 + 0.08 * mott[1][j]), le = LIPC.clone().multiplyScalar(0.88)
          tri([ix0, YT, iz0], [ix1, YT, iz1], [ox1, YT, oz1], le, le, lt, UP)
          tri([ix0, YT, iz0], [ox1, YT, oz1], [ox0, YT, oz0], le, lt, lt, UP)
          tri([ox0, YS, oz0], [ox1, YS, oz1], [ox1, YT, oz1], OUT, OUT, OUT, OUTN)
          tri([ox0, YS, oz0], [ox1, YT, oz1], [ox0, YT, oz0], OUT, OUT, OUT, OUTN)
        }
        const vg = ground.p.length / 3
        ground.add({ p: P, n: N, uv: new Array((P.length / 3) * 2).fill(0), count: P.length / 3 }, new THREE.Matrix4(), '#ffffff')
        for (let i = 0; i < C.length; i++) ground.c[vg * 3 + i] = C[i]
        blob(bx, YM + 0.009, bz, tr * 3.4, tr * 3.4, 0.42) // mulch contact shade hugging the trunk
      }
      // crown: forked leaders splay into a broad umbrella; tips flatten outward
      const branch = (p: THREE.Vector3, d: THREE.Vector3, len: number, rad: number, depth: number) => {
        const e = p.clone().addScaledVector(d, len)
        if (!region(e.x, Math.max(e.y, 2.6), e.z) || e.y > yCap) { if (p.y > 3) tips.push({ p: p.clone(), d }); return }
        const vB = plain.p.length / 3
        lim(p, e, rad)
        if (garden) fx52Limb(vB, p, e, rad, tr * 0.62) // FX52-BARK-TONE: branching tonal variation (no stream draws)
        if (depth === 0) { tips.push({ p: e, d }); return }
        if (rad > 0.07) knot(e, rad * 0.82) // branch collar where the next fork splits off
        const kids = depth === 2 && q() < 0.35 ? 3 : 2
        for (let j = 0; j < kids; j++) {
          const nd = d.clone().add(new V3n(Q(-0.65, 0.65), Q(-0.12, 0.3), Q(-0.65, 0.65)))
          nd.y *= 0.82 // spreading, wider than tall
          branch(e, nd.normalize(), len * Q(0.6, 0.78), rad * 0.66, depth - 1)
        }
      }
      for (const a0 of az) {
        const a = a0 + Q(-0.3, 0.3), tilt = Q(0.5, 0.8)
        const d = new V3n(Math.cos(a) * Math.sin(tilt), Math.cos(tilt), Math.sin(a) * Math.sin(tilt))
        // secondary fork a little above the main one for varied, forked silhouettes
        const p = q() < 0.4 ? fork.clone().addScaledVector(d, 0.5 * k) : fork.clone()
        // AVENUE-BARK: tapered sleeve easing each leader out of the fork collar (no stream draws)
        if (nearT) plain.add(SLEEVE, seg(fork.clone().addScaledVector(d, -0.08 * k), fork.clone().addScaledVector(d, 0.6 * k), tr * 1.7), barkC)
        if (!p.equals(fork)) { lim(fork, p, tr * 0.7); knot(p, tr * 0.6) }
        branch(p, d, Q(2.2, 2.7) * k, tr * 0.62, far ? 2 : 3)
      }
      shadeBark(v0, g0, forkH, bx * 1.3 + bz * 0.7) // all of this tree's bark is in `plain` from v0 on
      // trusses: broad squat ico flower clumps round each tip, overlapping at different heights into a spreading canopy
      const per = (far ? 5 : 4) + (left ? 1 : 0)
      const clusters: THREE.Vector3[] = []
      for (const { p, d } of tips) {
        const c = p.clone().addScaledVector(d, 0.25)
        let hit = 0
        for (let j = 0; j < per; j++) {
          const o = new V3n(Q(-0.6, 0.6), Q(-0.25, 0.55), Q(-0.6, 0.6)).multiplyScalar(k)
          const x = c.x + o.x, y = c.y + o.y, z = c.z + o.z
          if (!crownOK(x, y, z)) continue
          const up = THREE.MathUtils.clamp((o.y + 0.25) / 0.8, 0, 1)
          const col = new THREE.Color(qp(pal)).multiplyScalar(Q(0.78, 0.92) + 0.2 * up)
          // broad, squat, asymmetric flower clump (wider than tall, gently tilted) — no upright cones
          const sx = Q(0.42, 0.62) * k, sz = Q(0.36, 0.55) * k
          // FLOWER-CLUMPS: clumps beside the balcony's left go to the discarded bag (same `q` draws) and become a spray
          const fb = sprayZone(x, z) ? SINK : foliage
          puff(fb, x, y, z, sx * cs, Q(0.22, 0.34) * k * cs, sz * cs, q() * 6.28, Q(-0.18, 0.18), Q(-0.18, 0.18), col, far ? 7 : 11)
          // overlapping side lobe at a different height/yaw for an irregular, spreading outline
          const la = q() * 6.28, lx = x + Math.cos(la) * sx * 0.7, lz = z + Math.sin(la) * sz * 0.7, ly = y + Q(-0.12, 0.1) * k
          if (crownOK(lx, ly, lz)) puff(fb, lx, ly, lz, Q(0.3, 0.44) * k * cs, Q(0.18, 0.28) * k * cs, Q(0.28, 0.4) * k * cs, q() * 6.28, Q(-0.2, 0.2), Q(-0.2, 0.2), new THREE.Color(qp(pal)).multiplyScalar(Q(0.74, 0.98)), far ? 4 : 5)
          // AVENUE-SILHOUETTE: small sprays off the clump rim (outward from the tip) break the faceted outline
          if (outer && avEdge < AV_EDGE && av() < 0.65) {
            const hd = new V3n(o.x, 0, o.z)
            if (hd.lengthSq() < 1e-4) hd.set(d.x, 0, d.z)
            if (hd.lengthSq() < 1e-4) hd.set(1, 0, 0)
            hd.normalize()
            const rim = new V3n(x, y, z).addScaledVector(hd, Math.max(sx, sz) * cs * 0.4)
            avEdge += avSpray(rim, hd, 0.36 * k, col, k, Math.min(2, AV_EDGE - avEdge))
          }
          // small pale-lavender highlight sitting on the sunlit top
          if (q() < 0.22) puff(fb, x + Q(-0.15, 0.15) * k, y + 0.16 * k, z + Q(-0.15, 0.15) * k, Q(0.12, 0.2) * k * 1.6, 0.08 * k, Q(0.12, 0.2) * k * 1.6, q() * 6.28, 0, 0, new THREE.Color(PALE), 2)
          if (q() < 0.6) puffDark(fb, x + Q(-0.15, 0.15), y - 0.2 * k, z + Q(-0.15, 0.15), 0.34 * k, 0.16 * k, 0.3 * k, new THREE.Color(qp(pal)).multiplyScalar(0.66), q() * 6.28) // darker inner foliage
          if (fb === SINK) terminalSpray(p, x, y, z, Math.max(sx, sz), col, barkC, k)
          if (garden) blossom.push(new V3n(x, y, z)) // CROWN-DENSITY: occupied crown volume (no stream draws)
          hit++
        }
        // AVENUE-SILHOUETTE: nodding terminal spray on a fine drooping twig at the branch tip, so the stick ends never
        // poke out bare (also covers tips whose clumps were all clipped)
        if (outer && avTip < AV_TIP) {
          const e = p.clone().addScaledVector(d, 0.26 * k)
          e.y -= 0.07 * k
          const tc = new THREE.Color(pal[Math.floor(av() * pal.length)]).multiplyScalar(AV(0.86, 1.04))
          const nT = avSpray(e, d, 0.42 * k, tc, k, Math.min(hit ? 2 : 3, AV_TIP - avTip))
          avTip += nT
          if (nT && crownOK(e.x, e.y, e.z)) plain.add(TAPER, seg(p, e, 0.032 * k), barkC.clone().multiplyScalar(0.82))
        }
        if (hit && crownOK(c.x, c.y - 0.2, c.z)) {
          if (q() < 0.3) { const lx = c.x + Q(-0.3, 0.3), lz = c.z + Q(-0.3, 0.3), lc = qp(LEAFG), ly = q() * 6.28; (sprayZone(c.x, c.z) ? SINK : bags.bloom).add(T.plane, xf(lx, c.y - 0.25, lz, 0.6 * k, 0.3 * k, 1, ly, -1.25, 0), new THREE.Color(lc), 1, SP_LEAF) } // sparse fern-green new leaf
          clusters.push(c)
        }
      }
      // CROWN-DENSITY: irregular fern leaf fans filling the long bare terminal gaps, hung below the lavender clumps
      if (garden) {
        let nF = 0
        for (const [a, b, rad] of limbs) {
          if (nF >= CD_MAX) break
          if (rad > 0.08 * k) continue // trunk / scaffold wood stays bare
          const L0 = a.distanceTo(b)
          if (L0 < 0.7 * k) continue // short twigs: their tip clumps already cover them
          const hd = new V3n(b.x - a.x, 0, b.z - a.z)
          if (hd.lengthSq() < 1e-4) hd.set(1, 0, 0)
          hd.normalize()
          const yawL = Math.atan2(-hd.z, hd.x), steps = Math.max(1, Math.floor(L0 / (0.55 * k)))
          for (let j = 0; j < steps && nF < CD_MAX; j++) {
            const t = THREE.MathUtils.clamp((j + 0.5 + CD(-0.2, 0.2)) / steps, 0.12, 0.92), skip = cd()
            const p = a.clone().lerp(b, t)
            if (skip < 0.3) continue // keep some open gaps (sky reads through the crown)
            if (blossom.some((c) => c.distanceTo(p) < 0.55 * k)) continue // already clothed by a clump
            const o = p.clone()
            o.y -= CD(0.08, 0.2) * k // fan hangs just below the wood / clumps
            if (!crownOK(o.x, o.y, o.z) || sprayZone(o.x, o.z)) continue
            const nL = cd() < 0.5 ? 3 : 2, side0 = cd() < 0.5 ? -1 : 1
            let placed = 0
            for (let i = 0; i < nL; i++) {
              const side = i === nL - 1 && nL === 3 ? 0 : i % 2 ? -side0 : side0 // alternate either side, odd one along
              const yaw = yawL + side * CD(0.55, 1.25) + CD(-0.3, 0.3)
              const w = CD(0.26, 0.38) * k, hgt = w * CD(0.42, 0.55)
              const dx = Math.cos(yaw), dz = -Math.sin(yaw)
              const cx = o.x + dx * w * 0.45, cy = o.y - w * CD(0.04, 0.12), cz = o.z + dz * w * 0.45 // rachis base on the fan origin
              const ex = o.x + dx * w * 0.95, ez = o.z + dz * w * 0.95
              if (!crownOK(cx, cy, cz) || !crownOK(ex, cy - w * 0.1, ez) || sprayZone(ex, ez)) continue
              const col = new THREE.Color(LEAFG[Math.floor(cd() * LEAFG.length)]).multiplyScalar(CD(0.78, 0.96)) // shaded under the trusses
              bags.bloom.add(T.plane, xf(cx, cy, cz, w, hgt, 1, CD(-0.3, 0.3), -Math.PI / 2 + CD(0.12, 0.42), yaw), col, 1, SP_LEAF)
              placed++
            }
            if (placed) nF++
          }
        }
      }
      // dappled shade: truss clusters + main limbs projected along the sun
      const gnd = (v: THREE.Vector3) => new V3n(v.x + SD.x * v.y, 0, v.z + SD.z * v.y)
      const zMin = garden ? BAL + 0.3 : -549.6 // ground decals: avenue stops at the house reveal, garden trees at the verandahs
      const shadeOK = (x: number, z: number) => z > zMin && Math.abs(z - FENCE) > 0.3 && !(z > -528.6 && Math.abs(x) > 9.6)
      for (const c of clusters) {
        const g = gnd(c)
        if (!shadeOK(g.x, g.z)) continue
        const sx = Q(1.0, 1.7) * k, sz = Q(0.8, 1.4) * k, al = Q(0.1, 0.18), yw = q() * 6.28 // same draws, same order
        const f = ownedFit(g.x, g.z, sx, sz, yw) // SHADE-BOUND
        if (false && f) blob(g.x, gy(g.x, g.z) + 0.013, g.z, sx * f * 1.5, sz * f * 1.5, al * 0.45, yw)
      }
      for (const [a, b, rad] of limbs) {
        if (rad < 0.06) continue
        const A2 = gnd(a), B2 = gnd(b), dx = B2.x - A2.x, dz = B2.z - A2.z
        // SHADE-BOUND: clip the strip (half-width 2.5 rad, ends overhang rad / 2) to the owned ground along its length
        const m = rad * 3
        let t0 = 0, t1 = 1
        for (const [p0, d, lim] of [[A2.z, dz, OWN_Z - m], [A2.x, dx, OWN_X - m], [-A2.x, -dx, OWN_X - m]] as const) {
          if (Math.abs(d) < 1e-9) { if (p0 > lim) t1 = -1; continue }
          const t = (lim - p0) / d
          if (d > 0) t1 = Math.min(t1, t); else t0 = Math.max(t0, t)
        }
        if (t1 <= t0) continue
        const L2 = Math.hypot(dx, dz) * (t1 - t0)
        const mx = A2.x + dx * (t0 + t1) / 2, mz = A2.z + dz * (t0 + t1) / 2
        if (L2 < 0.2 || !shadeOK(mx, mz)) continue
        decal.add(T.plane, xf(mx, gy(mx, mz) + 0.012, mz, L2 + rad, rad * 7, 1, 0, -Math.PI / 2, Math.atan2(-dz, dx)), '#000000', 0.11, LINE)
      }
      const cg = gnd(fork.clone().setY(5.5))
      if (shadeOK(cg.x, cg.z)) {
        const yw = q() * 6.28, f = ownedFit(cg.x, cg.z, 6.5 * k, 5.5 * k, yw) // SHADE-BOUND (same draw)
        if (false && f) blob(cg.x, gy(cg.x, cg.z) + 0.011, cg.z, 6.5 * k * f, 5.5 * k * f, 0.16, yw)
      }
      // petal litter: drifts under the crown, thinner on the carriageway, plus a faint lilac wash
      const nP = far ? 50 : 110
      for (let j = 0; j < nP; j++) {
        const t = tips.length ? tips[Math.floor(q() * tips.length)].p : fork
        const x = j < nP * 0.75 ? t.x + Q(-1.2, 1.2) : bx + Q(-3.5, 3.5), z = j < nP * 0.75 ? t.z + Q(-1.2, 1.2) : bz + Q(-3, 3)
        if (z < zMin || Math.abs(z - FENCE) < 0.3 || (z > -528.6 && Math.abs(x) > 9.6)) continue
        const g = gy(x, z)
        if (g === 0 && q() < 0.55) continue
        const s = Q(0.04, 0.085), col = q() < 0.15 ? new THREE.Color('#9a8aa6') : new THREE.Color(qp(pal)).multiplyScalar(Q(0.82, 1.02))
        const sz = s * Q(0.6, 0.9), yw = q() * 6.28 // same draws, same order
        if (z > OWN_Z - s || Math.abs(x) > OWN_X - s) continue // SHADE-BOUND: petal would lie off the owned ground
        foliage.add(T.plane, xf(x, g + 0.007, z, s, sz, 1, 0, -Math.PI / 2, yw), col)
      }
      for (let j = 0; j < 3; j++) {
        const x = bx + Q(-2.2, 2.2), z = bz + Q(-2, 2)
        if (z < zMin || Math.abs(z - FENCE) < 0.4 || (z > -528.6 && Math.abs(x) > 9.6)) continue
        const sx = Q(2.2, 3.6), sz = Q(1.6, 2.8), yw = q() * 6.28, al = Q(0.14, 0.22) // same draws, same order
        const f = ownedFit(x, z, sx, sz, yw) // SHADE-BOUND
        if (f) decal.add(T.plane, xf(x, gy(x, z) + 0.014, z, sx * f, sz * f, 1, 0, -Math.PI / 2, yw), '#9883c8', al, BLOB)
      }
    }

    const PI = Math.PI
    for (const s of [-1, 1]) {
      // approach street: footpath trunks at |x| 6.35 (kerb 4.6..4.9), crowns spread out over footpath + fences
      for (const z of [-511.8, -517.2, -522.6, -528.0])
        tree(s * 6.35 + Q(-0.12, 0.12), z + Q(-0.3, 0.3), Q(0.95, 1.08) * (s < 0 && z === -528.0 ? 1.08 : 1), 'z', [s > 0 ? 0 : PI, PI / 2, -PI / 2].map((a) => a + Q(-0.3, 0.3)), false, s < 0)
      // cross lane, approach side (north footpath)
      for (const x of [10.2, 16.6, 23, 29.4, 35.8, 42.2, 48.6, 55, 61.4, 67.8]) {
        const feature = s < 0 && x === 10.2 // corner tree at the left turn: the lilac signature
        tree(s * x + Q(-0.2, 0.2), -534.3 + Q(-0.12, 0.12), Q(0.94, 1.06) * (feature ? 1.15 : 1), 'x', [0, (2 * PI) / 3, (4 * PI) / 3].map((a) => a + q() * 2), x > 36, s < 0)
      }
      // cross lane, house side (nature strip, under the wires: V-pruned to either side of the aerial bundle)
      for (const x of [11.6, 23.6, 29.6, 35.4, 47, 53, 59, 71])
        tree(s * x + Q(-0.2, 0.2), -546.85, Q(0.9, 1.0), 'x', [PI / 2, -PI / 2, q() < 0.5 ? 0 : PI], x > 36, s < 0)
    }

    // neighbours' front gardens (z ~ -553, the old eucalyptus spots): mature flowering jacarandas whose tall,
    // varied crowns read over the street. Drawn after every avenue tree so the avenue's `q` draws are untouched.
    // Left-garden tree nudged out to x -9.4 to leave room for the left jacaranda's trunk at x -7.
    garden = true
    yCap = 13.6
    for (const [bx, bz, k] of [[-9.4, -553.4, 1.38], [13.4, -553.6, 1.5], [-21.5, -553.0, 1.62]] as const) {
      const a0 = q() * 1.57, n = k > 1.45 ? 5 : 4 // bigger trees carry an extra leader for a broader canopy
      tree(bx + Q(-0.15, 0.15), bz + Q(-0.15, 0.15), k * Q(0.96, 1.04), 'z', Array.from({ length: n }, (_, j) => a0 + (j * 2 * PI) / n), false, bx < 0)
    }
    garden = false
    yCap = 9.8
  }

  // (no street-name signage anywhere in the lane)

  // ========== TERRACE ROW ==========
  type Opts = { main?: boolean; brick: boolean; paint: string; trim: string; lace: string; door: string; mir: boolean; roof: string; bal: string }
  const glassPane = (x0: number, x1: number, y0: number, y1: number, z: number) => A(glass, x0, x1, y0, y1, z, z - 0.03, '#161b22')
  const STEEL = '#151617'

  const opening = (x0: number, x1: number, y0: number, y1: number, kind: 'win' | 'door' | 'fdoor' | 'open', o: Opts) => {
    const t = o.trim, zf = FZ
    if (o.main) {
      // exposed brick house: slim black steel reveal frame + darker brick lintel, no stucco dressings
      A(metal, x0 - 0.06, x0, y0, y1, zf, zf + 0.03, STEEL)
      A(metal, x1, x1 + 0.06, y0, y1, zf, zf + 0.03, STEEL)
      A(metal, x0 - 0.06, x1 + 0.06, y1, y1 + 0.06, zf, zf + 0.03, STEEL)
      A(brick, x0 - 0.14, x1 + 0.14, y1 + 0.06, y1 + 0.3, zf, zf + 0.02, '#a88c80')
      if (kind === 'win') A(metal, x0 - 0.1, x1 + 0.1, y0 - 0.06, y0, zf - 0.1, zf + 0.1, '#2a2b2c') // steel sill
      if (kind === 'win' && y0 >= FL) {
        // SASH-FLASHING (PM t49): the two outer first-floor black frames read flush with the brick (no sill, no drip
        // shadow). A modest weathered precast sill now sits under the steel sill, bedded 3 cm into the solid brick
        // below the opening and projecting 16 cm out from the face (exterior only, z > FZ), with a slim drip lip under
        // its nosing. Weathering baked into the vertex colours (lit top, shaded nosing, dark underside, soft grime
        // mottle); contact shade where the steel sill meets it, a drip shadow on the brick beneath and faint run-off at
        // the ends. Existing `plain` / `decal` bags (no new draws), no `r` draws; interior reveal + path untouched.
        const sx0 = x0 - 0.16, sx1 = x1 + 0.16, sT = y0 - 0.062, sB = y0 - 0.142, sF = zf + 0.16, xm = (x0 + x1) / 2
        const vSill = plain.p.length / 3
        A(plain, sx0, sx1, sB, sT, zf - 0.03, sF, '#948d84') // weathered sill block
        A(plain, sx0 + 0.01, sx1 - 0.01, sB - 0.012, sB, sF - 0.035, sF - 0.012, '#7d776f') // drip lip under the nosing
        shadePlain(vSill, (x, y, z, nx, ny, nz) => {
          const mott = 1 + 0.05 * Math.sin(x * 23.1 + z * 7.3) * Math.sin(x * 9.7 - y * 31.0)
          const face = ny > 0.5 ? 1.02 : ny < -0.5 ? 0.6 : nz > 0.5 ? 0.88 : Math.abs(nx) > 0.5 ? 0.82 : 1
          const grime = ny > 0.5 ? 1 - 0.1 * Math.exp(-Math.max(0, z - zf - 0.1) / 0.03) : 1 // dirt banked against the steel
          return face * mott * grime
        })
        aoFloor(x0 - 0.1, x1 + 0.1, zf + 0.06, zf + 0.14, sT + 0.003, 0.32) // contact where the steel sill sits on it
        aoWall(xm, sB, zf + 0.012, sx1 - sx0 + 0.08, 0.34, 0, 0.42) // drip shadow on the brick (upper half inside the sill)
        for (const ex of [sx0 + 0.05, sx1 - 0.05]) aoWall(ex, sB - 0.26, zf + 0.011, 0.07, 0.5, 0, 0.12, true) // faint run-off
      }
    } else {
      // architrave jambs + hood + sill (stucco dressings)
      A(plain, x0 - 0.14, x0, y0, y1, zf, zf + 0.05, t)
      A(plain, x1, x1 + 0.14, y0, y1, zf, zf + 0.05, t)
      A(plain, x0 - 0.22, x1 + 0.22, y1, y1 + 0.16, zf, zf + 0.09, t)
      A(plain, x0 - 0.28, x1 + 0.28, y1 + 0.16, y1 + 0.24, zf, zf + 0.15, t)
    }
    if (kind === 'win') {
      if (!o.main) {
        A(plain, x0 - 0.18, x1 + 0.18, y0 - 0.1, y0, zf - 0.12, zf + 0.12, t) // sill
        for (const yy of [y0 - 0.38, y0 - 0.2]) A(plain, x0 + 0.05, x0 + 0.13, yy, yy + 0.16, zf, zf + 0.06, t)
        for (const yy of [y0 - 0.38, y0 - 0.2]) A(plain, x1 - 0.13, x1 - 0.05, yy, yy + 0.16, zf, zf + 0.06, t)
      }
      // main house first-floor sashes: no opaque pane (true see-through opening to the blossom outside)
      if (!(o.main && y0 >= FL)) {
        // WINDOW-GLAZING (PM t48): closed windows only (never the open first-floor sashes or the centre entry).
        // The pane moves to the `glaze` bag, whose shader reflects a sky gradient + broken jacaranda canopy band
        // along the true view-reflection ray (Fresnel weighted, so it shifts with the camera). Soft contact
        // shadows where the frame / meeting rail / glazing bar meet the glass, a broader head-reveal shade and a
        // sill contact line give the pane depth. Deterministic per-pane tint (no `r` draws).
        const hv = Math.sin(x0 * 12.9898 + y0 * 78.233) * 43758.5453, hf = hv - Math.floor(hv)
        A(glaze, x0, x1, y0, y1, zf - 0.17, zf - 0.2, new THREE.Color('#2b343d').multiplyScalar(0.9 + 0.2 * hf))
        const gz = zf - 0.168, xm = (x0 + x1) / 2, ymg = (y0 + y1) / 2, iw = x1 - x0 - 0.12
        aoWall(xm, y1 - 0.07, gz, iw, 0.16, 0, 0.45) // under the head rail
        aoWall(xm, y1 - 0.07, gz + 0.0005, iw, o.main ? 0.7 : 0.5, 0, o.main ? 0.24 : 0.16) // head reveal (+ balcony slab over the main window)
        for (const ex of [x0 + 0.06, x1 - 0.06]) aoWall(ex, ymg, gz, 0.1, y1 - y0 - 0.14, 0, 0.3, true) // jamb stiles
        aoWall(xm, ymg - 0.04, gz, iw, 0.12, 0, 0.3) // below the meeting rail (lower sash sits in front)
        aoWall(xm, y0 + 0.07, gz, iw, 0.08, 0, 0.2) // bottom rail
        aoWall(xm + 0.03, (ymg + y1) / 2, gz, 0.06, y1 - ymg - 0.1, 0, 0.18, true) // glazing bar, cast a touch right
        aoFloor(x0, x1, zf - 0.02, zf - 0.18, y0 + 0.003, 0.35) // frame foot on the sill
      }
      const ym = (y0 + y1) / 2, fc = o.main ? STEEL : '#2b2926' // dark frames: black steel (centre) / deep charcoal sashes (neighbours)
      A(plain, x0, x1, y0, y0 + 0.07, zf - 0.2, zf - 0.1, fc)
      A(plain, x0, x1, y1 - 0.07, y1, zf - 0.2, zf - 0.1, fc)
      A(plain, x0, x0 + 0.06, y0, y1, zf - 0.2, zf - 0.1, fc)
      A(plain, x1 - 0.06, x1, y0, y1, zf - 0.2, zf - 0.1, fc)
      A(plain, x0, x1, ym - 0.04, ym + 0.04, zf - 0.16, zf - 0.08, fc) // meeting rail (lower sash in front)
      A(plain, (x0 + x1) / 2 - 0.02, (x0 + x1) / 2 + 0.02, ym, y1, zf - 0.19, zf - 0.15, fc)
    } else if (kind === 'door' || kind === 'fdoor') {
      const fan = kind === 'door' ? 0.42 : 0.36
      glassPane(x0, x1, y1 - fan, y1, zf - 0.17)
      A(plain, x0, x1, y1 - fan - 0.06, y1 - fan, zf - 0.2, zf - 0.08, o.main ? STEEL : '#2b2926')
      const dz = zf - 0.15
      if (kind === 'door' && o.main) {
        // honey-toned timber door: flush leaf with vertical grooves, black pull
        const top = y1 - fan - 0.06
        A(plain, x0, x1, y0, top, dz, dz - 0.06, o.door)
        for (let xx = x0 + 0.125; xx < x1 - 0.06; xx += 0.125) A(plain, xx - 0.006, xx + 0.006, y0 + 0.04, top - 0.04, dz + 0.004, dz - 0.01, '#8a5e2a')
        A(metal, x1 - 0.17, x1 - 0.14, y0 + 0.75, y0 + 1.45, dz + 0.05, dz + 0.02, STEEL)
        // COURT-ENTRY (t47.5): seen through the palisade bars the leaf read as one solid yellow rectangle filling the
        // brick hole. The door now sits in a dark reveal: warm-charcoal linings on the jambs + head from the steel face
        // frame back to the leaf (darker deeper in), a dark timber frame stop 1.5 cm proud of the leaf so its edges read
        // recessed, a fitted hardwood threshold with a lit nosing under the leaf, standoffs seating the pull on the leaf,
        // and soft contact shadows where the stop / threshold meet the leaf. Existing `plain` / `metal` / `decal` bags,
        // no `r` draws, no lights or fill terms touched (entry stays warm and subdued); no lettering or numbers.
        const REV = '#2e2925', STOP = '#3b2a1d', TH = '#5a4a3d', xm = (x0 + x1) / 2, ty = y0 + 0.025
        const vRev = plain.p.length / 3
        A(plain, x0, x0 + 0.025, y0, y1, zf - 0.004, dz, REV) // left jamb lining
        A(plain, x1 - 0.025, x1, y0, y1, zf - 0.004, dz, REV) // right jamb lining
        A(plain, x0, x1, y1 - 0.025, y1, zf - 0.004, zf - 0.17, REV) // head lining (down to the fanlight glass)
        shadePlain(vRev, (_x, _y, z, _nx, ny) => (1 - (0.3 * (zf - z)) / (zf - dz)) * (ny < -0.5 ? 0.8 : 1))
        const vStop = plain.p.length / 3
        A(plain, x0, x0 + 0.045, ty, top, dz + 0.015, dz - 0.06, STOP) // jamb stops (leaf edges sit behind them)
        A(plain, x1 - 0.045, x1, ty, top, dz + 0.015, dz - 0.06, STOP)
        A(plain, x0, x1, top - 0.045, top, dz + 0.015, dz - 0.06, STOP) // head stop under the transom bar
        shadePlain(vStop, (_x, _y, _z, nx, ny) => (Math.abs(nx) > 0.5 ? 0.82 : ny < -0.5 ? 0.75 : 1))
        const vTh = plain.p.length / 3
        A(plain, x0, x1, y0, ty, zf + 0.035, dz - 0.01, TH) // fitted threshold across the reveal, nosing over the step
        shadePlain(vTh, (_x, _y, _z, _nx, ny, nz) => (ny > 0.5 ? 1.05 : nz > 0.5 ? 0.85 : 0.7))
        for (const y of [y0 + 0.8, y0 + 1.4]) A(metal, x1 - 0.163, x1 - 0.147, y, y + 0.02, dz + 0.02, dz - 0.002, STEEL) // pull standoffs
        A(metal, x1 - 0.18, x1 - 0.13, y0 + 0.62, y0 + 0.72, dz + 0.006, dz - 0.002, '#1c1d1e') // plain lock plate (no keyway marks)
        // contact shadows on the leaf behind the stops + on the threshold in front of the leaf
        for (const ex of [x0 + 0.045, x1 - 0.045]) aoWall(ex, (ty + top) / 2, dz + 0.003, 0.1, top - ty, 0, 0.4, true)
        aoWall(xm, top - 0.045, dz + 0.003, x1 - x0, 0.12, 0, 0.42)
        aoFloor(x0, x1, dz + 0.07, dz - 0.01, ty + 0.002, 0.35)
        aoFloor(x0, x1, zf + 0.03, zf - 0.05, ty + 0.002, 0.25) // under the steel face frame
      } else if (kind === 'door') {
        A(plain, x0, x1, y0, y1 - fan - 0.06, dz, dz - 0.06, o.door)
        for (const [a, b] of [[0.12, 0.48], [0.52, 0.88]]) for (const [c, d] of [[0.1, 0.42], [0.5, 0.95]]) {
          const xa = x0 + (x1 - x0) * a, xb = x0 + (x1 - x0) * b, h = y1 - fan - 0.06 - y0, ya = y0 + h * c, yb = y0 + h * d
          A(plain, xa, xb, ya, yb, dz + 0.02, dz, o.door)
        }
        Sp(metal, x1 - 0.14, y0 + 1.0, dz + 0.05, 0.06, 0.06, 0.06, '#b08d48', T.sph)
        A(metal, (x0 + x1) / 2 - 0.12, (x0 + x1) / 2 + 0.12, y0 + 1.25, y0 + 1.29, dz + 0.01, dz + 0.03, '#b08d48')
      } else {
        const xm = (x0 + x1) / 2, top = y1 - fan - 0.06
        glassPane(x0, x1, y0 + 0.85, top, dz + 0.01)
        A(plain, x0, x1, y0, y0 + 0.85, dz, dz - 0.05, o.door)
        for (const [xa, xb] of [[x0, x0 + 0.07], [xm - 0.04, xm + 0.04], [x1 - 0.07, x1]]) A(plain, xa, xb, y0, top, dz + 0.03, dz - 0.05, o.door)
        A(plain, x0, x1, top - 0.07, top, dz + 0.03, dz - 0.05, o.door)
        for (const xx of [(x0 + xm) / 2, (xm + x1) / 2]) A(plain, xx - 0.015, xx + 0.015, y0 + 0.85, top, dz + 0.025, dz, o.door)
      }
    }
  }

  const wingWall = (bx: number, paint: string) => {
    A(plain, bx - 0.2, bx + 0.2, 0, 7.6, BAL, FZ, paint)
    // stucco consoles + scroll at top of wing wall
    A(plain, bx - 0.26, bx + 0.26, 2.55, 3.05, BAL + 0.16, BAL - 0.05, paint)
    A(plain, bx - 0.24, bx + 0.24, 2.4, 2.55, BAL + 0.08, BAL - 0.05, paint)
    A(plain, bx - 0.28, bx + 0.28, 7.6, 7.75, BAL + 0.12, FZ, paint)
    A(plain, bx - 0.22, bx + 0.22, 7.2, 7.6, BAL + 0.1, BAL - 0.1, paint)
    Sp(plain, bx, 7.82, BAL + 0.2, 0.36, 0.24, 0.36, paint, T.sph)
    // vermiculated panel lines
    for (const y of [1.0, 4.6, 6.6]) A(plain, bx - 0.21, bx + 0.21, y, y + 0.05, BAL + 0.5, FZ + 0.3, paint)
    A(plain, bx - 0.22, bx + 0.22, 0, 0.45, BAL + 0.02, FZ, '#8c8273')
    aoWall(bx, 0.3, BAL + 0.03, 1.1, 0.6, 0, 0.35)
    // party firewall above the roof + chimney
    for (const [za, ya, zb, yb] of [[FZ - 0.3, 8.4, -566.2, 10.75], [-566.2, 10.75, -572, 7.9]]) {
      const len = Math.hypot(zb - za, yb - ya)
      Bx(brick, bx, (ya + yb) / 2, (za + zb) / 2, 0.42, 0.7, len, '#f2e6dc', 0, Math.atan2(-(yb - ya), zb - za))
      Bx(plain, bx, (ya + yb) / 2 + 0.38, (za + zb) / 2, 0.5, 0.07, len, '#cbc3b3', 0, Math.atan2(-(yb - ya), zb - za))
    }
    A(brick, bx - 0.45, bx + 0.45, 9.5, 12.2, -565.6, -567.6, '#efe0d4')
    A(brick, bx - 0.52, bx + 0.52, 11.75, 11.95, -565.5, -567.7, '#efe0d4')
    A(plain, bx - 0.55, bx + 0.55, 12.2, 12.35, -565.45, -567.75, '#cdc4b4')
    for (const dz of [-0.55, 0, 0.55]) { Cy(plain, bx, 12.6, -566.6 + dz, 0.11, 0.5, '#b0623f'); Cy(plain, bx, 12.88, -566.6 + dz, 0.14, 0.06, '#a4583a') }
  }

  // ---- centre house: plain party walls either side of the balcony (no stucco wing walls / scrolls) ----
  const MAINB = '#d6c3b8' // weathered red-brown exposed brick tint
  const sideWall = (bx: number) => {
    const low = bx < 0 ? 2.3 : 2.1 // left: top of the apricot courtyard wall, right: top of the corrugated fence
    if (bx < 0) {
      // left wing wall partly opened in the upper storey so the left sash looks past it into the blossom
      A(brick, bx - 0.2, bx + 0.2, low, 3.95, BAL, FZ, MAINB)
      A(brick, bx - 0.2, bx + 0.2, 3.95, 6.7, -559.5, FZ, MAINB) // slim back pier against the facade
      A(brick, bx - 0.2, bx + 0.2, 6.7, 7.1, BAL, FZ, MAINB) // lintel course
      A(plain, bx - 0.22, bx + 0.22, 3.95, 4.0, BAL - 0.02, -559.5, '#8d8780') // sill coping
    } else A(brick, bx - 0.2, bx + 0.2, low, 7.1, BAL, FZ, MAINB)
    A(brick, bx - 0.2, bx + 0.2, 6.9, 8.4, FZ, FZ - 0.6, MAINB)
    A(plain, bx - 0.24, bx + 0.24, 7.1, 7.16, BAL - 0.02, FZ, '#8d8780') // flat coping
    aoWall(bx, low + 0.25, BAL + 0.02, 0.4, 0.5, 0, 0.25)
    // party firewall above the neighbour's roof line (deepened so it closes over the lower corrugated roof)
    // PARTY-COPING (PM t49): the firewall tops read as raw cut blocks - the old flat cap floated at a fixed vertical lift
    // (the back-slope brick poked through it), the two slope boxes left an open V notch at the apex, the front springing
    // was a bare slanted cut, and neither roof had junction flashing. Now a recessed mortar bed + thin weathered coping
    // (slight crown, cross joints) is seated on the true brick top of each slope, a brick infill + saddle stone closes
    // the apex, a kneeler stone covers the front springing, and both roofs get junction flashing against the wall faces
    // (apron dressed over the roof with a turned-down lip, upstand, counter-flashing bead, ridge saddle): galvanised on
    // the main roof (`metal`), lead on the neighbour's slate (`plain`). Weathering baked into vertex colours. Existing
    // bags only, no `r` draws; the main roof sheets / ridge are untouched (everything sits on or against the walls).
    const sg = Math.sign(bx), COP = '#bfb7a9', BED = '#6c665f', JNT = '#8e887d'
    const vCop = plain.p.length / 3
    for (const [za, ya, zb, yb] of [[FZ - 0.3, 8.4, -566.2, 10.75], [-566.2, 10.75, -572, 7.9]]) {
      const len = Math.hypot(zb - za, yb - ya), th = Math.atan2(-(yb - ya), zb - za)
      Bx(brick, bx, (ya + yb) / 2 - 0.45, (za + zb) / 2, 0.42, 1.6, len, '#eadbd0', 0, th)
      const ny = -(zb - za) / len, nz = (yb - ya) / len, uy = (yb - ya) / len, uz = (zb - za) / len
      const tb = 0.8 - 0.45 * ny // true brick top: perpendicular offset from the line (box centre sits 0.45 below it)
      const put = (o: number, a: number, sx: number, sy: number, sz: number, col: string) =>
        Bx(plain, bx, (ya + yb) / 2 + ny * o + uy * a, (za + zb) / 2 + nz * o + uz * a, sx, sy, sz, col, 0, th)
      put(tb + 0.006, 0, 0.4, 0.012, len, BED) // recessed mortar bed: dark shadow line under the coping
      put(tb + 0.042, 0, 0.5, 0.06, len, COP) // thin coping slab, 4 cm drip overhang each side
      put(tb + 0.078, 0, 0.36, 0.016, len, COP) // weathered crown (2 mm into the slab: no coplanar faces)
      for (let a = 0.6; a < len - 0.3; a += 0.6) put(tb + 0.042, a - len / 2, 0.504, 0.064, 0.012, JNT) // cross joints
    }
    A(brick, bx - 0.2, bx + 0.2, 10.25, 11.08, -565.88, -566.58, '#eadbd0') // apex infill (closes the V notch)
    A(plain, bx - 0.26, bx + 0.26, 11.06, 11.24, -565.98, -566.44, COP) // apex saddle stone
    A(plain, bx - 0.19, bx + 0.19, 11.24, 11.27, -566.06, -566.36, COP)
    A(plain, bx - 0.235, bx + 0.235, 8.4, 8.84, FZ + 0.02, FZ - 0.56, COP) // kneeler over the front springing
    A(plain, bx - 0.26, bx + 0.26, 8.84, 8.9, FZ + 0.05, FZ - 0.58, COP) // kneeler cap
    shadePlain(vCop, (x, y, z, nx, ny) => {
      const mott = 1 + 0.06 * Math.sin(z * 4.7 + x * 13.1) * Math.sin(z * 1.9 - y * 3.3) // lichen / grime patches
      return (ny > 0.5 ? 1 : ny < -0.5 ? 0.58 : Math.abs(nx) > 0.5 ? 0.84 : 0.78) * mott
    })
    // roof junction flashing along a roof slope line against the wall face xF (d: direction from the wall over the roof)
    const flash = (bag: Bag, xF: number, d: number, za: number, ya: number, zb: number, yb: number, t0: number, off: number, lip: number, col: string, dark: string) => {
      const len = Math.hypot(zb - za, yb - ya), th = Math.atan2(-(yb - ya), zb - za)
      const ny = -(zb - za) / len, nz = (yb - ya) / len, L = len * (1 - t0), tm = (t0 + 1) / 2
      const cy = ya + (yb - ya) * tm, cz = za + (zb - za) * tm
      const put = (x: number, o: number, sx: number, sy: number, c: string) => Bx(bag, x, cy + ny * o, cz + nz * o, sx, sy, L, c, 0, th)
      put(xF + d * 0.075, off + 0.006, 0.15, 0.012, col) // apron over the roof surface
      put(xF + d * 0.144, off - lip / 2 + 0.004, 0.012, lip + 0.008, col) // dressed-down lip
      put(xF + d * 0.007, off + 0.1, 0.012, 0.2, col) // upstand against the brick
      put(xF + d * 0.012, off + 0.19, 0.024, 0.03, dark) // counter-flashing bead tucked over it
    }
    const bake = (bag: Bag, from: number) => {
      const P = bag.p, N = bag.n, C = bag.c
      for (let i = from; i < P.length / 3; i++) {
        const nny = N[i * 3 + 1], k = (nny > 0.5 ? 1 : nny < -0.5 ? 0.6 : 0.86) * (1 + 0.04 * Math.sin(P[i * 3 + 2] * 3.1 + P[i * 3 + 1] * 5.7))
        C[i * 3] *= k; C[i * 3 + 1] *= k; C[i * 3 + 2] *= k
      }
    }
    const xIn = bx - sg * 0.21, xOut = bx + sg * 0.21
    const vMf = metal.p.length / 3
    for (const [za, ya, zb, yb, t0] of [[FZ + 0.5, 6.95, -566.2, 9.9, 0.5 / 6.7], [-566.2, 9.9, -572, 7.5, 0]])
      flash(metal, xIn, -sg, za, ya, zb, yb, t0, 0.056, 0.022, '#a2a6a9', '#7f8386') // clears the corrugation crests
    Bx(metal, xIn - sg * 0.007, 10.05, -566.2, 0.012, 0.2, 0.24, '#a2a6a9') // ridge saddle
    bake(metal, vMf)
    const vLd = plain.p.length / 3
    for (const [za, ya, zb, yb] of [[FZ - 0.3, 8.0, -566.2, 10.4], [-566.2, 10.4, -572, 7.6]])
      flash(plain, xOut, sg, za, ya, zb, yb, 0, 0.072, 0.012, '#6a6e70', '#55595b') // lead on the neighbour's slate
    Bx(plain, xOut + sg * 0.007, 10.555, -566.2, 0.012, 0.21, 0.26, '#6a6e70') // ridge saddle
    bake(plain, vLd)
  }

  /** exposed brick face built brick-by-brick (one quad per brick over a mortar core); face normal +x (s=1) or -x (s=-1) */
  const brickFaceX = (xFace: number, s: number, z0: number, z1: number, y0: number, y1: number, cols: readonly string[]) => {
    const BL = 0.23, BH = 0.076, J = 0.01
    let row = 0
    for (let y = y0 + J; y + BH <= y1 + 0.001; y += BH + J, row++) {
      for (let z = z0 - (row % 2 ? (BL + J) / 2 : 0); z > z1; z -= BL + J) {
        const za = Math.min(z, z0 - J * 0.5), zb = Math.max(z - BL, z1 + J * 0.5)
        if (za - zb < 0.04) continue
        const c = new THREE.Color(pick(cols)).multiplyScalar(R(0.86, 1.06) * (y < 0.45 ? 0.84 : 1)) // damp-darkened base courses
        plain.add(T.plane, xf(xFace + s * 0.006, y + BH / 2, (za + zb) / 2, za - zb, BH, 1, s > 0 ? Math.PI / 2 : -Math.PI / 2), c)
      }
    }
  }

  // POT-FOLIAGE (PM t48): the door + balcony pots read as identical bright green polygon balls. Each pot now carries a
  // layered rosette of keeled leaves instanced from three shared curl templates (upright heart / arching mid tier /
  // drooping outer tier that drapes over a rolled rim), golden-angle spiral with per-leaf jitter, two leaf habits
  // (broad dark glossy vs narrow arching) so neighbouring pots differ. A dark core hides the sunken soil; deep shaded
  // centres, rim contact where leaves rest on the lip, darker undersides below the rim and warmer sunlit tips are baked
  // into the vertex colours. Opaque double-sided tris in the existing `foliage` / `plain` bags (no new draws); own
  // per-pot seed, the shared stream `r` is untouched.
  const leafTpl = (curl: number, pw: number, segs = 5): Tpl => {
    const p: number[] = [], n: number[] = []
    const rows: number[][][] = [], perps: number[][] = []
    let y = 0, z = 0
    for (let i = 0; i <= segs; i++) {
      const t = i / segs, th = curl * (Math.PI / 2) * Math.pow(t, pw), ty = Math.cos(th), tz = Math.sin(th)
      const w = 0.5 * Math.pow(Math.sin(Math.PI * Math.pow(t, 0.8)), 0.85) + 0.04 * (1 - t), k = 0.07 * w // lanceolate, folded on the midrib
      rows.push([[-w, y, z], [0, y + tz * k, z - ty * k], [w, y, z]])
      perps.push([0, -tz, ty])
      const thm = curl * (Math.PI / 2) * Math.pow(Math.min(1, t + 0.5 / segs), pw)
      y += Math.cos(thm) / segs; z += Math.sin(thm) / segs
    }
    const tri = (a: number[], b: number[], c: number[], nn: number[]) => { for (const v of [a, b, c]) { p.push(v[0], v[1], v[2]); n.push(nn[0], nn[1], nn[2]) } }
    for (let i = 0; i < segs; i++) {
      const [L0, M0, R0] = rows[i], [L1, M1, R1] = rows[i + 1], f = perps[i], b = [0, -f[1], -f[2]]
      tri(L0, M0, M1, f); tri(L0, M1, L1, f); tri(M0, R0, R1, f); tri(M0, R1, M1, f)
      tri(L0, M1, M0, b); tri(L0, L1, M1, b); tri(M0, R1, R0, b); tri(M0, M1, R1, b)
    }
    return { p, n, uv: new Array((p.length / 3) * 2).fill(0), count: p.length / 3 }
  }
  const POTLEAF = [leafTpl(0.22, 1.3), leafTpl(0.6, 1.8), leafTpl(1.05, 2.4)]
  const POTPAL = [['#2f5a2a', '#3a6a2e', '#2b5227', '#44703a', '#35602c'], ['#4a7434', '#567e3a', '#3f6a2e', '#62874a', '#4f7a3a']]
  const _pq = new THREE.Quaternion(), _pe = new THREE.Euler(), _pp = new THREE.Vector3(), _ps = new THREE.Vector3()
  /** potted plant: pot body from yb to yb+potH, foliage rosette; `wall` holds leaves back from the facade behind (-z) */
  const potPlant = (px: number, yb: number, pz: number, potH: number, potCol: THREE.ColorRepresentation, seed: number, habit: number, gY: number, wall = false) => {
    const pr = rng(seed), PR = (a: number, b: number) => a + (b - a) * pr(), sst = THREE.MathUtils.smoothstep
    const potR = 0.2, top = yb + potH, broad = habit === 0, pal = POTPAL[habit]
    const vPot = plain.p.length / 3
    Cy(plain, px, yb + potH / 2, pz, potR, potH, potCol)
    plain.add(T.torus, xf(px, top, pz, 2 * (potR + 0.008), 2 * (potR + 0.008), 0.65, 0, Math.PI / 2), new THREE.Color(potCol).multiplyScalar(0.96)) // rolled rim
    // pot: foot darkened into the floor, shaded band just under the lip where the leaves overhang
    shadePlain(vPot, (_x, y, _z, _nx, ny) => (ny < -0.5 ? 0.6 : 1) * (0.78 + 0.22 * sst(y, yb, yb + 0.12)) * (1 - 0.3 * Math.exp(-(((top - 0.045 - y) / 0.05) ** 2))))
    Cy(plain, px, top + 0.002, pz, potR - 0.02, 0.006, '#2c231b') // sunken soil inside the lip
    blob(px, gY + 0.001, pz, 0.46, 0.46, 0.55) // tight contact under the pot
    const vF = foliage.p.length / 3
    const deep = new THREE.Color(pal[0]).multiplyScalar(0.55)
    Sp(foliage, px, top + 0.045, pz, 0.32, 0.12, 0.32, deep, T.ico, pr() * 6.28) // dark heart / soil cover
    const nL = Math.round(broad ? PR(15, 19) : PR(23, 29)), a0 = pr() * 6.28
    for (let j = 0; j < nL; j++) {
      const u = j / nL, tier = u < 0.3 ? 0 : u < 0.65 ? 1 : 2
      const yaw = a0 + j * 2.39996 + PR(-0.35, 0.35), hz = Math.cos(yaw)
      const back = wall && hz < 0 ? 1 - 0.45 * -hz : 1 // headings toward the facade: shorter, more upright
      const lean = (tier === 0 ? PR(0.08, 0.4) : tier === 1 ? PR(0.55, 0.85) : PR(0.95, 1.22)) * (0.7 + 0.3 * back)
      const len = (broad ? PR(0.3, 0.41) : PR(0.34, 0.5)) * (tier === 0 ? 1.1 : tier === 2 ? 0.88 : 1) * back
      const wid = broad ? PR(0.11, 0.15) : PR(0.05, 0.075)
      const rr = PR(0, 0.05) + tier * 0.028
      const c = new THREE.Color(pal[Math.floor(pr() * pal.length)]).multiplyScalar(PR(0.85, 1.08))
      foliage.add(POTLEAF[tier], new THREE.Matrix4().compose(_pp.set(px + Math.sin(yaw) * rr, top + 0.02, pz + hz * rr), _pq.setFromEuler(_pe.set(lean, yaw, PR(-0.25, 0.25), 'YXZ')), _ps.set(wid, len, len)), c)
    }
    // bake: deep shaded centre, contact where leaves rest on the rim, darker undersides hanging below it, warm lit tips
    const FP = foliage.p, FC = foliage.c
    for (let i = vF; i < FP.length / 3; i++) {
      const X = FP[i * 3] - px, Y = FP[i * 3 + 1] - top, Z = FP[i * 3 + 2] - pz, d = Math.hypot(X, Z)
      const inner = 0.4 + 0.6 * sst(d + Math.max(0, Y) * 0.6, 0.02, 0.3)
      const rim = 1 - 0.34 * Math.exp(-(((d - potR - 0.01) / 0.05) ** 2)) * Math.exp(-Math.abs(Y - 0.012) / 0.05)
      const under = Y < 0 ? 0.82 + 0.18 * sst(Y, -0.12, 0) : 1
      const hi = sst(Y + d * 0.5, 0.2, 0.45)
      const f = inner * rim * under
      FC[i * 3] *= f * (1 + 0.1 * hi); FC[i * 3 + 1] *= f * (1 + 0.06 * hi); FC[i * 3 + 2] *= f * (1 - 0.08 * hi)
    }
  }

  const mainShell = (x0: number, x1: number, ix0: number, ix1: number, xc: number, gDoor: [number, number], fcol: string) => {
    // top brick course under the eave (no parapet, cornice or pediment)
    A(brick, ix0, ix1, 6.95, 7.1, FZ, FZ - WT, fcol)
    wallHoles(brick, ix0, ix1, 0, 7.8, BZ, BZ - 0.4, [[-2.44, 2.44, FL + 0.86, CE - 0.66]], fcol) // back wall, with the PICTURE-WINDOW opening
    A(ground, ix0, ix1, 0, 0.06, BZ - 0.4, -571.4, '#55623a') // yard under the old rear half
    aoWall(xc, 0.55, FZ + 0.01, x1 - x0, 0.9, 0, 0.22) // rising-damp weathering band
    aoWall(xc, 6.85, FZ + 0.01, x1 - x0, 0.5, 0, 0.3) // eave shadow

    // ---- silver-grey corrugated iron roof (gable to the lane hidden: simple skillion-to-ridge with front eave) ----
    // own non-shadow-casting, soft-sheen material: no self-shadow acne (black dots); broad low-contrast ribs avoid moire
    // ROOF-RELIEF (PM t48): roof + gutters read flat. The hard-edged rib boxes (coplanar ends with the sheet = shimmer,
    // aliasing box edges at distance) are replaced by one smooth sine-profile sheet per slope over a thinner underlay
    // (7 mm clear of it: no coplanar faces); trough shade / crest catch, eave grime, sparse trough run-off, firewall +
    // chimney contact and the ridge-flashing edge are baked into the vertex colours (no decals on the wavy surface).
    // A roll-top ridge cap with flashing wings replaces the flat capping. Same `roof` / `metal` / `decal` bags.
    const RF = '#aeb2b5', RIB = '#b9bcbf'
    const CP = (x1 - x0) / Math.round((x1 - x0) / 0.19), CA = 0.026, CV = 0.022 // pitch / depth / valley lift above the slope line
    const corr = corrSheet(x1 - x0, CP, CA, 6)
    const FWX = 4.79 // inner faces of the party firewalls (sideWall at x ±5, 0.42 thick)
    const ss = THREE.MathUtils.smoothstep
    const hsh = (k: number) => { const v = Math.sin(k * 127.1 + 311.7) * 43758.5453; return v - Math.floor(v) } // own hash: shared `r` untouched
    for (const [za, ya, zb, yb] of [[FZ + 0.5, 6.95, -566.2, 9.9], [-566.2, 9.9, -572, 7.5]]) {
      // ROOF-NORMAL (PM t48): rotate about x so local +y lands on the upward slope normal (ny, nz) - cos th = ny,
      // sin th = nz. The old atan2(-dy, dz) sent +y downward on both slopes (dz < 0), so the +y-facing corrugated
      // sheet was back-face culled from above and its profile dipped into the underlay. Proper rotation: winding and
      // the x phase (valleys at x0) are unchanged; the symmetric underlay / flashing-wing boxes are unaffected.
      const dz = zb - za, dy = yb - ya, len = Math.hypot(dz, dy)
      const ny = -dz / len, nz = dy / len, th = Math.atan2(nz, ny), cy = (ya + yb) / 2, cz = (za + zb) / 2
      const [eY, eZ, rY, rZ] = ya < yb ? [ya, za, yb, zb] : [yb, zb, ya, za] // eave / ridge ends
      const dDy = (eY - rY) / len, dDz = (eZ - rZ) / len // down-slope unit
      Bx(roof, xc, cy, cz, x1 - x0, 0.03, len + 0.04, RF, 0, th) // underlay (top 15 mm above the line)
      const v0 = roof.p.length / 3
      roof.add(corr, xf(xc, cy + ny * CV, cz + nz * CV, 1, 1, len + 0.04, 0, th), RF)
      const P = roof.p, C = roof.c
      for (let i = v0; i < P.length / 3; i++) {
        const X = P[i * 3], Y = P[i * 3 + 1], Z = P[i * 3 + 2]
        const u = X - x0, c = 0.5 - 0.5 * Math.cos((2 * Math.PI * u) / CP), tr = 1 - c // c: 1 crest, 0 trough
        const dE = Math.hypot(Y - eY, Z - eZ), dR = Math.hypot(Y - rY, Z - rZ), kv = Math.round(u / CP)
        const prof = 0.91 + 0.11 * c // trough shade / crest catch: the profile reads in flat light
        const grime = 1 - 0.08 * tr * Math.exp(-dE / 0.55) // dirt banked in the troughs at the eave
        const run = hsh(kv + (ya < yb ? 0 : 97)) < 0.2 ? 1 - (0.025 + 0.035 * hsh(kv * 1.7 + 5)) * tr * ss(dR, 0.5, len * 0.7) : 1 // sparse run-off
        const mott = 1 + 0.02 * Math.sin(X * 0.9 + Z * 0.6) * Math.sin(X * 0.37 - Z * 1.3)
        const wall = 1 - 0.3 * Math.exp(-Math.max(0, FWX - Math.abs(X)) / 0.12) // contact at the firewalls
        const rid = dR < 0.3 ? 0.84 : 1 - 0.16 * Math.exp(-(dR - 0.3) / 0.08) // under / just below the ridge flashing edge
        const chd = Math.hypot(Math.max(0, Math.abs(X + 3.2) - 0.3), Math.max(0, Math.abs(Z + 567.6) - 0.3))
        const chim = 1 - 0.26 * Math.exp(-chd / 0.12) // chimney base contact
        const f = prof * grime * run * mott * wall * rid * chim
        C[i * 3] *= f; C[i * 3 + 1] *= f; C[i * 3 + 2] *= f * (0.985 + 0.015 * grime)
      }
      // ridge flashing wing on this slope (clears the crests by 8 mm)
      Bx(roof, xc, rY + dDy * 0.15 + ny * 0.062, rZ + dDz * 0.15 + nz * 0.062, x1 - x0, 0.012, 0.3, RIB, 0, th)
    }
    roof.add(T.cyl, xf(xc, 9.985, -566.2, 0.1, x1 - x0, 0.1, 0, 0, Math.PI / 2), RIB) // roll-top ridge capping
    A(plain, x0, x1, 6.74, 6.95, FZ + 0.5, FZ + 0.54, '#2a2b2c') // fascia
    // ROOF-RELIEF: gutter + downpipe joints (outlet pop, elbow knuckle, sockets, wall clips, shoe) with baked contact
    // shading / restrained grime; soft wall shadow behind the pipe
    const DP = '#9fa3a6', DPJ = '#969a9d', PX = -4.62, PZ = FZ + 0.09
    const vM = metal.p.length / 3
    // ROOF-EDGE (t49): the eave read as one flat grey strip above the brick (a plain round tube). Now a thin-wall quad
    // gutter profile (4 mm sheet: back hung off the fascia, flat sole, stepped ogee front) extruded between the party
    // walls, a rolled bead lip along the front top, wrap-around brackets (fascia plate, sole strap, front strap, spring
    // clip hooked over the bead) and a flanged drain outlet through the sole dropping into the existing downpipe via a
    // swan-neck. Shaded trough interior baked into vertex colours. Existing `metal` bag only, no `r` draws; everything
    // sits at y >= 6.71, well above the camera path (y 4..6).
    const GB = 0.545, GS = 6.76, GT = 0.004 // gutter back (dz from FZ), sole underside, sheet thickness
    const gProf: [number, number][] = [
      [GB, 6.93], [GB, GS], [0.655, GS], [0.685, 6.8], [0.69, 6.85], [0.7, 6.885], [0.7, 6.905],
      [0.696, 6.905], [0.696, 6.886], [0.686, 6.851], [0.681, 6.802], [0.653, GS + GT], [GB + GT, GS + GT], [GB + GT, 6.93],
    ]
    {
      const g = new THREE.ExtrudeGeometry(new THREE.Shape(gProf.map(([d, y]) => new THREE.Vector2(-d, y))), { depth: x1 - x0, bevelEnabled: false })
      const vG = metal.p.length / 3
      metal.add(toTpl(g), new THREE.Matrix4().makeTranslation(x0, 0, FZ).multiply(new THREE.Matrix4().makeRotationY(Math.PI / 2)), DP) // quad gutter
      g.dispose()
      // trough interior: back wall + sole top sit in the shade of the front lip
      const P = metal.p, N = metal.n, C = metal.c
      for (let i = vG; i < P.length / 3; i++) {
        const d = P[i * 3 + 2] - FZ, y = P[i * 3 + 1], nny = N[i * 3 + 1], nnz = N[i * 3 + 2]
        const k = nnz > 0.5 && d < GB + GT + 0.002 && d > GB + 0.002 ? 0.7 : nny > 0.5 && y < GS + GT + 0.002 ? 0.64 : 1
        C[i * 3] *= k; C[i * 3 + 1] *= k; C[i * 3 + 2] *= k
      }
    }
    bags.metal.add(T.cyl, xf(xc, 6.91, FZ + 0.704, 0.024, x1 - x0, 0.024, 0, 0, Math.PI / 2), '#a7abae') // rolled bead lip
    A(metal, x0, x1, GS + GT, GS + GT + 0.004, FZ + GB + GT, FZ + 0.65, '#6e7275') // silt / damp line along the sole
    for (let x = x0 + 0.45; x < x1; x += 0.9) {
      const BK = '#8f9396'
      A(metal, x - 0.015, x + 0.015, 6.77, 6.92, FZ + 0.541, FZ + GB, BK) // fascia plate (screwed to the fascia)
      A(metal, x - 0.015, x + 0.015, GS - 0.006, GS + 0.0005, FZ + 0.541, FZ + 0.66, BK) // strap under the sole
      Sg(metal, [x, GS - 0.003, FZ + 0.657], [x, 6.801, FZ + 0.689], 0.006, BK) // front strap following the ogee
      Sg(metal, [x, 6.801, FZ + 0.689], [x, 6.851, FZ + 0.694], 0.006, BK)
      Sg(metal, [x, 6.851, FZ + 0.694], [x, 6.9, FZ + 0.705], 0.006, BK)
      Bx(metal, x, 6.928, FZ + 0.627, 0.022, 0.006, 0.17, BK) // spring clip across the top, hooked over the bead
    }
    // drain outlet: flange under the sole, dark mouth inside the trough, spigot + swan-neck into the downpipe
    Cy(metal, PX, GS + GT + 0.0015, FZ + 0.6, 0.042, 0.003, '#2e3133') // outlet mouth seen inside the gutter
    Cy(metal, PX, GS - 0.003, FZ + 0.6, 0.07, 0.006, DPJ) // riveted outlet flange
    Cy(metal, PX, 6.725, FZ + 0.6, 0.05, 0.07, DPJ) // outlet spigot (6.69 .. 6.76)
    Cy(metal, PX, 6.69, FZ + 0.6, 0.055, 0.03, DPJ) // socket where the swan-neck joins
    Sp(metal, PX, 6.64, FZ + 0.6, 0.1, 0.1, 0.1, DPJ, T.sph) // upper bend knuckle
    Sg(metal, [PX, 6.64, FZ + 0.6], [PX, 6.3, FZ + 0.09], 0.045, DP)
    Sp(metal, PX, 6.3, PZ, 0.1, 0.1, 0.1, DPJ, T.sph) // elbow knuckle
    Cy(metal, PX, 3.2, PZ, 0.045, 6.2, DP) // downpipe
    for (const y of [6.18, 4.7, 2.45]) Cy(metal, PX, y, PZ, 0.052, 0.07, DPJ) // spigot / socket joints
    for (const y of [5.6, 3.7, 1.8, 0.7]) {
      Cy(metal, PX, y, PZ, 0.05, 0.03, DPJ) // clip band
      Bx(metal, PX, y, FZ + 0.025, 0.035, 0.03, 0.05, DPJ) // clip strap to the brick
    }
    Cy(metal, PX, 0.17, PZ, 0.062, 0.12, '#7f8386') // shoe into the stormwater riser
    const PB = metal.p, PN = metal.n, PC = metal.c
    for (let i = vM; i < PB.length / 3; i++) {
      const Y = PB[i * 3 + 1], nny = PN[i * 3 + 1], nnz = PN[i * 3 + 2]
      const f = (nny < -0.4 ? 0.84 : 1) * (nnz < -0.4 ? 0.8 : 1) * (Y < 0.7 ? 0.84 + 0.16 * (Y / 0.7) : 1) * (1 - 0.04 * Math.exp(-(((Y - 6.76) / 0.05) ** 2)))
      PC[i * 3] *= f; PC[i * 3 + 1] *= f; PC[i * 3 + 2] *= f * 0.99
    }
    aoWall(PX, 4.65, FZ + 0.006, 0.2, 3.3, 0, 0.26, true)
    aoWall(PX, 1.58, FZ + 0.006, 0.2, 2.45, 0, 0.26, true)
    blob(PX, 0.108, PZ, 0.32, 0.32, 0.4)
    // small brick chimney on the rear slope
    A(brick, -3.5, -2.9, 8.8, 10.9, -567.3, -567.9, fcol)
    // CHIMNEY-POT: the pot read as one solid cylinder on a bare slab. The cap is now stepped (projecting drip course
    // under the slab, a smaller weathered upper step the pot beds on, no coplanar faces), and the pot gets a wider
    // terracotta rim collar with a rolled lip standing proud of a recessed dark flue mouth. Restrained soot on the inner
    // lip fading down the collar, shaded undersides / contact baked into vertex colours. Existing `plain` / `decal`
    // bags only (no new draws), no `r` draws; roof chimney-contact bake (x -3.2, z -567.6) unchanged.
    const CPX = -3.2, CPZ = -567.6
    const vChCap = plain.p.length / 3
    A(plain, -3.62, -2.78, 10.88, 10.93, -567.18, -568.02, '#86817b') // projecting drip course (lowest step)
    A(plain, -3.58, -2.82, 10.9, 11.0, -567.22, -567.98, '#8c8782') // cap slab
    A(plain, -3.47, -2.93, 10.995, 11.04, -567.33, -567.87, '#928d87') // upper step under the pot
    shadePlain(vChCap, (x, y, z, nx, ny) => {
      const mott = 1 + 0.05 * Math.sin(x * 21.3 + z * 9.1) * Math.sin(z * 7.7 - y * 13.0)
      const face = ny > 0.5 ? (y < 10.95 ? 0.9 : 1) : ny < -0.5 ? 0.56 : Math.abs(nx) > 0.5 ? 0.84 : 0.9
      return face * mott
    })
    aoWall(CPX, 10.86, -567.3 + 0.006, 0.64, 0.14, 0, 0.3) // drip shadow on the brick below the cap
    const vChPot = plain.p.length / 3
    Cy(plain, CPX, 11.1675, CPZ, 0.1, 0.265, '#a65a3a') // pot body (11.035 .. 11.30)
    Cy(plain, CPX, 11.33, CPZ, 0.118, 0.07, '#ad6040') // terracotta rim collar (11.295 .. 11.365)
    plain.add(T.torus, xf(CPX, 11.365, CPZ, 0.2, 0.2, 0.7, 0, Math.PI / 2), '#b0623f') // rolled lip, proud of the mouth
    shadePlain(vChPot, (x, y, z, _nx, ny) => {
      const d = Math.hypot(x - CPX, z - CPZ)
      if (y > 11.362) return d < 0.1 ? 0.55 : 0.8 // sooted inner lip, lighter on the outer roll
      if (ny < -0.5) return 0.6
      const soot = d > 0.105 ? 1 - 0.16 * ss(y, 11.3, 11.365) : 1 // faint soot drift down the collar
      return soot * (0.8 + 0.2 * ss(y, 11.035, 11.11)) // contact at the bedding
    })
    Cy(plain, CPX, 11.369, CPZ, 0.092, 0.006, '#241d18') // recessed flue mouth (2.5 cm below the lip)
    blob(CPX, 11.041, CPZ, 0.34, 0.34, 0.35)

    // ---- balcony: black steel beam, light-grey timber vertical balustrade ----
    const TIMBER = '#c6c3bd'
    const vSlab = plain.p.length / 3
    A(plain, ix0, ix1, 2.82, FL, BAL, FZ, '#cfc8be') // slab / soffit
    // BALCONY-RECESS: contact darkening beneath the balcony sill. The soffit underside reads shaded, deepening into
    // the recess where it meets the facade (z -> FZ); the slab's front edge eases darker toward its foot. A soft
    // contact line sits on the brick just under the soffit, split round the courtyard entry (door + its steel frame
    // and lintel kept clear) so the entry aperture is untouched. Existing `plain` / `decal` bags, no `r` draws.
    shadePlain(vSlab, (_x, y, z, _nx, ny, nz) =>
      ny < -0.5 ? 0.7 * (1 - 0.16 * (1 - ss(z, FZ + 0.05, BAL - 1.2))) : nz > 0.5 ? 0.92 - 0.08 * (1 - ss(y, 2.82, 2.94)) : 1)
    for (const [ra, rb] of [[ix0, gDoor[0] - 0.22], [gDoor[1] + 0.22, ix1]] as const)
      if (rb - ra > 0.2) aoWall((ra + rb) / 2, 2.82, FZ + 0.034, rb - ra, 0.42, 0, 0.34) // upper half buried in the slab
    // BALCONY-STEEL (PM t48): the beam read as a featureless black band under the pale rail. Same envelope, now a true
    // channel: web recessed between top / bottom flanges, thin lighter arrises along the flange toes, web stiffeners and
    // bolted cap / base plates where the posts connect. A restrained cool sky bounce (bottom-flange top + lower web,
    // fading up into the top flange's shade) and darker undersides are baked into the vertex colours; the steel stays
    // black. All in the existing `metal` bag (no new draws), no `r` draws.
    const vBeam = metal.p.length / 3
    const BF = BAL + 0.06, BW = BAL + 0.015, TF = 0.05 // flange toe face / recessed web face / flange thickness
    A(metal, ix0, ix1, 2.5 + TF, 2.98 - TF, BW, BAL - 0.2, STEEL) // web
    for (const [ya, yb] of [[2.5, 2.5 + TF], [2.98 - TF, 2.98]]) A(metal, ix0, ix1, ya, yb, BF, BAL - 0.2, STEEL) // flanges
    Bx(metal, (ix0 + ix1) / 2, 2.98, BF, ix1 - ix0, 0.012, 0.012, '#4a4f55', 0, Math.PI / 4) // top flange toe highlight
    Bx(metal, (ix0 + ix1) / 2, 2.5 + TF, BF, ix1 - ix0, 0.01, 0.01, '#383c41', 0, Math.PI / 4) // bottom flange toe highlight
    Bx(metal, (ix0 + ix1) / 2, 2.5, BF, ix1 - ix0, 0.008, 0.008, '#2a2d31', 0, Math.PI / 4) // soft lower arris
    const vBeamEnd = metal.p.length / 3 // DECK-SHADE: web + flanges + toe arrises only (posts / plates / bolts excluded)
    const BOLT = '#26282b'
    for (const px of [-4.55, 3.95]) {
      A(metal, px - 0.06, px + 0.06, 0.1, 2.5, BAL - 0.04, BAL - 0.16, STEEL)
      A(metal, px - 0.008, px + 0.008, 2.5 + TF, 2.98 - TF, BF - 0.006, BW, STEEL) // web stiffener over the post
      A(metal, px - 0.11, px + 0.11, 2.47, 2.5, BAL + 0.03, BAL - 0.2, STEEL) // cap plate under the bottom flange
      A(metal, px - 0.11, px + 0.11, 0.1, 0.13, BAL + 0.01, BAL - 0.21, STEEL) // base plate on the paving
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
        Bx(metal, px + sx * 0.08, 2.462, BAL - 0.085 + sz * 0.075, 0.024, 0.016, 0.024, BOLT) // cap bolts (seen from below)
        Cy(metal, px + sx * 0.08, 0.142, BAL - 0.1 + sz * 0.08, 0.013, 0.024, BOLT, T.cyl6) // base nuts
      }
      blob(px, 0.108, BAL - 0.1, 0.45, 0.45, 0.45)
    }
    {
      const P = metal.p, N = metal.n, C = metal.c
      for (let i = vBeam; i < P.length / 3; i++) {
        const y = P[i * 3 + 1], z = P[i * 3 + 2], ny = N[i * 3 + 1], nz = N[i * 3 + 2]
        const sky = ny > 0.5 ? 1 : nz > 0.5 ? (y > 2.4 && z < BAL + 0.04 ? 0.2 + 0.55 * (1 - ss(y, 2.58, 2.92)) : 0.4) : ny > 0.2 ? 0.6 : 0.15
        const k = ny < -0.5 ? 0.72 : 1
        C[i * 3] = (C[i * 3] + 0.009 * sky) * k
        C[i * 3 + 1] = (C[i * 3 + 1] + 0.012 * sky) * k
        C[i * 3 + 2] = (C[i * 3 + 2] + 0.017 * sky) * k
      }
    }
    // DECK-SHADE (PM t49): the beam under the deck still read as one deep black featureless strip (STEEL albedo ~0.0075
    // linear, so the analytic key / sky / court terms barely register). Restrained warm paving bounce baked into the
    // beam's own vertex colours: bottom-flange toe + undersides (facing the sunlit pavers) lift most, the recessed web
    // gets a little from below fading up into the top flange's shade, and the top-flange toe takes a faint neutral-warm
    // edge so the channel reads as flange / web / flange instead of a flat band. Steel stays near-black; vertex colours
    // only (no lights, emissive or shader terms, so nothing can leak through the slab or into the room), beam envelope
    // only (posts, plates, bolts untouched), no `r` draws, no new draws.
    {
      const P = metal.p, N = metal.n, C = metal.c
      for (let i = vBeam; i < vBeamEnd; i++) {
        const y = P[i * 3 + 1], z = P[i * 3 + 2], ny = N[i * 3 + 1], nz = N[i * 3 + 2]
        let b = 0, e = 0 // warm paving bounce / top-edge catch (linear albedo lift)
        if (ny < -0.5) b = 0.026 // undersides look straight down onto the paving
        else if (nz > 0.5) {
          if (z > BAL + 0.04) {
            if (y > 2.98 - TF - 0.001) e = 0.02 // top flange toe (+ its arris): readable upper beam edge
            else b = 0.03 // bottom flange toe (+ arrises): first to catch the bounce off the courtyard
          } else b = 0.004 + 0.012 * (1 - ss(y, 2.5 + TF, 2.98 - TF)) // recessed web, warmer low down
        }
        C[i * 3] += b + 0.9 * e
        C[i * 3 + 1] += 0.8 * b + 0.86 * e
        C[i * 3 + 2] += 0.6 * b + 0.8 * e
      }
    }
    A(plain, ix0, ix1, FL, FL + 0.03, BAL + 0.04, FZ, '#8d8882') // grey timber decking
    for (let z = BAL - 0.1; z > FZ + 0.05; z -= 0.14) A(plain, ix0, ix1, FL + 0.03, FL + 0.033, z, z - 0.008, '#55514c')
    const bz = BAL - 0.06
    // BALCONY-DEPTH (PM t49): painted timber reads as modelled, not a flat pale grid. Face shading baked into the
    // vertex colours (key from front-left: left faces a touch lighter than right, undersides darker), posts get a
    // contact-darkened foot, a layered cap rail overhangs the handrail body, and each baluster darkens softly where it
    // meets the rails. Same `plain` bag (no new draws), no fine texture detail; one R() per baluster as before.
    const RAIL0 = FL + 0.13, RAIL1 = FL + 0.9 // baluster ends: top of the bottom rail / underside of the handrail
    const paintF = (nx: number, ny: number, nz: number) => (ny > 0.5 ? 1.03 : ny < -0.5 ? 0.8 : nx < -0.5 ? 0.93 : nx > 0.5 ? 0.85 : nz < -0.5 ? 0.9 : 1)
    const vPost = plain.p.length / 3
    for (const px of [-4.74, -1.6, 1.6, 4.74]) {
      A(plain, px - 0.05, px + 0.05, FL + 0.03, FL + 0.15, bz - 0.05, bz + 0.05, TIMBER) // foot (contact gradient)
      A(plain, px - 0.05, px + 0.05, FL + 0.15, FL + 0.95, bz - 0.05, bz + 0.05, TIMBER)
    }
    shadePlain(vPost, (_x, y, _z, nx, ny, nz) => paintF(nx, ny, nz) * (y < FL + 0.04 ? 0.78 : 1))
    const vRail = plain.p.length / 3
    A(plain, ix0, ix1, RAIL1, FL + 0.95, bz - 0.05, bz + 0.05, TIMBER) // handrail body
    A(plain, ix0, ix1, FL + 0.95, FL + 0.975, bz - 0.075, bz + 0.075, TIMBER) // overhanging cap (top 3.975 < 4.0)
    A(plain, ix0, ix1, FL + 0.08, RAIL0, bz - 0.03, bz + 0.03, TIMBER) // bottom rail
    // body sides darken softly up into the shadow of the cap overhang
    shadePlain(vRail, (_x, y, _z, nx, ny, nz) => paintF(nx, ny, nz) * (Math.abs(ny) < 0.5 && y > FL + 0.94 && y < FL + 0.96 ? 0.88 : 1))
    // BALCONY-ALIAS (PM t46-49): 44 mm balusters at 110 mm centres (66 mm gaps, 40 % solid, unrelated to the post
    // bays so some clipped into the posts) collapsed into one solid white band with moire at distance. Now 34 mm
    // square balusters fitted evenly inside each post bay: clear gap ~100 mm (under the 125 mm sphere rule), ~24 %
    // solid, so the background reads through and the pitch is coarser than the pixel grid for most of the approach. For
    // distance filtering, the balusters are a touch darker than the rails with deeper side faces. The averaged band
    // drops toward mid-grey instead of a white sheet, while the rails stay crisp edges. Rail / post / cap heights are
    // unchanged (cap top FL + 0.975). Shared stream: still one R() for each of the old baluster slots, in the same order.
    const vBal = plain.p.length / 3
    const balTone: number[] = []
    for (let x = ix0 + 0.1; x < ix1 - 0.06; x += 0.11) balTone.push(R(0.92, 1.04)) // exactly the old draws
    const BW2 = 0.017, GAP = 0.105, POSTS = [-4.74, -1.6, 1.6, 4.74]
    let bi = 0
    const balC: number[] = []
    for (let p = 0; p < POSTS.length - 1; p++) {
      const a = POSTS[p] + 0.05, b = POSTS[p + 1] - 0.05, n = Math.ceil((b - a - GAP) / (2 * BW2 + GAP)), g = (b - a - n * 2 * BW2) / (n + 1)
      for (let k = 0; k < n; k++, bi++) {
        const x = a + g * (k + 1) + BW2 * (2 * k + 1)
        balC.push(x) // BALCONY-RECESS: baluster centres for the weathering pass
        const c = new THREE.Color(TIMBER).multiplyScalar(balTone[bi % balTone.length] * 0.9)
        for (const [ya, yb] of [[RAIL0, RAIL0 + 0.07], [RAIL0 + 0.07, RAIL1 - 0.07], [RAIL1 - 0.07, RAIL1]]) A(plain, x - BW2, x + BW2, ya, yb, bz - BW2, bz + BW2, c)
      }
    }
    // restrained contact darkening over the last 7 cm into each rail; side faces a little deeper than the rails'
    shadePlain(vBal, (_x, y, _z, nx, ny, nz) => paintF(nx, ny, nz) * (Math.abs(nx) > 0.5 ? 0.9 : 1) * (y < RAIL0 + 0.01 || y > RAIL1 - 0.01 ? 0.82 : 1))
    // BALCONY-RECESS: weather variation on the uniform pale balusters. Per-baluster hash (no `r` draws): slight tone
    // drift, a soft splash-back grime band rising off the bottom rail, faint drip streaks down the lane-facing faces
    // from the handrail, and a touch of warm-grey ageing low down. Low contrast (<= ~8 %), smooth along each
    // baluster, so the coarse pitch from BALCONY-ALIAS doesn't moire. Vertex colours only, existing `plain` bag.
    {
      const P = plain.p, N = plain.n, C = plain.c
      const wh = (k: number, s: number) => { const v = Math.sin(k * 12.9898 + s * 78.233) * 43758.5453; return v - Math.floor(v) }
      for (let i = vBal; i < P.length / 3; i++) {
        const x = P[i * 3], y = P[i * 3 + 1], nz = N[i * 3 + 2]
        let k = 0
        for (let j = 1; j < balC.length; j++) if (Math.abs(balC[j] - x) < Math.abs(balC[k] - x)) k = j // owning baluster
        const h1 = wh(k, 1), h2 = wh(k, 2), h3 = wh(k, 3)
        const lo = 1 - ss(y, RAIL0 + 0.02, RAIL0 + 0.34) // splash-back band above the bottom rail
        const drip = nz > 0.5 ? h3 * ss(y, RAIL0 + 0.25, RAIL1 - 0.05) * (0.5 + 0.5 * Math.sin(y * 9.3 + h1 * 6.28)) : 0
        const f = (0.96 + 0.06 * h1) * (1 - 0.08 * lo * (0.6 + 0.4 * h2)) * (1 - 0.04 * drip)
        const warm = 0.6 * lo + 0.4 * h2
        C[i * 3] *= f * (1 + 0.015 * warm)
        C[i * 3 + 1] *= f
        C[i * 3 + 2] *= f * (1 - 0.035 * warm)
      }
    }
    aoFloor(ix0, ix1, bz + 0.1, bz - 0.14, FL + 0.036, 0.28) // deck contact under the balustrade
    aoFloor(ix0, ix1, FZ + 0.2, FZ - 0.2, FL + 0.035, 0.5)
    for (const px of [-3.6, 3.6]) {
      potPlant(px, FL + 0.03, BAL - 0.6, 0.44, '#8a8682', px < 0 ? 6311 : 6329, px < 0 ? 1 : 0, FL + 0.035)
      blob(px, FL + 0.035, BAL - 0.6, 0.7, 0.7, 0.5)
    }

    // ---- narrow paved courtyard: grey-brown brick pavers in stretcher bond along its length ----
    const CX0 = -4.85, CX1 = 4.12, CZ0 = FENCE - 0.15
    A(ground, CX0, CX1, 0, 0.1, CZ0, FZ, '#5d544c') // bedding / joints
    const paverCols = ['#8a7d70', '#7d7166', '#958778', '#6f655c', '#85776a', '#9a8e80']
    let col = 0
    for (let x = CX0 + 0.0575; x < CX1; x += 0.115, col++) {
      for (let z = CZ0 + (col % 2 ? 0.115 : 0); z > FZ + 0.01; z -= 0.23) {
        const za = Math.min(z, CZ0) - 0.005, zb = Math.max(z - 0.23, FZ) + 0.005
        if (za - zb < 0.04 || x + 0.0525 > CX1 + 0.01) continue
        ground.add(T.plane, xf(x, 0.102, (za + zb) / 2, 0.105, za - zb, 1, 0, -Math.PI / 2), new THREE.Color(pick(paverCols)).multiplyScalar(R(0.88, 1.06)))
      }
    }
    aoFloor(ix0, ix1, FZ + 0.25, FZ - 0.25, 0.104, 0.5)
    A(plain, gDoor[0] - 0.15, gDoor[1] + 0.15, 0.1, 0.25, FZ + 0.32, FZ, '#77716b') // door step
    for (const [px, pz] of [[1.75, FZ + 0.45], [3.7, FZ + 0.45]] as const) {
      potPlant(px, 0.1, pz, 0.6, '#8a8682', px < 2.5 ? 6343 : 6359, px < 2.5 ? 0 : 1, 0.106, true)
      blob(px, 0.106, pz, 0.7, 0.7, 0.5)
    }

    // left: apricot brick boundary wall
    const apricot = ['#e2a27c', '#d99470', '#e8b08a', '#cf8a66', '#eaa985', '#d6987a']
    A(plain, -5.15, -4.85, 0, 2.3, FENCE + 0.15, FZ, '#d6b9a0')
    brickFaceX(-4.85, 1, FENCE + 0.15, FZ, 0, 2.3, apricot)
    brickFaceX(-5.15, -1, FENCE + 0.15, FZ, 0, 2.3, apricot)
    A(plain, -5.2, -4.8, 2.3, 2.38, FENCE + 0.15, FZ, '#d49a78') // brick-on-edge coping
    aoFloor(-4.85, -4.45, CZ0, FZ, 0.104, 0.45)

    // right: beige vertical-corrugated steel fence + narrow green planting bed
    const BEIGE = '#d2c4a2', RFX = 4.84
    // FENCE-FOLD (PM t48): the inward face read as blank cream - sheet (x 4.81) and rib crests (x 4.79) both face -x
    // with near-identical tone, and the 2 cm rib flanks (+/-z normals) were unshaded. Same boxes, shading baked into the
    // vertex colours by actual normal: valleys a touch deeper than the crests, sun-side (+z) flanks barely eased, the
    // away (-z) flanks softly shaded, damp darkening at the foot. Low contrast at the 7.6 cm pitch so it can't shimmer.
    const vFence = plain.p.length / 3
    A(plain, RFX - 0.03, RFX + 0.03, 0, 2.1, CZ0, FZ, BEIGE)
    for (let z = CZ0 - 0.04; z > FZ + 0.02; z -= 0.076) A(plain, RFX - 0.05, RFX - 0.03, 0.02, 2.08, z, z - 0.03, '#dccfae')
    for (let z = CZ0 - 0.05; z > FZ; z -= 2.4) A(plain, RFX + 0.03, RFX + 0.1, 0, 2.1, z, z - 0.06, '#bfb28f')
    shadePlain(vFence, (x, y, _z, nx, ny, nz) =>
      (nx < -0.5 ? (x > RFX - 0.04 ? 0.89 : 1) : nz < -0.5 ? 0.8 : nz > 0.5 ? 0.95 : ny < -0.5 ? 0.75 : 1) * (y < 0.05 ? 0.86 : 1))
    // capping with a rolled lip: same single box, its face dropped to y 2.055 and set 2 cm proud of the crests
    // (no coplanar faces with the rib / sheet tops it now covers); lit top, eased lip face, shaded underside
    const vCap = plain.p.length / 3
    A(plain, RFX - 0.07, RFX + 0.06, 2.055, 2.15, CZ0, FZ, '#c4b693') // capping
    shadePlain(vCap, (_x, y, _z, nx, ny) => (ny > 0.5 ? 1.04 : ny < -0.5 ? 0.68 : nx < -0.5 ? (y < 2.1 ? 0.88 : 1.03) : 0.95))
    // soft shadow under the cap lip (upper half buried behind the lip) + inset shadow bands on the posts' fixing lines
    aoWall(RFX - 0.054, 2.055, (CZ0 + FZ) / 2, CZ0 - FZ, 0.14, -Math.PI / 2, 0.3)
    for (let z = CZ0 - 0.05; z > FZ; z -= 2.4) aoWall(RFX - 0.056, 1.03, z - 0.03, 0.24, 2.0, -Math.PI / 2, 0.16, true)
    A(metal, CX1, CX1 + 0.03, 0, 0.18, CZ0, FZ + 0.25, '#3a3632') // steel bed edging
    A(ground, CX1 + 0.03, RFX - 0.05, 0, 0.12, CZ0, FZ + 0.25, '#3b2d22') // soil
    // COURTYARD-PLANTING (PM t47-49): the bed read as solid low-poly ico spikes against the beige fence. Each clump is
    // now a tuft of strap blades instanced from three shared curl templates (upright / arched / hooked curled tip),
    // keeled along the midrib so flat shading splits every blade into a lit and a shaded facet; varied lean, yaw and
    // length, arching out from the clump (held back from the fence), rooted in a low dark crown. Base-to-tip shade,
    // fence-side shade and warmer sunlit tips are baked into the vertex colours. Opaque, double-sided triangles in the
    // existing `foliage` bag: no alpha, no new draws or passes. Blade detail runs on its own seed; the shared stream
    // `r` takes exactly the same draws in the same order as before, so every later layout is unchanged.
    // COURT-PLANTING (t47): the strap-blade tufts still read as sparse grass spikes against the fence, unlike the
    // dense low leafy planting in the reference. Each clump is now a low layered rosette of broad keeled leaves (the
    // shared POTLEAF upright / arching / drooping templates, golden-angle spiral with jitter), plus one or two smaller
    // satellite clumps on its own stream so the bed fills irregularly instead of reading as a row. Headings toward the
    // fence are shortened and stood up, and every vertex is clamped inside the bed (behind the rib crests, the lane
    // plinth and the facade), so nothing pierces the fence. Contact darkening at the soil, deep shaded clump hearts,
    // fence-side shade and warmer lit tops are baked into the vertex colours, with a soft contact blob on the soil under
    // each clump. Existing `foliage` / `decal` bags only (no new draws); the shared stream `r` takes exactly the same
    // draws in the same order as before.
    {
      const LEAFC = ['#2f5a2a', '#3a6a2e', '#2b5227', '#44703a', '#35602c', '#4a7434', '#3f6a2e', '#567e3a']
      const gq = rng(8807), G = (a: number, b: number) => a + (b - a) * gq()
      const _bq = new THREE.Quaternion(), _be = new THREE.Euler(), _bp = new THREE.Vector3(), _bs = new THREE.Vector3()
      const SOIL = 0.12, XMAX = RFX - 0.085, XMIN = CX1 - 0.25, ZHI = CZ0 - 0.04, ZLO = FZ + 0.06
      /** broad leaf rooted at (x,y,z) heading `yaw` (+x = sin, +z = cos), tipped over by `lean` */
      const putLeaf = (tier: number, x: number, y: number, z: number, w: number, L: number, yaw: number, lean: number, roll: number, col: THREE.ColorRepresentation) =>
        foliage.add(POTLEAF[tier], new THREE.Matrix4().compose(_bp.set(x, y, z), _bq.setFromEuler(_be.set(lean, yaw, roll, 'YXZ')), _bs.set(w, L, L)), col)
      /** layered rosette of broad leaves around (cx, cz) */
      const grow = (cx: number, cz: number, s: number, base: THREE.Color) => {
        Sp(foliage, cx, SOIL + 0.03, cz, s * 0.75, 0.08, s * 0.62, base.clone().multiplyScalar(0.42), T.ico, gq() * 6.28) // dark heart over the soil
        const nL = Math.round(G(13, 18) * (0.75 + s * 0.55)), a0 = gq() * 6.28
        for (let j = 0; j < nL; j++) {
          const u = j / nL, tier = u < 0.25 ? 0 : u < 0.6 ? 1 : 2
          const yaw = a0 + j * 2.39996 + G(-0.4, 0.4), hx = Math.sin(yaw)
          const toF = hx > 0 ? 1 - 0.55 * hx : 1 // toward the fence: shorter, more upright
          const lean = (tier === 0 ? G(0.1, 0.4) : tier === 1 ? G(0.5, 0.85) : G(0.9, 1.2)) * (0.65 + 0.35 * toF)
          const L = s * G(0.5, 0.75) * (tier === 0 ? 1.12 : tier === 2 ? 0.9 : 1) * toF
          const w = G(0.11, 0.17) * (0.8 + 0.4 * s), rr = G(0, 0.04) + tier * 0.03
          const y = SOIL + (tier === 0 ? G(0.03, 0.1) : G(0, 0.05)) // inner tier stands on the lower layers
          const col = new THREE.Color(LEAFC[Math.floor(gq() * LEAFC.length)]).multiplyScalar(G(0.85, 1.08))
          putLeaf(tier, cx + hx * rr, y, cz + Math.cos(yaw) * rr, w, L, yaw, lean, G(-0.3, 0.3), col)
        }
      }
      /** keep the clump inside the bed (no fence / plinth / facade penetration) and bake its shading */
      const settle = (v0: number, cx: number, cz: number) => {
        const P = foliage.p, C = foliage.c
        for (let i = v0; i < P.length / 3; i++) {
          const X = (P[i * 3] = THREE.MathUtils.clamp(P[i * 3], XMIN, XMAX))
          const Y = (P[i * 3 + 1] = Math.max(P[i * 3 + 1], SOIL + 0.004))
          const Z = (P[i * 3 + 2] = THREE.MathUtils.clamp(P[i * 3 + 2], ZLO, ZHI))
          const d = Math.hypot(X - cx, Z - cz), h = Y - SOIL
          const contact = 0.34 + 0.66 * ss(h, 0, 0.3) // damp dark where leaves meet the soil
          const inner = 0.58 + 0.42 * ss(d + h * 0.5, 0.04, 0.32) // shaded clump heart
          const fence = 1 - 0.22 * ss(X, XMAX - 0.22, XMAX)
          const hi = ss(h, 0.22, 0.5), f = contact * inner * fence
          C[i * 3] *= f * (1 + 0.1 * hi); C[i * 3 + 1] *= f * (1 + 0.06 * hi); C[i * 3 + 2] *= f * (1 - 0.08 * hi)
        }
        blob(cx, SOIL + 0.003, cz, 0.6, 0.62, 0.5) // soft contact shade on the soil under the clump
      }
      for (let z = CZ0 - 0.3; z > FZ + 0.4; z -= R(0.35, 0.6)) {
        const x = R(4.35, 4.6), s = R(0.35, 0.7)
        const hy = R(0.7, 1.3), base = new THREE.Color(pick(['#3f6a2e', '#4d7a34', '#35602a', '#5b8a3c'])), yaw0 = r() * 6.28
        const cx = Math.min(x + Math.cos(yaw0) * 0.04, 4.58), sc = s * (0.85 + 0.15 * hy)
        const v0 = foliage.p.length / 3
        grow(cx, z, sc, base)
        // taller broad leaves standing out of some clumps (same `r` draws as the former stick / strap leaves)
        if (r() < 0.35) for (let k = 0; k < 6; k++) {
          const dx = R(-0.3, 0.2), h = R(0.6, 1.1), dz = R(-0.3, 0.3), hz = Math.hypot(dx, dz)
          putLeaf(k % 2 ? 1 : 0, cx, SOIL + 0.04, z, G(0.13, 0.18), Math.hypot(hz, h) * 0.42, Math.atan2(dx, dz), Math.atan2(hz, h) * 0.7, G(-0.2, 0.2), new THREE.Color('#3d6a2e').multiplyScalar(G(0.9, 1.08)))
        }
        settle(v0, cx, z)
        // irregular satellite clumps filling the gaps along the bed (own stream)
        const nS = gq() < 0.6 ? 2 : 1
        for (let k = 0; k < nS; k++) {
          const sx = G(4.3, 4.56), sz = THREE.MathUtils.clamp(z + G(-0.32, 0.32), FZ + 0.32, CZ0 - 0.22), v1 = foliage.p.length / 3
          grow(sx, sz, s * G(0.45, 0.7), base.clone().multiplyScalar(G(0.85, 1.1)))
          settle(v1, sx, sz)
        }
      }
    }
    aoFloor(CX1 - 0.3, CX1 + 0.05, CZ0, FZ, 0.104, 0.35)

    // lane boundary: low brick plinth + black flat-bar palisade, gate on the door axis, plain black letterbox
    A(brick, CX0, RFX + 0.03, 0.1, 0.5, FENCE + 0.15, FENCE - 0.15, fcol)
    A(plain, CX0, RFX + 0.03, 0.5, 0.56, FENCE + 0.17, FENCE - 0.17, '#8d8780')
    const pil = [gDoor[0] - 0.3, gDoor[1] + 0.3]
    for (let x = CX0 + 0.07; x < RFX; x += 0.11) {
      if (pil.some((g) => Math.abs(x - g) < 0.19)) continue
      A(metal, x - 0.012, x + 0.012, 0.56, 1.65, FENCE - 0.025, FENCE + 0.025, STEEL)
    }
    for (const y of [0.66, 1.62]) A(metal, CX0, RFX, y, y + 0.04, FENCE - 0.03, FENCE + 0.03, STEEL)
    for (const g of pil) { A(brick, g - 0.16, g + 0.16, 0.1, 1.85, FENCE + 0.16, FENCE - 0.16, fcol); A(plain, g - 0.19, g + 0.19, 1.85, 1.92, FENCE + 0.19, FENCE - 0.19, '#8d8780') }
    A(metal, pil[1] - 0.13, pil[1] + 0.13, 1.1, 1.4, FENCE + 0.16, FENCE + 0.3, STEEL)
    aoFloor(x0, x1, FENCE + 0.5, FENCE + 0.15, 0.155, 0.4)
    aoFloor(CX0, CX1, CZ0, CZ0 - 0.35, 0.104, 0.35)
  }

  const terrace = (x0: number, x1: number, o: Opts) => {
    const xc = (x0 + x1) / 2, ix0 = x0 + 0.2, ix1 = x1 - 0.2
    const at = (a: number, b: number): [number, number] => (o.mir ? [x1 - b, x1 - a] : [x0 + a, x0 + b])
    const fb = o.brick ? brick : plain, fcol = o.paint
    let gDoor: [number, number], gWin: [number, number], up: { h: number[]; kind: 'win' | 'fdoor' | 'open' }[]
    if (o.main) {
      gDoor = [2.2, 3.2]; gWin = [-2.9, -0.7]
      up = [
        { h: [-1.3, 1.3, FL, 6.45], kind: 'open' },
        { h: [-3.95, -2.85, 3.7, 6.05], kind: 'win' },
        { h: [2.85, 3.95, 3.7, 6.05], kind: 'win' },
      ]
    } else {
      // tall, narrow, dark vertical windows
      gDoor = at(0.85, 1.85); gWin = at(3.2, 4.4)
      const ud = at(0.9, 2.2), uw = at(3.35, 4.35)
      up = [{ h: [ud[0], ud[1], 3.05, 6.2], kind: 'fdoor' }, { h: [uw[0], uw[1], 3.55, 6.3], kind: 'win' }]
    }
    const gy: [number, number] = o.main ? [0.75, 2.6] : [0.5, 2.7]
    const gHoles = [[gDoor[0], gDoor[1], 0.25, 2.85], [gWin[0], gWin[1], gy[0], gy[1]]]
    wallHoles(fb, ix0, ix1, 0, FL, FZ, FZ - WT, gHoles, fcol)
    wallHoles(fb, ix0, ix1, FL, 6.95, FZ, FZ - WT, up.map((u) => u.h), fcol)
    opening(gDoor[0], gDoor[1], 0.25, 2.85, 'door', o)
    opening(gWin[0], gWin[1], gy[0], gy[1], 'win', o)
    if (gWin[1] - gWin[0] > 1.6) { const m = (gWin[0] + gWin[1]) / 2; A(o.main ? metal : plain, m - 0.04, m + 0.04, gy[0], gy[1], FZ - 0.08, FZ + 0.03, o.main ? STEEL : o.trim) }
    for (const u of up) opening(u.h[0], u.h[1], u.h[2], u.h[3], u.kind, o)
    if (!o.main) A(plain, ix0, ix1, 0, 6.95, FZ - WT, FZ - WT - 0.1, '#26231f') // dark interior backing

    // string course + plinth
    if (!o.main) A(plain, ix0, ix1, 2.95, 3.12, FZ, FZ + 0.06, o.trim)
    A(plain, ix0, ix1, 0, 0.3, FZ, FZ + 0.05, o.main ? '#4a4643' : '#a39785')
    aoWall(xc, 0.3, FZ + 0.06, x1 - x0, 0.5, 0, 0.45)
    if (o.main) { mainShell(x0, x1, ix0, ix1, xc, gDoor, fcol); return }

    // parapet + cornice + pediment
    A(plain, ix0, ix1, 6.95, 8.35, FZ, FZ - 0.3, o.trim)
    A(plain, ix0, ix1, 7.7, 7.82, FZ + 0.12, FZ - 0.3, o.trim)
    A(plain, ix0, ix1, 7.82, 7.95, FZ + 0.22, FZ - 0.3, o.trim)
    A(plain, ix0, ix1, 8.35, 8.45, FZ + 0.08, FZ - 0.38, o.trim)
    for (let k = 0; k < 6; k++) { const xx = ix0 + 0.2 + ((ix1 - ix0 - 0.4) * (k + 0.5)) / 6; A(plain, xx - 0.05, xx + 0.05, 7.6, 7.7, FZ + 0.1, FZ, o.trim) } // dentils
    const pw = o.main ? 1.5 : 0.9
    A(plain, xc - pw, xc + pw, 8.45, 8.75, FZ + 0.05, FZ - 0.3, o.trim)
    A(plain, xc - pw * 0.66, xc + pw * 0.66, 8.75, 9.05, FZ + 0.05, FZ - 0.3, o.trim)
    A(plain, xc - pw * 0.33, xc + pw * 0.33, 9.05, 9.3, FZ + 0.05, FZ - 0.3, o.trim)
    Sp(plain, xc, 9.42, FZ - 0.1, 0.26, 0.26, 0.26, o.trim, T.sph)
    if (o.main) Cy(plain, xc, 8.6, FZ + 0.06, 0.28, 0.05, '#d9cdb5')
    for (const xx of [ix0 + 0.15, ix1 - 0.15]) { A(plain, xx - 0.14, xx + 0.14, 8.45, 8.7, FZ + 0.05, FZ - 0.25, o.trim); Sp(plain, xx, 8.9, FZ - 0.1, 0.24, 0.36, 0.24, o.trim, T.sph) }

    // slate roof behind parapet
    for (const [za, ya, zb, yb] of [[FZ - 0.3, 8.0, -566.2, 10.4], [-566.2, 10.4, -572, 7.6]]) {
      const len = Math.hypot(zb - za, yb - ya)
      Bx(plain, xc, (ya + yb) / 2, (za + zb) / 2, x1 - x0, 0.14, len, o.roof, 0, Math.atan2(-(yb - ya), zb - za))
    }
    A(plain, x0, x1, 10.38, 10.52, -566.05, -566.35, '#7a6e60')
    // FX52-ROOF-GRAIN (t41 / t47): the neighbours' grey roofs behind the parapets read as perfectly flat slabs. Each
    // slope now carries one single-sided sheet 15 mm above the slab whose vertex colours shade broad sheet seams running
    // down the slope (~0.87 m sheets; a soft 0.32 m wide, <= 7 % deep lap trough easing into a faintly lit lap edge,
    // per-sheet tone within +/-2.5 %, eave shade toward the parapet gutter, a touch darker under the ridge). Every
    // transition is a linear vertex ramp >= 0.16 m wide (no hard lines, no sub-pixel ribs) and the contrast halves on
    // the far houses, so nothing shimmers or moires on the approach. Sheet edges are closed by lead-grey edge flashing
    // sunk into the slab: eave apron behind the parapet, ridge apron tucked under the ridge cap, side aprons at the
    // party walls (+ a short upstand on the stucco firewalls; the main house's firewalls keep their PARTY-COPING lead,
    // which the trim here stops 1 cm short of). All tops sit at distinct heights (no coplanar faces). Deterministic
    // hash only (no `r` draws), existing `plain` bag only (no new draws).
    {
      const hs = (k: number) => { const v = Math.sin(k * 127.1 + 311.7) * 43758.5453; return v - Math.floor(v) }
      const RC = new THREE.Color(o.roof), FLC = '#6c7073', I4 = new THREE.Matrix4(), SO = 0.085
      const XA = x0 + 0.39, XB = x1 - 0.39, NS = Math.max(1, Math.round((XB - XA) / 0.87)), SP = (XB - XA) / NS
      const g = 1 - 0.5 * THREE.MathUtils.smoothstep(Math.abs(xc), 14, 44) // far houses: half contrast
      const SU = [0, 0.16, 0.4, SP - 0.16, SP], SK = [0.93, 1.015, 1, 0.98, 0.93].map((k) => 1 + (k - 1) * g)
      for (const [za, ya, zb, yb] of [[FZ - 0.3, 8.0, -566.2, 10.4], [-566.2, 10.4, -572, 7.6]]) {
        const [eY, eZ, rY, rZ] = ya < yb ? [ya, za, yb, zb] : [yb, zb, ya, za] // eave / ridge ends
        const len = Math.hypot(rZ - eZ, rY - eY), uy = (rY - eY) / len, uz = (rZ - eZ) / len // up-slope unit
        const ny = Math.abs(uz), nz = uz < 0 ? uy : -uy, tilt = Math.atan2(-(rY - eY), rZ - eZ) // upward slope normal
        const TS = [0.02, 0.9, len - 0.9, len - 0.06], TK = [1 - 0.14 * g, 1, 1, 1 - 0.1 * g]
        const p: number[] = [], n: number[] = [], kk: number[] = []
        for (let s = 0; s < NS; s++) {
          const tone = 1 + 0.05 * g * (hs(xc * 3.1 + s * 7.3 + (uz < 0 ? 0 : 53)) - 0.5)
          for (let i = 0; i < SU.length - 1; i++) for (let j = 0; j < TS.length - 1; j++) {
            const quad = [[i, j], [i + 1, j], [i + 1, j + 1], [i, j + 1]]
            for (const c of uz > 0 ? [0, 2, 1, 0, 3, 2] : [0, 1, 2, 0, 2, 3]) { // wound to face the upward normal
              const a = quad[c][0], b = quad[c][1], t = TS[b]
              p.push(XA + s * SP + SU[a], eY + uy * t + ny * SO, eZ + uz * t + nz * SO)
              n.push(0, ny, nz)
              kk.push(SK[a] * TK[b] * tone)
            }
          }
        }
        const v0 = plain.p.length / 3
        plain.add({ p, n, uv: new Array((p.length / 3) * 2).fill(0), count: p.length / 3 }, I4, '#ffffff')
        const C = plain.c
        for (let q = 0; q < kk.length; q++) { const c = (v0 + q) * 3; C[c] = RC.r * kk[q]; C[c + 1] = RC.g * kk[q]; C[c + 2] = RC.b * kk[q] }
        // edge flashing: boxes on the slope, x range, along-slope range from the eave, height range above the slope line
        const vFl = plain.p.length / 3
        const fl = (xa: number, xb: number, ta: number, tb: number, oa: number, ob: number) => {
          const tm = (ta + tb) / 2, om = (oa + ob) / 2
          Bx(plain, (xa + xb) / 2, eY + uy * tm + ny * om, eZ + uz * tm + nz * om, Math.abs(xb - xa), ob - oa, tb - ta, FLC, 0, tilt)
        }
        fl(x0 + 0.38, x1 - 0.38, 0, 0.32, 0.06, 0.11) // eave apron behind the parapet
        fl(x0 + 0.38, x1 - 0.38, len - 0.5, len - 0.06, 0.06, 0.11) // ridge apron (upper end inside the ridge cap)
        for (const [e, d] of [[x0, 1], [x1, -1]]) {
          const own = Math.abs(e) === 5 // main-house firewall: already carries lead junction flashing out to 0.36
          fl(e + d * (own ? 0.37 : 0.2), e + d * 0.46, 0.03, len - 0.08, 0.06, 0.1) // side apron over the sheet edge
          if (!own) fl(e + d * 0.2, e + d * 0.225, 0.05, len - 0.3, 0.06, 0.22) // upstand against the stucco firewall
        }
        shadePlain(vFl, (x, _y, z, _nx, fy) => (fy > 0.5 ? 1 : 0.84) * (1 + 0.03 * Math.sin(x * 2.1 + z * 3.3)))
      }
    }
    A(fb, ix0, ix1, 0, 7.8, -571, -571.4, fcol) // back wall

    // balcony slab + verandah floor
    A(plain, ix0, ix1, 2.82, FL, BAL, FZ, '#d6cdbd')
    A(plain, ix0, ix1, 2.78, 2.9, BAL - 0.04, BAL + 0.06, o.trim)
    A(plain, ix0, ix1, FL, FL + 0.015, BAL + 0.1, FZ, o.bal)
    A(plain, ix0, ix1, 0, 0.24, BAL, FZ, '#7b3d30')
    for (let x = ix0; x < ix1 - 0.01; x += 0.3) for (const z of [BAL - 0.15, FZ + 0.15]) A(plain, x, x + 0.15, 0.24, 0.25, z - 0.08, z + 0.08, '#efe6d2')
    for (let x = ix0; x < ix1 - 0.01; x += 0.3) for (const z of [BAL - 0.15, FZ + 0.15]) A(plain, x + 0.15, x + 0.3, 0.24, 0.25, z - 0.08, z + 0.08, '#1e1c1b')
    A(plain, gDoor[0] - 0.3, gDoor[1] + 0.3, 0, 0.12, BAL + 0.4, BAL, '#c7bba5')
    aoFloor(ix0, ix1, FZ + 0.2, FZ - 0.2, 0.255, 0.55)
    aoFloor(ix0, ix1, FZ + 0.2, FZ - 0.2, FL + 0.02, 0.5)

    // posts, lace balustrade, frieze, brackets
    const posts = o.main ? [-4.6, -1.9, 1.9, 4.6] : [ix0 + 0.15, xc + (o.mir ? -0.6 : 0.6), ix1 - 0.15]
    const pz = BAL + 0.12
    for (const px of posts) {
      Cy(metal, px, FL + 1.95, pz, 0.045, 3.9, o.lace)
      Cy(metal, px, 1.53, pz, 0.05, 2.58, o.lace)
      for (const y of [FL + 0.08, 6.65, 0.32, 2.55]) Bx(metal, px, y, pz, 0.14, 0.1, 0.14, o.lace)
      blob(px, 0.26, pz, 0.3, 0.3, 0.45)
    }
    const LB = rect(0, 0, 256, 256, 512, 512), LF = rect(256, 0, 256, 128, 512, 512), LK = rect(256, 128, 128, 128, 512, 512)
    for (let i = 0; i < posts.length - 1; i++) {
      const a = posts[i] + 0.05, b = posts[i + 1] - 0.05, n = Math.max(1, Math.round((b - a) / 0.9)), w = (b - a) / n
      for (let k = 0; k < n; k++) {
        const cx = a + w * (k + 0.5)
        lace.add(T.plane, xf(cx, FL + 0.49, pz, w, 0.84, 1), o.lace, 1, LB) // balustrade (top 3.91 < 4.0)
        lace.add(T.plane, xf(cx, 6.62, pz, w, 0.48, 1), o.lace, 1, LF) // frieze (bottom 6.38 > 6.0)
        lace.add(T.plane, xf(cx, 2.56, pz, w, 0.4, 1), o.lace, 1, LF) // ground verandah frieze
      }
      A(plain, a - 0.05, b + 0.05, FL + 0.9, FL + 0.97, pz - 0.05, pz + 0.05, o.trim) // handrail
      A(metal, a, b, FL + 0.04, FL + 0.08, pz - 0.02, pz + 0.02, o.lace)
      A(metal, a, b, 6.84, 6.88, pz - 0.02, pz + 0.02, o.lace)
    }
    for (const px of posts) for (const s of [-1, 1]) {
      if (o.main && Math.abs(px + s * 0.5) < 1.25) continue
      lace.add(T.plane, xf(px + s * 0.27, 6.15, pz, s * 0.44, 0.44, 1), o.lace, 1, LK)
    }
    // bullnose verandah roof (corrugated iron, striped)
    const curve: [number, number][] = [[FZ, 7.5], [FZ + 1.4, 7.42], [FZ + 2.3, 7.27], [FZ + 2.9, 7.08], [FZ + 3.3, 6.86], [FZ + 3.45, 6.7]]
    for (let k = 0; k < curve.length - 1; k++) {
      const [za, ya] = curve[k], [zb, yb] = curve[k + 1], len = Math.hypot(zb - za, yb - ya)
      for (let x = ix0; x < ix1 - 0.01; x += 0.38) {
        Bx(metal, x + 0.19, (ya + yb) / 2, (za + zb) / 2, 0.38, 0.05, len + 0.02, k % 2 ? o.roof === '#3f4650' ? '#d8d4c8' : '#e0dacb' : '#c8392f', 0, Math.atan2(-(yb - ya), zb - za))
      }
    }
    A(plain, ix0, ix1, 6.86, 6.98, FZ + 0.2, BAL + 0.1, '#f0eadf') // soffit lining (y 6.86 > 6)

    // front fence, gate pillars, garden
    const fc = o.main ? '#1d2220' : o.lace
    A(o.brick ? brick : plain, x0, x1, 0.1, 0.55, FENCE + 0.15, FENCE - 0.15, o.brick ? o.paint : '#d3c8b4')
    A(plain, x0, x1, 0.55, 0.62, FENCE + 0.19, FENCE - 0.19, '#cdbf9f')
    for (let x = x0 + 0.06; x < x1; x += 0.13) {
      const gate = x > gDoor[0] - 0.05 && x < gDoor[1] + 0.05
      const h = gate ? 1.2 : 1.35
      Cy(metal, x, 0.62 + h / 2, FENCE, 0.011, h, fc, T.cyl6)
      Bx(metal, x, 0.62 + h + 0.05, FENCE, 0.035, 0.1, 0.035, fc, Math.PI / 4)
    }
    A(metal, x0, x1, 0.75, 0.78, FENCE - 0.02, FENCE + 0.02, fc)
    A(metal, x0, x1, 1.78, 1.81, FENCE - 0.02, FENCE + 0.02, fc)
    for (const gx of [gDoor[0] - 0.2, gDoor[1] + 0.2]) {
      A(plain, gx - 0.16, gx + 0.16, 0.1, 1.75, FENCE + 0.16, FENCE - 0.16, '#ddd2bd')
      A(plain, gx - 0.2, gx + 0.2, 1.75, 1.85, FENCE + 0.2, FENCE - 0.2, '#cfc2a6')
      Sp(plain, gx, 1.98, FENCE, 0.22, 0.22, 0.22, '#d6caaf', T.sph)
    }
    aoFloor(x0, x1, FENCE + 0.45, FENCE - 0.45, 0.16, 0.4)
    A(ground, x0, x1, 0, 0.08, FENCE - 0.15, BAL, GRASS)
    // tessellated path gate -> steps
    for (let z = FENCE - 0.15; z > BAL + 0.01; z -= 0.3) for (let x = gDoor[0]; x < gDoor[1] - 0.01; x += 0.25) {
      const odd = (Math.round((z - FENCE) / 0.3) + Math.round((x - gDoor[0]) / 0.25)) % 2
      A(plain, x, x + 0.25, 0.08, 0.1, z, z - 0.3, odd ? '#efe7d6' : '#7b3528')
    }
    // garden beds
    const flowers = ['#d9435d', '#f2f0ea', '#e8a1b6', '#f0c84a', '#7d6fd0']
    for (let i = 0; i < 16; i++) {
      const x = R(ix0 + 0.2, ix1 - 0.2)
      if (x > gDoor[0] - 0.4 && x < gDoor[1] + 0.4) continue
      const z = R(FENCE - 0.5, BAL + 0.6), s = R(0.35, 0.8)
      Sp(foliage, x, 0.1 + s * 0.4, z, s, s * 0.8, s, pick(['#3f5c2b', '#4e6b31', '#5f7a38', '#3a522a']))
      if (r() < 0.6) for (let k = 0; k < 5; k++) Sp(foliage, x + R(-s, s) * 0.5, 0.1 + s * 0.8, z + R(-s, s) * 0.5, 0.09, 0.08, 0.09, pick(flowers))
      blob(x, 0.085, z, s * 1.8, s * 1.8, 0.35)
    }
    // potted plants on balcony (well away from the path box)
    for (const px of o.main ? [-3.6, 3.6] : [xc + (o.mir ? 1.4 : -1.4)]) {
      const ps = 6400 + Math.round(px * 10)
      potPlant(px, FL, BAL - 0.6, 0.44, '#a65a3c', ps, ps % 2 ? 1 : 0, FL + 0.02)
      blob(px, FL + 0.02, BAL - 0.6, 0.7, 0.7, 0.5)
    }
  }

  // palette for neighbours: sandstone / pale-apricot render, black iron
  const paints = [
    { brick: false, paint: '#d9c29c', trim: '#e6d6b8', lace: '#161818', door: '#2b2724', roof: '#4a4f55', bal: '#6d5a48' }, // sandstone
    { brick: false, paint: '#efcdb2', trim: '#f4e2d0', lace: '#151617', door: '#3a2f28', roof: '#4b535e', bal: '#7a4a3a' }, // pale apricot render
    { brick: false, paint: '#cfb48c', trim: '#e2d1b2', lace: '#181a1a', door: '#1f2a33', roof: '#464c54', bal: '#6a5442' }, // deeper sandstone
    { brick: false, paint: '#f2d6bf', trim: '#f6e8da', lace: '#141516', door: '#4a2e24', roof: '#4b535e', bal: '#7b4a3a' }, // apricot
    { brick: false, paint: '#dcc7a4', trim: '#ebdcc0', lace: '#171919', door: '#2e3a30', roof: '#42484f', bal: '#6d5a48' }, // sandstone
    { brick: false, paint: '#ebc4a6', trim: '#f3e0cc', lace: '#151515', door: '#2a2a2c', roof: '#4a5058', bal: '#7a4636' }, // apricot
  ]
  terrace(-5, 5, { main: true, brick: true, paint: MAINB, trim: MAINB, lace: STEEL, door: '#c8903e', mir: false, roof: '#a9adb0', bal: '#8d8882' })
  const bounds: number[] = [-5, 5]
  for (const s of [-1, 1]) for (let k = 0; k < 7; k++) {
    const a = s * (5 + k * 6), b = s * (11 + k * 6)
    terrace(Math.min(a, b), Math.max(a, b), { ...paints[(k * 2 + (s > 0 ? 1 : 0)) % paints.length], mir: (k + (s > 0 ? 1 : 0)) % 2 === 0 })
    bounds.push(s * (11 + k * 6))
  }
  for (const bx of bounds) if (Math.abs(bx) === 5) sideWall(bx); else wingWall(bx, '#e7dcc6')
  // behind the row: rear wings + yards to z -600
  A(ground, -75, 75, 0, 0.06, -571.4, -600, '#55623a')
  for (let x = -47; x < 47; x += 6) {
    A(brick, x + 0.4, x + 3.4, 0, 4.4, -571.4, -582, '#f0e4da')
    Bx(plain, x + 1.9, 4.9, -576.7, 3.3, 0.12, 10.8, '#4b535e', 0, 0.12)
    A(plain, x, x + 0.1, 0, 1.8, -582, -598, '#8a7a62')
  }

  // ========== MAIN HOUSE: OPEN FRENCH DOORS (swung inside against the reveals, |x|>=1.32) ==========
  for (const s of [-1, 1]) {
    const xd = s * 1.36, z0 = IZ, z1 = IZ - 1.28, zc = (z0 + z1) / 2, DC = '#f1eee6' // white-painted tall casements
    const vDoor = plain.p.length / 3
    A(plain, xd - 0.03, xd + 0.03, FL, FL + 0.92, z0, z1, DC) // lower panel
    A(plain, xd - 0.03, xd + 0.03, 5.9, 6.02, z0, z1, DC) // top rail
    A(plain, xd - 0.035, xd + 0.035, FL, 6.02, z0, z0 - 0.08, DC) // hinge stile
    A(plain, xd - 0.035, xd + 0.035, FL, 6.02, z1 + 0.08, z1, DC) // lock stile
    A(plain, xd - 0.035, xd + 0.035, FL + 0.92, 5.9, zc - 0.025, zc + 0.025, DC) // muntin
    // DOOR-DEPTH (PM t50): the lower panels read as one flat white slab. Now a framed timber bottom: kick rail, lock
    // rail (top 5 mm above the old slab top, so no coplanar faces) and a centre muntin under the glazing muntin, all
    // flush with the stiles (|x - xd| 0.035), leave two shallow 5 mm inset fields (the old slab face) each ringed on
    // both leaf faces by a small round bead moulding in the frame corner. Undersides shaded and a soft hinge-side
    // ambient contact (leaf darkens toward the hinge stile / reveal corner) baked into the vertex colours. Existing
    // `plain` bag only (no new draws), no `r` draws; everything stays |x| >= 1.32 and below the glazing (y <= FL+0.925).
    {
      const zA = z0 - 0.08, zB = z1 + 0.08, PY0 = FL + 0.2, PY1 = FL + 0.8, MW = 0.04, BR0 = 0.0065, E = 0.005
      A(plain, xd - 0.035, xd + 0.035, FL, PY0, zA + E, zB - E, DC) // kick rail (ends buried in the stiles)
      A(plain, xd - 0.035, xd + 0.035, PY1, FL + 0.925, zA + E, zB - E, DC) // lock rail under the glazing
      A(plain, xd - 0.035, xd + 0.035, PY0 - E, PY1 + E, zc + MW, zc - MW, DC) // centre muntin (lower panel)
      for (const [za, zb] of [[zA, zc + MW], [zc - MW, zB]] as const) for (const f of [-1, 1]) {
        const bx = xd + f * (0.03 + BR0 * 0.6), ya = PY0 + BR0, yb = PY1 - BR0, zi = za - BR0, zo = zb + BR0
        Sg(plain, [bx, ya, zi + BR0], [bx, ya, zo - BR0], BR0, '#f6f4ee', T.cyl) // bottom bead
        Sg(plain, [bx, yb, zi + BR0], [bx, yb, zo - BR0], BR0, '#f6f4ee', T.cyl) // top bead
        for (const zz of [zi, zo]) Sg(plain, [bx, ya - BR0, zz], [bx, yb + BR0, zz], BR0, '#f6f4ee', T.cyl) // side beads
      }
      const ss = THREE.MathUtils.smoothstep
      shadePlain(vDoor, (_x, y, z, _nx, ny) => {
        const hinge = 1 - 0.13 * (1 - ss(z0 - z, 0.02, 0.42)) // ambient contact into the hinge corner
        const face = y < FL + 0.93 && ny < -0.5 ? 0.8 : 1 // shaded bead / rail undersides
        return hinge * face
      })
    }
    // (no opaque pane in the open leaves: glazing left clear)
    // DOOR-HARDWARE (PM t50): aged-brass knob sets seated on the lock stile (z1..z1+0.08), both leaf faces: backplate
    // flush on the stile, rose, short stem, knob (inner knob tip |x| ~1.24, clear of the x±1 camera corridor).
    // Hinge barrels sit in the corner between the leaf face and the architrave's room face. Existing `metal` bag.
    const BR = '#a8884c', BRD = '#7d6539', yk = FL + 1.05, zk = z1 + 0.04
    // DOOR-CONTACT (PM t54): the knobs read as two isolated gold dots floating off the stile. One continuous spindle
    // now runs straight through the solid lock stile (x xd±0.035) from knob centre to knob centre, each face gets a
    // backplate sunk 2 mm into the stile, a rose bedded on it and a tapered shank collar the knob seats onto, so the
    // metal is unbroken from stile to knob on both sides. Knobs pulled in 1 cm: inner tip |x| ~1.24 (more clearance).
    const KO = 0.058 // knob centre offset from the stile face
    Sg(metal, [xd - (0.035 + KO), yk, zk], [xd + (0.035 + KO), yk, zk], 0.0105, '#7a6238', T.cyl) // through-spindle
    for (const f of [-1, 1]) {
      const d = f * s, fx = xd + d * 0.035
      Bx(metal, fx + d * 0.002, yk, zk, 0.008, 0.2, 0.048, BRD) // backplate (2 mm into the stile)
      Bx(metal, fx + d * 0.0065, yk - 0.06, zk, 0.002, 0.018, 0.006, '#2a2218') // keyhole
      Sg(metal, [fx + d * 0.004, yk, zk], [fx + d * 0.018, yk, zk], 0.022, '#8a6f3e', T.cyl) // rose bedded on the plate
      Sg(metal, [fx + d * 0.016, yk, zk], [fx + d * (KO - 0.012), yk, zk], 0.0135, '#7a6238', T.cyl) // shank collar into the knob
      Sp(metal, fx + d * KO, yk, zk, 0.055, 0.05, 0.055, BR, T.sph) // knob
    }
    for (const y of [FL + 0.3, FL + 1.55, 5.7]) {
      const hx = s * 1.313, hz = IZ - 0.052
      Cy(metal, hx, y, hz, 0.013, 0.11, BR) // barrel against leaf face (x 1.325) + architrave face (z IZ-0.04)
      for (const e of [-1, 1]) Cy(metal, hx, y + e * 0.06, hz, 0.008, 0.014, BRD) // finial / pin caps
      Bx(metal, s * 1.3265, y, IZ - 0.07, 0.003, 0.1, 0.036, BRD) // leaf flap on the hinge stile
      Bx(metal, s * 1.285, y, IZ - 0.0415, 0.036, 0.1, 0.003, BRD) // jamb flap on the architrave
    }
    // inner architrave (|x| >= 1.3)
    A(plain, s * 1.3, s * 1.44, FL, 6.45, IZ, IZ - 0.04, '#f4f1ea')
  }
  A(plain, -1.44, 1.44, 6.45, 6.57, IZ, IZ - 0.04, '#f4f1ea')
  // BALCONY-THRESHOLD (PM t50): the open doors met the floor on a flat dark slab with no readable sill. Now a narrow
  // worn timber threshold: outer sill (top FL+0.045) with short horns buried into the brick past the jambs and a
  // rounded nosing 3 cm proud over the deck, a recessed weather-strip groove (rubber seal 6-11 mm below the timber
  // faces on a dark bed), and an inner sill (top FL+0.04, same step to the boards as before). Foot-worn lighter /
  // greyer centre, darker grime at the jambs, shaded nose and groove walls baked into the vertex colours; soft contact
  // shadows sit along both jamb feet and at the nose on the deck. Every face is offset >= 1 mm from its neighbours
  // (no coplanar visible faces). Existing `plain` / `decal` bags (no new draws), no `r` draws; all below y 3.05.
  {
    const TH = '#7d5f44', THO = FL + 0.045, THI = FL + 0.04, ZN = FZ + 0.03, ZG0 = FZ - 0.14, ZG1 = FZ - 0.155
    const vTh = plain.p.length / 3
    for (const [xa, xb] of [[-1.34, -0.8], [-0.8, -0.28], [-0.28, 0.28], [0.28, 0.8], [0.8, 1.34]] as const) A(plain, xa, xb, FL, THO, ZN, ZG0, TH) // outer sill
    Bx(plain, 0, THO, ZN, 2.68, 0.013, 0.013, TH, 0, Math.PI / 4) // rounded nosing arris
    for (const [xa, xb] of [[-1.295, -0.8], [-0.8, -0.28], [-0.28, 0.28], [0.28, 0.8], [0.8, 1.295]] as const) A(plain, xa, xb, FL, THI, ZG1, IZ, TH) // inner sill
    A(plain, -1.295, 1.295, FL, FL + 0.028, ZG0 + 0.005, ZG1 - 0.005, '#2e2620') // groove bed (sides buried in both sills)
    const vThEnd = plain.p.length / 3
    A(plain, -1.29, 1.29, FL + 0.02, FL + 0.034, ZG0 - 0.003, ZG1 + 0.003, '#2a2826') // recessed rubber weather strip
    {
      const ss = THREE.MathUtils.smoothstep, P = plain.p, N = plain.n, C = plain.c
      for (let i = vTh; i < vThEnd; i++) {
        const x = Math.abs(P[i * 3]), ny = N[i * 3 + 1], nz = N[i * 3 + 2]
        const wear = 1 - ss(x, 0.3, 1.05) // trodden centre
        const face = ny > 0.5 ? 1 : ny < -0.5 ? 0.6 : nz > 0.5 ? (P[i * 3 + 2] > FZ ? 0.84 : 0.7) : 0.74 // groove walls shaded
        const k = face * (0.9 + 0.14 * wear) * (1 - 0.14 * ss(x, 1.12, 1.3)) // grime into the jamb corners
        const g = ny > 0.5 ? 0.1 * wear : 0 // weathered silver-grey where worn
        const L = (C[i * 3] + C[i * 3 + 1] + C[i * 3 + 2]) / 3
        C[i * 3] = (C[i * 3] * (1 - g) + L * g) * k; C[i * 3 + 1] = (C[i * 3 + 1] * (1 - g) + L * g) * k; C[i * 3 + 2] = (C[i * 3 + 2] * (1 - g) + L * g * 1.04) * k
      }
    }
    // contact shadows: along each jamb foot on both sills (peak on the jamb face x ±1.28), and at the nose on the deck
    for (const s of [-1, 1]) {
      aoFloor(s * 1.24, s * 1.32, ZN, ZG0, THO + 0.0015, 0.32)
      aoFloor(s * 1.24, s * 1.32, ZG1, IZ, THI + 0.0015, 0.3)
    }
    aoFloor(-1.34, 1.34, ZN - 0.05, ZN + 0.05, FL + 0.0375, 0.34)
  }
  // deep white reveal linings for the opening
  // BALCONY-DEPTH: same white linings and extents, with depth baked into the vertex colours: each jamb eases
  // slightly darker from the outer arris into the reveal, darkens at its foot where it meets the sill, and the
  // head soffit reads shaded. A soft contact shadow sits on the deck in front of the threshold edge.
  const vRev = plain.p.length / 3
  for (const s of [-1, 1]) {
    A(plain, s * 1.3, s * 1.28, FL, FL + 0.3, FZ, IZ, '#f2efe8') // jamb foot (sill contact gradient)
    A(plain, s * 1.3, s * 1.28, FL + 0.3, 6.45, FZ, IZ, '#f2efe8')
  }
  A(plain, -1.3, 1.3, 6.43, 6.45, FZ, IZ, '#f2efe8')
  shadePlain(vRev, (_x, y, z, _nx, ny) => (1 - (0.12 * (FZ - z)) / WT) * (y < FL + 0.01 ? 0.82 : 1) * (ny < -0.5 ? 0.86 : 1))
  aoFloor(-1.36, 1.36, FZ + 0.16, FZ, FL + 0.036, 0.3) // sill contact shadow on the deck

  // ========== MAIN HOUSE INTERIOR (minimal sunlit empty bedroom) ==========
  const WALL = '#f7f0e0', CEIL = '#f8f4ea', SKIRT = '#f5f2ea', TRIMI = '#f5f1e8', WHT = '#f4f1ea'
  A(wood, -RX, RX, 2.85, FL, IZ, BZ, '#cdb69a') // satin honey-brown aged boards (tone baked into the texture)
  const vRoom = plain.p.length / 3
  A(plain, -RX, RX, CE, CE + 0.2, IZ, BZ, CEIL)
  // ROOM-BOUNCE (t51 isolated view): the far wall read uniformly flat - one 4-vertex face can only carry a linear
  // ramp. The back-wall and party-wall plaster skins (same extents / colour) are now split into cells, denser toward
  // the rear corners and the skirting, so the vertex shading below can carry a soft non-linear falloff into the rear
  // corners, a faint contact just above the skirting and a gentle warm floor bounce low on the wall. No exposure /
  // material change, no screen pass, no `r` draws, no new draw calls.
  const RK = [0, 0.12, 0.3, 0.6, 1.0, 1.6, 2.4]
  const PWX = 2.4, PWY0 = FL + 0.9, PWY1 = CE - 0.7 // PICTURE-WINDOW: one large fixed pane in the back wall (aligned to the skin cells)
  const uniq = (a: number[]) => [...new Set(a.map((v) => +v.toFixed(4)))].sort((p, q) => p - q)
  const BXS = uniq(RK.flatMap((k) => [-RX + k, RX - k])) // back-wall x breaks
  const BZS = uniq([...RK.map((k) => BZ + k), IZ]) // party-wall z breaks
  const WYS = [FL, FL + 0.225, FL + 0.35, FL + 0.55, FL + 0.9, FL + 1.5, CE - 0.7, CE] // wall height breaks (skirting top first)
  /** distance to the nearest rear corner along the run: back-wall run -> to the party wall, party-wall run -> to the back wall */
  const rearD = (x: number, z: number) => (z < BZ + 0.06 ? RX - Math.abs(x) : Math.abs(x) > RX - 0.06 ? z - BZ : 99)
  // party walls (brick core) + ivory plaster skins
  for (const s of [-1, 1]) {
    A(brick, s * RX, s * (RX + 0.4), 0, 7.2, FZ, BZ - 0.4, '#f1e5da')
    for (let j = 0; j < WYS.length - 1; j++) for (let i = 0; i < BZS.length - 1; i++) A(plain, s * RX, s * (RX - 0.02), WYS[j], WYS[j + 1], BZS[i], BZS[i + 1], WALL)
  }
  for (let j = 0; j < WYS.length - 1; j++) for (let i = 0; i < BXS.length - 1; i++) if (!(Math.abs(BXS[i] + BXS[i + 1]) / 2 < PWX && WYS[j] >= PWY0 - 1e-6 && WYS[j + 1] <= PWY1 + 1e-6)) A(plain, BXS[i], BXS[i + 1], WYS[j], WYS[j + 1], BZ, BZ + 0.02, WALL) // PICTURE-WINDOW opening
  // CORNER-BANDS (PM t52): ROOM-CORNERS used LINE decals, but the decal alphaMap reads the canvas green channel,
  // which is ~1 wherever alpha > 0, so each strip rendered as a hard-edged dark rectangle. The plane separation is
  // now continuous vertex shading on the ceiling + plaster skins only (linear across each whole face, no edges):
  // ceiling eases darker toward the back wall, back wall toward the cornice, party walls toward the back corners.
  // ROOM-BOUNCE: on top of those linear ramps the wall skins ease softly darker into the rear corners (a touch more
  // where they meet the floor / cornice), take a faint contact just above the skirting, and carry a slight warm
  // floor bounce that falls off with height. Local multipliers only (open wall centre unchanged).
  {
    const cl = THREE.MathUtils.clamp, ss = THREE.MathUtils.smoothstep, D = IZ - BZ, SKT = FL + 0.225
    const P = plain.p, N = plain.n, C = plain.c
    for (let i = vRoom; i < P.length / 3; i++) {
      const x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2], nx = N[i * 3], ny = N[i * 3 + 1], nz = N[i * 3 + 2]
      const tz = cl((IZ - z) / D, 0, 1), ty = cl((y - FL) / (CE - FL), 0, 1)
      let k = 1, warm = 0
      if (ny < -0.5) k = 1 - 0.08 * tz // ceiling underside
      else if (nz > 0.5 || x * nx < 0) {
        k = nz > 0.5 ? 1 - 0.09 * ty : (1 - 0.07 * tz) * (1 - 0.04 * ty) // back wall face / party wall room faces
        const dy = y - SKT, c = 1 - ss(rearD(x, z), 0, 1.6)
        const lo = 1 - ss(dy, 0, 0.45), hi = ss(y, CE - 1.2, CE - 0.26)
        k *= (1 - 0.1 * c) * (1 - 0.06 * lo) * (1 - 0.04 * c * (lo + hi))
        warm = 0.035 * (1 - ss(dy, 0.15, 1.5)) * (1 - 0.5 * c)
      }
      C[i * 3] *= k * (1 + warm); C[i * 3 + 1] *= k * (1 + 0.3 * warm); C[i * 3 + 2] *= k * (1 - 0.6 * warm)
    }
  }
  // front wall plaster skin (with the same three openings), room side of the brick
  wallHoles(plain, -RX, RX, FL, CE, IZ, IZ - 0.02, [[-1.3, 1.3, FL, 6.45], [-3.95, -2.85, 3.7, 6.05], [2.85, 3.95, 3.7, 6.05]], WALL)
  // white skirting + stepped ceiling cornice
  const ring4 = (y0: number, y1: number, d: number, col: string, split = false) => {
    // ROOM-BOUNCE: `split` cuts the back / party runs at the same rear-corner breaks as the plaster skins
    const xs = split ? BXS : [-RX, RX], zs = split ? BZS : [BZ, IZ]
    for (let i = 0; i < xs.length - 1; i++) A(plain, xs[i], xs[i + 1], y0, y1, BZ, BZ + d, col)
    for (const s of [-1, 1]) for (let i = 0; i < zs.length - 1; i++) A(plain, s * RX, s * (RX - d), y0, y1, zs[i], zs[i + 1], col)
    for (const [a, b] of [[-RX, -1.44], [1.44, RX]]) A(plain, a, b, y0, y1, IZ, IZ - d, col)
  }
  const vSkirt = plain.p.length / 3
  ring4(FL, FL + 0.2, 0.025, SKIRT, true)
  ring4(FL + 0.2, FL + 0.225, 0.04, SKIRT, true)
  // ROOM-TRIM (t53): the broad right-wall skirting read as one featureless strip blending into the ivory plaster. A
  // restrained stepped top profile now climbs back from the 4 cm nosing to the plaster (10 mm ledge, then 6 mm and
  // 4 mm steps proud of the 2 cm skin; each step buried 1 mm in the one below, so no coplanar faces), risers a touch
  // shaded against the lit treads, and the nosing underside carries a soft shadow line. Same runs / rear-corner
  // splits as the skirting (and wrapped identically round the chimney breast below). Existing `plain` bag, no `r` draws.
  const vStep = plain.p.length / 3
  ring4(FL + 0.224, FL + 0.237, 0.03, SKIRT, true)
  ring4(FL + 0.236, FL + 0.246, 0.024, SKIRT, true)
  const SKSTEP = (_x: number, _y: number, _z: number, _nx: number, ny: number) => (Math.abs(ny) < 0.5 ? 0.94 : 1) // risers vs treads
  const SKNOSE = (_x: number, y: number, _z: number, _nx: number, ny: number) => (y > 4 ? 1 : ny < -0.5 ? 0.78 : 1) // nosing underside
  shadePlain(vStep, SKSTEP)
  shadePlain(vSkirt, SKNOSE)
  // ROOM-BOUNCE: skirting eases darker into the rear corners and toward its foot on the boards (vertical faces only)
  {
    const ss = THREE.MathUtils.smoothstep
    shadePlain(vSkirt, (x, y, z, _nx, ny) => (1 - 0.1 * (1 - ss(rearD(x, z), 0, 1.4))) * (Math.abs(ny) < 0.5 ? 1 - 0.1 * (1 - ss(y - FL, 0, 0.2)) : 1))
  }
  // ROOM-TRIM: naturally shaded floor joint. A tight contact band on the boards along each skirting foot (body face
  // 2.5 cm off the wall): small flat cells sample the solid core of the blob atlas so the falloff comes only from
  // per-vertex alpha (no hard-edged LINE rectangles), strongest at the joint and easing quadratically to nothing 6 cm
  // out. Inner corners overlap for a slightly deeper corner contact. Existing `decal` bag, no new draws, no `r` draws.
  const SKC = rect(40, 40, 48, 48, 256, 128), SKW = 0.06, SKA = 0.26, SKY = FL + 0.0035, SKF = 0.025
  /** contact band off a skirting face: `alongX` run (face z = c) or along z (face x = c), outward `dir`, run a0..a1 */
  const footStrip = (alongX: boolean, c: number, dir: number, a0: number, a1: number) => {
    const ed = [0, 0.12, 0.3, 0.55, 1].map((t) => c + dir * t * SKW), DP = decal.p, DC = decal.c
    for (let k = 0; k < ed.length - 1; k++) {
      const m = (ed[k] + ed[k + 1]) / 2, w = Math.abs(ed[k + 1] - ed[k]), v0 = DP.length / 3
      if (alongX) decal.add(T.plane, xf((a0 + a1) / 2, SKY, m, a1 - a0, w, 1, 0, -Math.PI / 2), '#000000', 1, SKC)
      else decal.add(T.plane, xf(m, SKY, (a0 + a1) / 2, w, a1 - a0, 1, 0, -Math.PI / 2), '#000000', 1, SKC)
      for (let v = v0; v < DP.length / 3; v++) {
        const t = Math.min(1, Math.abs(DP[v * 3 + (alongX ? 2 : 0)] - c) / SKW)
        DC[v * 4 + 3] = SKA * (1 - t) * (1 - t)
      }
    }
  }
  footStrip(false, RX - SKF, -1, BZ, IZ) // right party wall (the broad uninterrupted run)
  footStrip(true, BZ + SKF, 1, -RX, RX) // back wall
  for (const [a, b] of [[-RX, -1.3], [1.3, RX]] as const) footStrip(true, IZ - SKF, -1, a, b) // front wall, to the architraves
  // (left party wall + chimney-breast returns: see the chimney block)
  ring4(CE - 0.12, CE, 0.1, TRIMI)
  ring4(CE - 0.2, CE - 0.12, 0.05, TRIMI)
  ring4(CE - 0.26, CE - 0.2, 0.025, TRIMI)

  // ---- chimney breast: built on the left party wall (x = -RX) at z -563.15, then mirrored onto the RIGHT wall and moved back (see below) ----
  const chimSnap = Object.values(bags).map((b) => b.p.length)
  {
    const ZC = -563.15, HW = 0.85, XF = -4.35, z0 = ZC + HW, z1 = ZC - HW, SURR = '#f6f3ec', IRON = '#24211e', DARK = '#0c0b0a'
    A(plain, -RX, XF, FL, CE, z0, z1, WALL) // breast
    // skirting + cornice wrapped round the breast
    const vBSk = plain.p.length / 3
    const wrapB = (y0: number, y1: number, d: number) => {
      // skirting stops against the surround plinths (it used to run across the iron insert face)
      if (y0 < 4) { A(plain, XF, XF + d, y0, y1, z0 + d, ZC + 0.75, SKIRT); A(plain, XF, XF + d, y0, y1, ZC - 0.75, z1 - d, SKIRT) }
      else A(plain, XF, XF + d, y0, y1, z0 + d, z1 - d, TRIMI)
      A(plain, -RX, XF, y0, y1, z0, z0 + d, y0 < 4 ? SKIRT : TRIMI)
      A(plain, -RX, XF, y0, y1, z1 - d, z1, y0 < 4 ? SKIRT : TRIMI)
    }
    for (const [y0, y1, d] of [[FL, FL + 0.2, 0.025], [FL + 0.2, FL + 0.225, 0.04], [CE - 0.12, CE, 0.1], [CE - 0.2, CE - 0.12, 0.05], [CE - 0.26, CE - 0.2, 0.025]] as const) wrapB(y0, y1, d)
    // ROOM-TRIM: same stepped top profile + shading carried round the breast returns (mitred by the same d-offsets
    // as the skirting, so the steps turn each external corner continuously), with the room skirting's foot easing
    const vBStep = plain.p.length / 3
    wrapB(FL + 0.224, FL + 0.237, 0.03)
    wrapB(FL + 0.236, FL + 0.246, 0.024)
    shadePlain(vBStep, SKSTEP)
    shadePlain(vBSk, (x, y, z, nx, ny) => (y > 4 ? 1 : SKNOSE(x, y, z, nx, ny) * (Math.abs(ny) < 0.5 ? 1 - 0.1 * (1 - THREE.MathUtils.smoothstep(y - FL, 0, 0.2)) : 1)))
    // floor joint along the left party wall either side of the breast, and round both returns (the front of the
    // breast stands on the hearth, which has its own contact ring)
    footStrip(false, -RX + SKF, 1, z0, IZ)
    footStrip(false, -RX + SKF, 1, BZ, z1)
    footStrip(true, z0 + SKF, 1, -RX, XF)
    footStrip(true, z1 - SKF, -1, -RX, XF)
    // VENT-DEPTH: small vent high on the breast. Was a flat white plate with four grey stripes; now a shallow ivory
    // framed grille (same 0.26 x 0.18 footprint, 2 cm proud) round a shaded back plate, with four angled louvres
    // (outer edge dipping toward the room). Lit tops / shaded undersides / shaded frame reveals are baked into the
    // vertex colours; low-contrast tones and >= 6 mm parts keep it quiet and shimmer-free from the final hold.
    // Existing `plain` / `decal` bags (no new draws), no `r` draws.
    {
      const VF = '#f3ecdc', VL = '#ebe4d4', VB = '#a39b8e', VO = 0.13, VI = 0.106, VY0 = 6.1, VY1 = 6.28, BW = 0.024, VD = 0.02
      const vVent = plain.p.length / 3
      A(plain, XF, XF + 0.003, VY0 + 0.015, VY1 - 0.015, ZC + VI + 0.009, ZC - VI - 0.009, VB) // recessed back plate (edges under the frame)
      A(plain, XF, XF + VD, VY1 - BW, VY1, ZC + VO, ZC - VO, VF) // head rail
      A(plain, XF, XF + VD, VY0, VY0 + BW, ZC + VO, ZC - VO, VF) // bottom rail
      for (const s of [-1, 1]) A(plain, XF, XF + VD, VY0 + BW, VY1 - BW, ZC + s * VI, ZC + s * VO, VF) // stiles
      const ia = VY0 + BW, ib = VY1 - BW, pitch = (ib - ia) / 4
      for (let k = 0; k < 4; k++) Bx(plain, XF + 0.009, ia + pitch * (k + 0.5), ZC, 0.026, 0.006, 2 * VI + 0.01, VL, 0, 0, -0.6) // angled louvre (ends buried in the stiles)
      shadePlain(vVent, (_x, _y, _z, nx, ny) => (ny > 0.3 ? 1 : ny < -0.3 ? 0.76 : nx > 0.5 ? 0.98 : 0.86))
      aoWall(XF + 0.002, VY0, ZC, 2 * VO + 0.02, 0.04, Math.PI / 2, 0.12) // faint contact shadow under the frame
    }
    // low hearth of square brown tiles
    const HX = -3.72, HZ0 = z0 + 0.05, HZ1 = z1 - 0.05, HY = FL + 0.05
    // pale recessed grout bed (6 mm below the tile faces: crisp joints, no coplanar faces)
    const vBed = plain.p.length / 3
    A(plain, XF, HX, FL, HY - 0.006, HZ0, HZ1, '#8a8074')
    // FIREBOX-CONTACT: the exposed bed faces under the tile lip ease darker toward their foot on the boards (tops untouched)
    shadePlain(vBed, (_x, y, _z, _nx, ny) => (Math.abs(ny) > 0.5 ? 1 : 0.66 + 0.2 * THREE.MathUtils.smoothstep(y, FL, HY - 0.006)))
    const tileCols = ['#a8714c', '#9c6643', '#b57e57', '#a06b48', '#ae7652'] // lighter warm-brown tiles
    // HEARTH-TILE-FIT: the old 0.155 stepping only tested a 5 cm remainder, leaving a half-width sliver row at HZ1 and
    // uneven perimeter strips. Each axis now fits a whole tile count (nominal 0.155 pitch) with a fixed 14 mm joint
    // and an equal 12 mm margin at both ends, tiles stretched a hair to fill: centred field, no slivers. Same 4 x 12
    // tiles in the same x-outer / z-inner order, so the `r` draws are unchanged.
    const TG = 0.014, TM = 0.012
    const tileFit = (span: number) => { const n = Math.max(1, Math.round((span - 2 * TM + TG) / 0.155)); return [n, (span - 2 * TM - (n - 1) * TG) / n] as const }
    const [NTX, TWX] = tileFit(HX - XF), [NTZ, TWZ] = tileFit(HZ0 - HZ1)
    for (let i = 0; i < NTX; i++) for (let j = 0; j < NTZ; j++) {
      const x = XF + TM + i * (TWX + TG), xb = x + TWX, z = HZ0 - TM - j * (TWZ + TG), zb = z - TWZ
      const tc = new THREE.Color(pick(tileCols)).multiplyScalar(R(0.9, 1.05)) // same `r` draws, same order as before
      // IRON-MATERIAL: eased tile edges step 3 mm down to a darker arris so each grout joint casts a grazing line
      A(plain, x, xb, HY - 0.014, HY - 0.003, zb, z, tc.clone().multiplyScalar(0.78))
      A(plain, x + 0.004, xb - 0.004, HY - 0.003, HY, zb + 0.004, z - 0.004, tc)
    }
    // soot-darkened grout + tiles in front of the firebox (restrained, fades out toward the hearth front)
    blob(XF + 0.16, HY + 0.0035, ZC, 0.34, 0.62, 0.2)
    // white stepped surround: pilasters, frieze, moulded mantel shelf
    for (const [za, zb] of [[ZC + 0.73, ZC + 0.49], [ZC - 0.49, ZC - 0.73]] as const) {
      A(plain, XF, XF + 0.13, HY, 4.02, za, zb, SURR)
      A(plain, XF, XF + 0.15, HY, HY + 0.16, za + 0.02, zb - 0.02, SURR) // plinth
      A(plain, XF, XF + 0.16, 3.88, 4.02, za + 0.02, zb - 0.02, SURR) // capital
      A(plain, XF + 0.13, XF + 0.14, HY + 0.3, 3.8, za - 0.05, zb + 0.05, '#e9e5dc') // sunk panel line
    }
    A(plain, XF, XF + 0.1, 3.8, 4.02, ZC + 0.49, ZC - 0.49, SURR) // frieze
    // MANTEL-RELIEF (PM t54): the shelf read as a thin detached grey stripe - square box fronts, grey under-edge
    // arrises and AO decal strips hanging in front of the tier noses. Same overall depths / extents: each tier and
    // the shelf now end in a true half-round bullnose (box stops at the nose centre so no corner pokes through),
    // with the window-light highlight on the upper front and a soft shaded underside baked into the vertex colours,
    // and small bed-mould coves fill every re-entrant crease (shelf on tier 2, tier 2 on tier 1, tier 1 on the frieze
    // and on both pilaster capitals) so the shelf seats continuously onto the surround. Existing `plain` bag only
    // (no new draw calls), no `r` draws.
    const SN = 0.03, TN = 0.02 // shelf / tier nose radii (= half their thickness)
    A(plain, XF, XF + 0.16, 4.02, 4.06, ZC + 0.79, ZC - 0.79, SURR) // tier 1 (nose to XF+0.18)
    A(plain, XF, XF + 0.2, 4.06, 4.1, ZC + 0.83, ZC - 0.83, SURR) // tier 2 (nose to XF+0.22)
    A(plain, XF, XF + 0.26, 4.1, 4.16, ZC + 0.88, ZC - 0.88, SURR) // shelf (nose to XF+0.29)
    {
      const ss = THREE.MathUtils.smoothstep
      const vNose = plain.p.length / 3
      Sg(plain, [XF + 0.26, 4.13, ZC + 0.88], [XF + 0.26, 4.13, ZC - 0.88], SN, '#fdfbf6', T.cyl) // shelf bullnose
      Sg(plain, [XF + 0.2, 4.08, ZC + 0.83], [XF + 0.2, 4.08, ZC - 0.83], TN, '#fbf9f3', T.cyl) // tier 2 nose
      Sg(plain, [XF + 0.16, 4.04, ZC + 0.79], [XF + 0.16, 4.04, ZC - 0.79], TN, '#fbf9f3', T.cyl) // tier 1 nose
      // stepped highlight: brightest on the upper-front quarter facing the windows, easing into a soft (not grey)
      // shaded underside; flat end caps sit mid-tone
      shadePlain(vNose, (_x, _y, _z, nx, ny) => 0.86 + 0.14 * ss(0.5 + 0.5 * (0.6 * nx + 0.8 * ny), 0.25, 0.85))
      const vCove = plain.p.length / 3
      Sg(plain, [XF + 0.22, 4.1, ZC + 0.83], [XF + 0.22, 4.1, ZC - 0.83], 0.012, '#f1ede4', T.cyl) // shelf onto tier 2
      Sg(plain, [XF + 0.18, 4.06, ZC + 0.79], [XF + 0.18, 4.06, ZC - 0.79], 0.01, '#f1ede4', T.cyl) // tier 2 onto tier 1
      Sg(plain, [XF + 0.1, 4.02, ZC + 0.49], [XF + 0.1, 4.02, ZC - 0.49], 0.014, '#f1ede4', T.cyl) // tier 1 onto the frieze
      for (const [za, zb] of [[ZC + 0.71, ZC + 0.51], [ZC - 0.51, ZC - 0.71]] as const) {
        Sg(plain, [XF + 0.16, 4.02, za], [XF + 0.16, 4.02, zb], 0.01, '#f1ede4', T.cyl) // tier 1 onto the capital
      }
      // coves: shaded in the crease, lifting toward their exposed lower-front edge (contact, not a dark line)
      shadePlain(vCove, (_x, _y, _z, nx, ny) => 0.9 + 0.08 * ss(0.5 + 0.5 * (0.7 * nx - 0.7 * ny), 0.3, 0.9))
    }
    // narrow bevels (45-degree arris strips) on the surround: plinth tops, pilaster edges
    const arrisZ = (x: number, y: number, za: number, zb: number, col: string) => Bx(plain, x, y, (za + zb) / 2, 0.012, 0.012, Math.abs(za - zb), col, 0, 0, Math.PI / 4)
    for (const [za, zb] of [[ZC + 0.73, ZC + 0.49], [ZC - 0.49, ZC - 0.73]] as const) {
      arrisZ(XF + 0.15, HY + 0.16, za + 0.02, zb - 0.02, '#fbf9f3') // plinth top
      for (const ze of [za, zb]) Bx(plain, XF + 0.13, (HY + 0.16 + 3.88) / 2, ze, 0.012, 3.88 - HY - 0.16, 0.012, '#f9f7f1', Math.PI / 4) // pilaster arrises
      aoWall(XF + 0.163, 4.02, (za + zb) / 2, 0.28, 0.06, Math.PI / 2, 0.3) // tier-1 shadow on the capital
      aoFloor(XF + 0.09, XF + 0.21, za + 0.02, zb - 0.02, HY + 0.004, 0.24) // plinth contact on the tiles
    }
    // stepped mantel contact shadows (upper half of each strip is buried in the tier above)
    aoWall(XF + 0.003, 4.16, ZC, 1.76, 0.12, Math.PI / 2, 0.22) // shelf meets the breast
    // MANTEL-RELIEF: the tier-front strips (x +0.223 / +0.183) would now hang in front of the bullnoses; the coves +
    // nose shading carry that contact. The frieze strip sits on the flat frieze face below its cove.
    aoWall(XF + 0.103, 4.02, ZC, 0.98, 0.07, Math.PI / 2, 0.3) // under tier 1 on the frieze

    // satin-charcoal cast-iron arched insert: recessed opening framed by stepped arch mouldings, grate bars, no fire
    const IX = XF + 0.02, FF = IX + 0.05, AY = 3.38, AR = 0.25, IW = 0.49
    const IRA = new THREE.Color('#2f2b27'), IRB = new THREE.Color('#a29a8d')
    /** satin iron tone: t 0 = shadowed charcoal, 1 = reflected window highlight */
    const sat = (t: number) => IRA.clone().lerp(IRB, THREE.MathUtils.clamp(t, 0, 1))
    // IRON-MATERIAL: the whole insert moves to its own cast-iron material (`iron` bag: roughness variation + sand-cast
    // bump); tones / geometry unchanged except the darker, sooted fire cavity
    const metal = bags.iron
    A(metal, XF, IX, HY, 3.8, ZC + IW, ZC - IW, IRON) // back plate
    A(metal, IX, IX + 0.004, HY, AY + AR + 0.012, ZC + AR + 0.012, ZC - AR - 0.012, DARK) // firebox back (only seen through the opening)
    // sooted cavity reveals: near-black linings 1 mm inside the jamb + arch soffit faces, so the opening reads deep
    for (const s of [-1, 1]) A(metal, IX + 0.004, FF - 0.004, HY, AY, ZC + s * (AR - 0.001), ZC + s * (AR - 0.003), '#0e0d0c')
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * Math.PI, b = ((k + 1) / 12) * Math.PI, rr = AR - 0.004
      Sg(metal, [IX + 0.025, AY + Math.sin(a) * rr, ZC + Math.cos(a) * rr], [IX + 0.025, AY + Math.sin(b) * rr, ZC + Math.cos(b) * rr], 0.019, '#0e0d0c')
    }
    // soot bloom up the fireback (falls off toward the arch crown and the cheeks)
    decal.add(T.plane, xf(IX + 0.0045, 3.42, ZC, 0.5, 0.56, 1, Math.PI / 2), '#000000', 0.55, BLOB)
    for (const y of [3.47, 3.53]) A(metal, IX + 0.004, IX + 0.012, y, y + 0.012, ZC + 0.16, ZC - 0.16, '#1a1816') // fireback ribs
    // raised front frame IX..FF with a true arched hole (sliced; stair edge hidden under the inner bevel ring)
    for (const s of [-1, 1]) A(metal, IX, FF, HY, AY, ZC + s * AR, ZC + s * IW, sat(0.2 + (s > 0 ? 0.08 : 0))) // jambs
    for (let y = AY; y < 3.8 - 1e-4; y += 0.01) {
      const yt = Math.min(y + 0.01, 3.8), dy = y - AY, w = dy < AR ? Math.sqrt(AR * AR - dy * dy) : 0
      const tone = 0.24 + (0.14 * (y - AY)) / (3.8 - AY)
      if (w > 0) for (const s of [-1, 1]) A(metal, IX, FF, y, yt, ZC + s * w, ZC + s * IW, sat(tone + (s > 0 ? 0.08 : 0)))
      else A(metal, IX, FF, y, yt, ZC + IW, ZC - IW, sat(tone + 0.04))
    }
    // concentric arch mouldings: [radius, x, tube, leg bottom, tone(angle)] (light from the front windows, +z, and above)
    const outward = (a: number) => 0.42 + 0.3 * Math.cos(a) + 0.22 * Math.sin(a)
    const rings: [number, number, number, number, (a: number) => number][] = [
      [AR + 0.006, FF, 0.012, HY + 0.12, (a) => 0.38 - 0.3 * Math.cos(a) - 0.12 * Math.sin(a)], // inner bevel facing into the recess
      [0.3, FF - 0.005, 0.009, HY + 0.03, () => 0.08], // sunk cove
      [0.33, FF, 0.014, HY + 0.03, outward], // half-round bead
      [0.33, FF + 0.011, 0.004, HY + 0.03, (a) => outward(a) + 0.35], // satin streak along the bead crest
      [0.37, FF + 0.002, 0.01, HY + 0.03, (a) => outward(a) - 0.06], // outer fillet (clear of the top border bead)
    ]
    const N = 24
    for (const [rr, x, tube, yb, tone] of rings) {
      for (let k = 0; k < N; k++) {
        const a = (k / N) * Math.PI, b = ((k + 1) / N) * Math.PI
        Sg(metal, [x, AY + Math.sin(a) * rr, ZC + Math.cos(a) * rr], [x, AY + Math.sin(b) * rr, ZC + Math.cos(b) * rr], tube, sat(tone((a + b) / 2)))
      }
      for (const s of [-1, 1]) Sg(metal, [x, yb, ZC + s * rr], [x, AY, ZC + s * rr], tube, sat(tone(s > 0 ? 0 : Math.PI)))
    }
    // moulded panel border + spandrel rosettes
    for (const s of [-1, 1]) {
      Sg(metal, [FF, HY + 0.01, ZC + s * 0.477], [FF, 3.79, ZC + s * 0.477], 0.009, sat(s > 0 ? 0.62 : 0.3))
      metal.add(T.cyl, xf(FF + 0.004, 3.67, ZC + s * 0.4, 0.1, 0.008, 0.1, 0, 0, Math.PI / 2), sat(0.3))
      Sp(metal, FF + 0.012, 3.67, ZC + s * 0.4, 0.035, 0.035, 0.035, sat(0.6), T.sph)
    }
    Sg(metal, [FF, 3.788, ZC - 0.477], [FF, 3.788, ZC + 0.477], 0.009, sat(0.55))
    // basket grate standing in the recess (clear of the ash pan)
    for (const s of [-1, 1]) Cy(metal, IX + 0.058, 3.3, ZC + s * 0.226, 0.014, 0.26, sat(s > 0 ? 0.45 : 0.15))
    A(metal, IX + 0.006, IX + 0.052, 3.18, 3.195, ZC + 0.22, ZC - 0.22, '#1d1b19') // grate bed
    for (let k = -2; k <= 2; k++) Sg(metal, [IX + 0.054, 3.19, ZC + k * 0.09], [IX + 0.054, 3.4, ZC + k * 0.09], 0.005, sat(0.18))
    for (const y of [3.22, 3.28, 3.34, 3.4]) {
      Sg(metal, [IX + 0.062, y, ZC - 0.22], [IX + 0.062, y, ZC + 0.22], 0.01, sat(0.14))
      Sg(metal, [IX + 0.066, y + 0.007, ZC - 0.2], [IX + 0.066, y + 0.007, ZC + 0.2], 0.004, sat(0.62)) // highlight along each bar top
    }
    // ash-pan front across the foot of the opening, proud of the frame
    A(metal, IX, IX + 0.058, HY, HY + 0.12, ZC + 0.26, ZC - 0.26, sat(0.26))
    Sg(metal, [IX + 0.058, HY + 0.12, ZC - 0.26], [IX + 0.058, HY + 0.12, ZC + 0.26], 0.005, sat(0.7))
    for (let k = -3; k <= 3; k++) A(metal, IX + 0.058, IX + 0.062, HY + 0.035, HY + 0.085, ZC + k * 0.06 + 0.012, ZC + k * 0.06 - 0.012, '#141210') // vent slots
    // soft contact shading on the iron where it meets the white surround
    aoWall(FF + 0.003, 3.8, ZC, 2 * IW, 0.09, Math.PI / 2, 0.4)
    for (const s of [-1, 1]) aoWall(FF + 0.003, (HY + 3.8) / 2, ZC + s * IW, 0.09, 3.8 - HY, Math.PI / 2, 0.35, true)
    // contact shading round the breast, hearth and surround
    aoFloor(XF - 0.12, XF + 0.12, HZ0, HZ1, HY + 0.004, 0.2)
    aoFloor(IX + 0.02, IX + 0.12, ZC + 0.47, ZC - 0.47, HY + 0.004, 0.3)
    // FIREBOX-CONTACT (PM t54 hold): the hearth read as floating over the boards. Its old front / side LINE strips
    // rendered as broad hard-edged flat rectangles (decal alphaMap reads the atlas green channel, ~1 wherever alpha >
    // 0), so they are replaced - not stacked - by one tight contact ring matching the hearth footprint (x XF..HX,
    // z HZ1..HZ0): small flat cells on the boards round the bed sample the solid core of the blob atlas, so the falloff
    // comes only from per-vertex alpha - strongest at the bed foot, easing quadratically to nothing 8 cm out, rounded
    // at the corners (distance to the footprint rectangle: front and side runs never overlap or double up). Existing
    // `decal` bag, no new draws, no `r` draws.
    {
      const CORE = rect(40, 40, 48, 48, 256, 128), CW = 0.08, CA = 0.36, cy = FL + 0.003
      const dist = (x: number, z: number) => Math.hypot(Math.max(XF - x, 0, x - HX), Math.max(HZ1 - z, 0, z - HZ0))
      const ramp = [0.12, 0.3, 0.55, 1].map((t) => t * CW)
      const xs = [...ramp.slice().reverse().map((d) => XF - d), XF, HX, ...ramp.map((d) => HX + d)]
      const zs = [...ramp.slice().reverse().map((d) => HZ1 - d), HZ1, HZ0, ...ramp.map((d) => HZ0 + d)]
      const DP = decal.p, DC = decal.c
      for (let i = 0; i < xs.length - 1; i++) for (let j = 0; j < zs.length - 1; j++) {
        const xa = xs[i], xb = xs[i + 1], za = zs[j], zb = zs[j + 1], mz = (za + zb) / 2
        if (mz > HZ1 && mz < HZ0 && (xa + xb) / 2 < HX) continue // under the hearth / chimney breast
        const v0 = DP.length / 3
        decal.add(T.plane, xf((xa + xb) / 2, cy, mz, xb - xa, zb - za, 1, 0, -Math.PI / 2), '#000000', 1, CORE)
        for (let v = v0; v < DP.length / 3; v++) {
          const t = Math.min(1, dist(DP[v * 3], DP[v * 3 + 2]) / CW)
          DC[v * 4 + 3] = CA * (1 - t) * (1 - t)
        }
      }
    }
    blob(IX + 0.2, HY + 0.003, ZC, 0.6, 1.0, 0.18)
  }

  // HEARTH-RIGHT: mirror everything the chimney block emitted across x = 0 (right party wall) and move it CHIM_DZ toward the back
  // wall, so the hearth sits on the right of the final view. Winding is flipped with the mirror (normals negated in x).
  {
    const CHIM_DZ = 0
    Object.values(bags).forEach((b, k) => {
      const cs = b.alpha ? 4 : 3
      for (let v = chimSnap[k] / 3; v < b.p.length / 3; v += 3) {
        for (let j = 0; j < 3; j++) { b.p[(v + j) * 3] *= -1; b.p[(v + j) * 3 + 2] += CHIM_DZ; b.n[(v + j) * 3] *= -1 }
        const sw = (arr: number[], st: number) => { for (let q = 0; q < st; q++) { const t = arr[(v + 1) * st + q]; arr[(v + 1) * st + q] = arr[(v + 2) * st + q]; arr[(v + 2) * st + q] = t } }
        sw(b.p, 3); sw(b.n, 3); sw(b.u, 2); sw(b.c, cs)
      }
    })
  }
  // PICTURE-WINDOW: white reveal + architrave + stool round the back-wall opening, a slim fixed frame, and beyond it a jacaranda in
  // the rear yard filling the view. Desk with a monitor, keyboard and chair stand under the window.
  {
    const x0 = -PWX, x1 = PWX, y0 = PWY0, y1 = PWY1, ZI = BZ + 0.02, ZO = BZ - 0.4
    A(plain, x0 - 0.04, x0, y0, y1, ZI, ZO, WHT); A(plain, x1, x1 + 0.04, y0, y1, ZI, ZO, WHT) // reveal jambs
    A(plain, x0 - 0.04, x1 + 0.04, y1, y1 + 0.04, ZI, ZO, WHT); A(plain, x0 - 0.04, x1 + 0.04, y0 - 0.04, y0, ZI, ZO, WHT) // head, sill
    A(plain, x0 - 0.15, x0 - 0.03, y0 - 0.02, y1 + 0.12, ZI, ZI + 0.03, WHT); A(plain, x1 + 0.03, x1 + 0.15, y0 - 0.02, y1 + 0.12, ZI, ZI + 0.03, WHT) // architrave
    A(plain, x0 - 0.17, x1 + 0.17, y1 + 0.03, y1 + 0.16, ZI, ZI + 0.035, WHT)
    A(plain, x0 - 0.19, x1 + 0.19, y0 - 0.05, y0 + 0.005, ZI - 0.02, ZI + 0.14, WHT) // stool
    A(plain, x0 - 0.12, x1 + 0.12, y0 - 0.2, y0 - 0.05, ZI, ZI + 0.025, WHT) // apron
    for (const [a, b, c, d] of [[x0, x0 + 0.05, y0, y1], [x1 - 0.05, x1, y0, y1], [x0, x1, y0, y0 + 0.05], [x0, x1, y1 - 0.05, y1]]) A(plain, a, b, c, d, ZO + 0.03, ZO + 0.08, '#e9e6de') // fixed frame
    // desk (oak top on slim dark legs), monitor facing the room, keyboard, mouse, a small plant, chair pulled out at a slight angle
    const DT = FL + 0.75, DZ0 = BZ + 0.1, DZ1 = BZ + 0.85, OAK = '#c79a68', LEG = '#2a2b2e'
    // ROOM-FURNITURE-2 (owner 12/18): solid-oak desk - plank top with a rounded front edge and a shadow gap, inset aprons, a slim drawer
    // with a brass pull, four turned legs that splay and taper to the floor
    const OAKD = '#a9865a', cyl = (bag: Bag, a: V3, b: V3, rad: number, col: string, M?: THREE.Matrix4) => bag.add(T.cyl, M ? M.clone().multiply(seg(V(a), V(b), rad * 2)) : seg(V(a), V(b), rad * 2), col)
    A(wood, -1.0, 1.0, DT - 0.03, DT, DZ0, DZ1 - 0.015, '#f1dcc0')
    cyl(wood, [-1.0, DT - 0.015, DZ1 - 0.015], [1.0, DT - 0.015, DZ1 - 0.015], 0.015, '#f1dcc0') // eased front edge
    A(plain, -0.97, 0.97, DT - 0.038, DT - 0.03, DZ0 + 0.02, DZ1 - 0.04, '#5a4631') // shadow gap under the top
    for (const z of [DZ0 + 0.06, DZ1 - 0.09]) A(plain, -0.9, 0.9, DT - 0.11, DT - 0.038, z, z + 0.022, OAK) // long aprons
    for (const x of [-0.91, 0.888]) A(plain, x, x + 0.022, DT - 0.11, DT - 0.038, DZ0 + 0.06, DZ1 - 0.07, OAK)
    A(plain, 0.3, 0.86, DT - 0.135, DT - 0.04, DZ0 + 0.1, DZ1 - 0.05, OAKD); A(plain, 0.32, 0.84, DT - 0.125, DT - 0.05, DZ1 - 0.05, DZ1 - 0.044, OAK) // drawer case + front
    cyl(metal, [0.52, DT - 0.088, DZ1 - 0.03], [0.64, DT - 0.088, DZ1 - 0.03], 0.006, '#b08d4f')
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) { // turned legs: splayed 4 cm, 3.2 cm at the apron down to 2 cm at the foot
      const lx = sx * 0.88, lz = sz > 0 ? DZ1 - 0.1 : DZ0 + 0.09
      cyl(plain, [lx, DT - 0.04, lz], [lx + sx * 0.02, FL + 0.36, lz + sz * 0.012], 0.032, OAK)
      cyl(plain, [lx + sx * 0.02, FL + 0.36, lz + sz * 0.012], [lx + sx * 0.04, FL, lz + sz * 0.025], 0.023, OAK)
      blob(lx + sx * 0.04, FL + 0.004, lz + sz * 0.025, 0.3, 0.3, 0.22)
    }
    { // MACBOOK PRO (owner): space-grey unibody, black keyboard well with separate keys, large trackpad, notched display
      const ALU = '#d6d8dc', EDGE = '#eef0f2', BLK = '#0b0b0d', KEY = '#1c1d21', W = 0.56, D = 0.38, CZ = DZ0 + 0.43, TOP = DT + 0.022
      Bx(metal, 0, DT + 0.012, CZ, W, 0.02, D, ALU); Bx(plain, 0, DT + 0.002, CZ, W - 0.03, 0.004, D - 0.03, '#9a9ca1') // base + shadow chamfer
      Bx(metal, 0, DT + 0.019, CZ + D / 2 - 0.004, W - 0.012, 0.006, 0.008, EDGE); Bx(plain, 0, DT + 0.02, CZ + D / 2, 0.09, 0.006, 0.003, '#8b8d92') // front edge + thumb scoop
      Bx(plain, 0, TOP + 0.0005, CZ - 0.072, 0.47, 0.001, 0.176, '#54565c') // keyboard well
      for (let r = 0; r < 6; r++) {
        const fn = r === 0, z = CZ - 0.152 + (fn ? 0 : 0.008 + (r - 1) * 0.031 + 0.012)
        const widths = r === 5 ? [1, 1, 1, 1.25, 5, 1.25, 1, 1, 1, 1] : r === 4 ? [2.3, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 2.3] : Array(14).fill(1)
        const unit = 0.455 / widths.reduce((q: number, v: number) => q + v, 0)
        let x = -0.2275
        for (const w of widths) { Bx(plain, x + (w * unit) / 2, TOP + 0.0025, z, w * unit - 0.005, 0.003, fn ? 0.014 : 0.025, KEY); x += w * unit }
      }
      for (const sx of [-1, 1]) Bx(plain, sx * 0.2555, TOP + 0.0006, CZ - 0.072, 0.026, 0.001, 0.17, '#a2a4a9') // speaker grilles
      Bx(plain, 0, TOP + 0.0006, CZ + 0.098, 0.236, 0.001, 0.142, '#a7a9ae'); Bx(metal, 0, TOP + 0.001, CZ + 0.098, 0.23, 0.001, 0.136, '#95989e') // trackpad
      Sg(metal, [-0.22, TOP, CZ - D / 2 + 0.006], [0.22, TOP, CZ - D / 2 + 0.006], 0.009, '#2b2c30', T.cyl) // hinge
      const LM = new THREE.Matrix4().makeRotationX(-0.24).setPosition(0, TOP + 0.004, CZ - D / 2 + 0.004), C = L(LM), H = 0.37
      C.box(metal, 0, H / 2, -0.004, W, H, 0.01, ALU) // lid
      C.box(plain, 0, H / 2, 0.0015, W - 0.008, H - 0.008, 0.002, BLK) // glass bezel
      const SW = W - 0.028, SH = H - 0.044, Y0 = 0.028, N = 18
      const c0 = new THREE.Color('#1d2a6b'), c1 = new THREE.Color('#7a4fc0'), c2 = new THREE.Color('#f0a58a')
      for (let i = 0; i < N; i++) { // wallpaper: deep blue -> violet -> warm horizon
        const t = i / (N - 1), col = t < 0.55 ? c2.clone().lerp(c1, t / 0.55) : c1.clone().lerp(c0, (t - 0.55) / 0.45)
        C.box(glow, 0, Y0 + (i + 0.5) * (SH / N), 0.003, SW, SH / N + 0.0004, 0.001, col)
      }
      { // "THANK YOU" in 5x5 pixel letters (owner 12/24)
        const G: Record<string, string[]> = { T: ['11111', '00100', '00100', '00100', '00100'], H: ['10001', '10001', '11111', '10001', '10001'], A: ['01110', '10001', '11111', '10001', '10001'],
          N: ['10001', '11001', '10101', '10011', '10001'], K: ['10001', '10010', '11100', '10010', '10001'], Y: ['10001', '01010', '00100', '00100', '00100'], O: ['01110', '10001', '10001', '10001', '01110'], U: ['10001', '10001', '10001', '10001', '01110'] }
        const px = 0.009, text = 'THANK YOU', adv = 6 * px, total = (text.length - 1) * adv + 5 * px, yc = Y0 + SH * 0.56
        let x0 = -total / 2
        for (const ch of text) {
          const g = G[ch]
          if (g) g.forEach((row, r) => [...row].forEach((v, k) => { if (v === '1') C.box(glow, x0 + k * px + px / 2, yc + (2 - r) * px, 0.0045, px * 0.92, px * 0.92, 0.001, '#ffffff') }))
          x0 += adv
        }
      }
      C.box(plain, 0, Y0 + SH - 0.008, 0.0042, 0.064, 0.017, 0.001, BLK) // notch
      C.box(plain, 0, Y0 + SH - 0.007, 0.005, 0.007, 0.007, 0.001, '#1d2b3a') // camera
      C.box(glow, 0, Y0 + 0.02, 0.0042, 0.25, 0.026, 0.001, '#b9a9cf') // dock
      ;['#3f8cff', '#35c759', '#ff9f0a', '#ff453a', '#ffffff', '#bf5af2', '#64d2ff'].forEach((c, i) => C.box(glow, -0.102 + i * 0.034, Y0 + 0.02, 0.005, 0.02, 0.019, 0.001, c))
    }
    Cy(plain, -0.74, DT + 0.07, DZ0 + 0.25, 0.07, 0.14, '#d8cfc0'); for (let i = 0; i < 20; i++) bags.bloom.add(T.plane, xf(-0.74 + Math.cos(i * 2.4) * 0.03, DT + 0.15 + (i % 5) * 0.025, DZ0 + 0.25 + Math.sin(i * 2.4) * 0.03, 0.2, 0.1, 1, i * 2.4, -0.9 + (i % 3) * 0.2, 0.3 - (i % 5) * 0.15), i % 2 ? '#6f9a55' : '#557f45', 1, rect(256, 0, 256, 128, 512, 256)) // owner 12/24: a third fewer leaves, back on the left
    { // walnut side chair: round splayed legs, rear posts carrying a curved, raked back rail, side stretchers, an upholstered seat pad
      const CM = xf(0.15, FL, BZ + 1.5, 1, 1, 1, 0.3), C = L(CM), WAL = '#6e4c34', WALD = '#5b3d2a', FAB = '#d8d0c0'
      for (const sx of [-1, 1]) {
        cyl(plain, [sx * 0.185, 0.44, -0.17], [sx * 0.215, 0, -0.215], 0.019, WAL, CM) // front leg
        cyl(plain, [sx * 0.18, 0.44, 0.17], [sx * 0.2, 0, 0.245], 0.019, WAL, CM) // rear leg
        cyl(plain, [sx * 0.18, 0.42, 0.17], [sx * 0.195, 0.9, 0.262], 0.016, WAL, CM) // rear post
        cyl(plain, [sx * 0.2, 0.2, -0.193], [sx * 0.19, 0.2, 0.208], 0.011, WALD, CM) // side stretcher
        C.t(plain, T.sph, sx * 0.195, 0.9, 0.262, 0.034, 0.034, 0.034, WAL)
      }
      cyl(plain, [-0.19, 0.2, 0.01], [0.19, 0.2, 0.01], 0.011, WALD, CM)
      C.box(plain, 0, 0.44, 0, 0.43, 0.035, 0.41, WAL) // seat frame
      C.box(plain, 0, 0.475, 0, 0.41, 0.036, 0.39, FAB); C.t(plain, T.sph, 0, 0.488, 0, 0.42, 0.07, 0.4, FAB) // pad with a crowned top
      for (let i = -4; i <= 4; i++) { // back rail: nine staves on a 0.55 m arc, raked 12 degrees
        const a = i * 0.092, x = Math.sin(a) * 0.55, z = 0.275 - (1 - Math.cos(a)) * 0.55
        C.box(plain, x, 0.79, z, 0.056, 0.15, 0.02, i % 2 ? WAL : '#74513a', -a, -0.2)
      }
      C.box(plain, 0, 0.6, 0.215, 0.36, 0.03, 0.016, WALD, 0, -0.2) // lower back slat
      for (const [lx, lz] of [[-0.215, -0.215], [0.215, -0.215], [-0.2, 0.245], [0.2, 0.245]]) { const v = new THREE.Vector3(lx, 0.004, lz).applyMatrix4(CM); blob(v.x, v.y, v.z, 0.22, 0.22, 0.22) }
    }
    // ROOM-LIVED-IN: the furnishing a real study has, so the room stops reading as an empty box - linen curtains on a rod, a wool rug,
    // shelves with books, a framed print over the mantel, a floor lamp, a cushion and soft contact shadows under everything.
    {
      // curtains and rod removed (owner 12/18)
      blob(0, FL + 0.006, BZ + 0.5, 3.0, 1.2, 0.3); blob(0.15, FL + 0.006, BZ + 1.5, 0.75, 0.75, 0.34) // rug removed (owner 12/18): the boards carry the room
      // floating oak shelves on the left wall, books and a small pot
      const BK = ['#7a4b3f', '#c8b79a', '#3f5a64', '#d9d2c2', '#8c6f4e', '#2f3d3a', '#b0563f', '#e6dfd0', '#56697a']
      for (const [sy, n] of [[FL + 1.35, 11], [FL + 1.85, 8]] as const) {
        A(plain, -RX + 0.02, -RX + 0.27, sy, sy + 0.035, BZ + 0.9, BZ + 2.6, '#c79a68')
        aoWall(-RX + 0.021, sy - 0.05, BZ + 1.75, 1.7, 0.12, Math.PI / 2, 0.22)
        let z = BZ + 1.0
        for (let i = 0; i < n; i++) { const w = 0.035 + ((i * 7) % 4) * 0.012, h = 0.2 + ((i * 5) % 5) * 0.022; A(plain, -RX + 0.04, -RX + 0.2 + (i % 3) * 0.015, sy + 0.035, sy + 0.035 + h, z, z + w, BK[(i * 4 + (sy > FL + 1.5 ? 3 : 0)) % BK.length]); z += w + 0.004 }
        Cy(plain, -RX + 0.14, sy + 0.035 + 0.07, BZ + 2.4, 0.06, 0.14, sy > FL + 1.5 ? '#d8cfc0' : '#b9744f')
      }
      // framed print over the mantel (chimney breast face x 4.35, centred z -563.15)
      A(plain, 4.32, 4.35, FL + 1.75, FL + 2.6, -563.58, -562.72, '#2a2826')
      A(plain, 4.31, 4.32, FL + 1.79, FL + 2.56, -563.54, -562.76, '#ece6d8')
      A(plain, 4.305, 4.31, FL + 1.95, FL + 2.4, -563.4, -562.9, '#b9a0e6'); A(plain, 4.3, 4.305, FL + 1.95, FL + 2.1, -563.4, -562.9, '#6f8f6a')
      aoWall(4.299, FL + 1.72, -563.15, 0.9, 0.1, Math.PI / 2, 0.2)
      // window light: the wall around the bright opening falls into soft shade, daylight spills over the desk top and the boards
      for (const [x, y, w, h, al] of [[0, 3.35, 6, 1.6, 0.1]]) decal.add(T.plane, xf(x, y, BZ + 0.024, w, h, 1), '#1a1206', al, BLOB)
      decal.add(T.plane, xf(0, FL + 0.027, BZ + 2.3, 5.4, 3.6, 1, 0, -Math.PI / 2), '#fff3dc', 0.1, BLOB)
      decal.add(T.plane, xf(0, FL + 0.7535, BZ + 0.5, 1.9, 0.8, 1, 0, -Math.PI / 2), '#ffffff', 0.3, BLOB)
      // floor lamp in the left back corner
      Cy(metal, -4.15, FL + 0.012, BZ + 0.65, 0.16, 0.024, '#3b3a38'); Sg(metal, [-4.15, FL, BZ + 0.65], [-4.15, FL + 1.55, BZ + 0.65], 0.012, '#3b3a38', T.cyl)
      Cy(glow, -4.15, FL + 1.68, BZ + 0.65, 0.2, 0.3, '#f6e7c6'); blob(-4.15, FL + 0.03, BZ + 0.65, 0.5, 0.5, 0.3)
    }
    // jacaranda in the rear yard (trunk + boughs + a dense crown of blossom cards right outside the glass)
    const jr = rng(9917), J = (a: number, b: number) => a + (b - a) * jr(), BARKJ = '#8d8377'
    const UVS = [rect(0, 0, 256, 256, 512, 256), rect(256, 128, 128, 128, 512, 256), rect(384, 128, 128, 128, 512, 256)], UVL = rect(256, 0, 256, 128, 512, 256)
    const LAV = ['#dcc8ff', '#cdb6fa', '#e6d6ff', '#c2a8f4', '#d8c4ff']
    const fork: V3 = [0.3, 4.4, -572.5]
    Sg(plain, [0.7, 0, -573.2], fork, 0.22, BARKJ)
    const tips: V3[] = [[-3.2, 7.3, -570.6], [3.2, 7.5, -570.4], [0.2, 8.4, -573], [-1.4, 6.6, -569.2], [1.9, 6.4, -569.3], [-4.4, 6.0, -572.2], [4.5, 6.1, -571.9], [-2.4, 5.2, -568.6], [2.6, 5.1, -568.8], [0.3, 6.0, -568.4], [-5.2, 7.6, -574], [5.2, 7.8, -574]]
    for (const t of tips) {
      const mid: V3 = [(fork[0] + t[0]) / 2 + J(-0.3, 0.3), (fork[1] + t[1]) / 2 + 0.35, (fork[2] + t[2]) / 2]
      Sg(plain, fork, mid, 0.09, BARKJ); Sg(plain, mid, t, 0.05, BARKJ)
      for (let k = 0; k < 48; k++) { // was 130: a solid purple wall behind the glass read as a rendering error
        const u = J(0.25, 1.1), px = mid[0] + (t[0] - mid[0]) * u + J(-1.3, 1.3), py = mid[1] + (t[1] - mid[1]) * u + J(-1.1, 1.0), pz = Math.min(BZ - 1.4, mid[2] + (t[2] - mid[2]) * u + J(-1.1, 1.1))
        const leaf = jr() < 0.14, w = leaf ? J(0.6, 0.9) : J(0.6, 1.05), tone = J(0.8, 1.08)
        const c = new THREE.Color(leaf ? '#7fa052' : LAV[Math.floor(jr() * LAV.length)]).multiplyScalar(tone)
        bags.bloom.add(T.plane, xf(px, py, pz, w, leaf ? w * 0.5 : w, 1, J(-1.2, 1.2), J(-0.5, 0.5), J(-0.5, 0.5)), c, 1, leaf ? UVL : UVS[Math.floor(jr() * 3)])
      }
    }
  }
  // ---- deep white double-hung windows (two vertical sashes each) with part-lowered roller blinds ----
  for (const [x0, x1] of [[-3.95, -2.85], [2.85, 3.95]] as const) {
    const y0 = 3.7, y1 = 6.05, ym = (y0 + y1) / 2, xm = (x0 + x1) / 2, ZO = FZ - 0.2
    // reveal linings, architrave, stool + apron
    A(plain, x0, x0 + 0.04, y0, y1, ZO, IZ, WHT)
    A(plain, x1 - 0.04, x1, y0, y1, ZO, IZ, WHT)
    A(plain, x0, x1, y1 - 0.04, y1, ZO, IZ, WHT)
    A(plain, x0 - 0.11, x0, y0 - 0.02, y1 + 0.1, IZ, IZ - 0.03, WHT)
    A(plain, x1, x1 + 0.11, y0 - 0.02, y1 + 0.1, IZ, IZ - 0.03, WHT)
    A(plain, x0 - 0.13, x1 + 0.13, y1, y1 + 0.13, IZ, IZ - 0.035, WHT)
    A(plain, x0 - 0.15, x1 + 0.15, y1 + 0.13, y1 + 0.16, IZ, IZ - 0.05, WHT)
    A(plain, x0 - 0.15, x1 + 0.15, y0 - 0.04, y0 + 0.01, ZO, IZ - 0.13, WHT)
    A(plain, x0 - 0.1, x1 + 0.1, y0 - 0.2, y0 - 0.04, IZ, IZ - 0.025, WHT)
    // box frame + two sashes (upper outer, lower inner), each with a vertical glazing bar
    A(plain, x0 + 0.04, x0 + 0.1, y0, y1 - 0.04, ZO - 0.01, ZO - 0.12, WHT)
    A(plain, x1 - 0.1, x1 - 0.04, y0, y1 - 0.04, ZO - 0.01, ZO - 0.12, WHT)
    A(plain, x0 + 0.1, x1 - 0.1, y1 - 0.11, y1 - 0.04, ZO - 0.01, ZO - 0.06, WHT)
    A(plain, x0 + 0.1, x1 - 0.1, ym, ym + 0.05, ZO - 0.01, ZO - 0.06, WHT)
    A(plain, x0 + 0.1, x1 - 0.1, ym - 0.05, ym, ZO - 0.07, ZO - 0.12, WHT)
    A(plain, x0 + 0.1, x1 - 0.1, y0, y0 + 0.11, ZO - 0.07, ZO - 0.12, WHT)
    A(plain, xm - 0.016, xm + 0.016, ym + 0.05, y1 - 0.11, ZO - 0.02, ZO - 0.05, WHT)
    A(plain, xm - 0.016, xm + 0.016, y0 + 0.11, ym - 0.05, ZO - 0.08, ZO - 0.11, WHT)
    // SASH-CATCH: the catch read as a lone sphere floating off the meeting rail. Now a small aged-nickel fitch latch:
    // base plate seated 1 mm into the top of the lower (inner) sash's meeting rail with a pivot boss, a lever swung
    // across the rail gap whose tip tucks into a hooked keeper on a back plate sunk 2 mm into the upper sash rail's
    // room face, and a short tail with a thumb knob. Every part >= ~1 cm (no subpixel slivers), no coplanar faces;
    // aged tone (lit tops, shaded sides / undersides, tarnish toward the seat) baked into the vertex colours.
    // Existing `metal` bag (no new draws), no `r` draws; stays below the blind hem / pull, jacaranda view unchanged.
    {
      const NI = '#b3b0a6', NID = '#a29f95', vCatch = metal.p.length / 3
      const px = xm - 0.012, pz = ZO - 0.095 // pivot on the lower rail (z ZO-0.07..ZO-0.12)
      Bx(metal, px, ym + 0.004, pz, 0.072, 0.01, 0.04, NID) // base plate (bottom ym-0.001: seated into the rail top)
      Cy(metal, px, ym + 0.0125, pz, 0.015, 0.011, NI) // pivot boss
      Bx(metal, xm + 0.031, ym + 0.02, ZO - 0.061, 0.054, 0.038, 0.006, NID) // keeper back plate (2 mm into the upper rail)
      Bx(metal, xm + 0.031, ym + 0.0145, ZO - 0.0655, 0.04, 0.023, 0.009, NI) // hooked keeper over the rail gap
      const tx = xm + 0.033, tz = ZO - 0.066, dx = tx - px, dz = tz - pz, Lv = Math.hypot(dx, dz)
      Bx(metal, (px + tx) / 2, ym + 0.017, (pz + tz) / 2, Lv, 0.011, 0.014, NI, Math.atan2(-dz, dx)) // lever, tip engaged in the keeper
      const ux = -dx / Lv, uz = -dz / Lv, kx = px + ux * 0.026, kz = pz + uz * 0.026
      Bx(metal, (px + kx) / 2, ym + 0.017, (pz + kz) / 2, 0.026, 0.011, 0.013, NI, Math.atan2(-uz, ux)) // tail arm
      Sp(metal, kx, ym + 0.021, kz, 0.024, 0.022, 0.024, '#bdbab0', T.sph) // thumb knob
      const P = metal.p, N = metal.n, C = metal.c, ss = THREE.MathUtils.smoothstep
      for (let i = vCatch; i < P.length / 3; i++) {
        const ny = N[i * 3 + 1], y = P[i * 3 + 1]
        const f = (ny > 0.5 ? 1 : ny < -0.5 ? 0.62 : 0.82) * (0.84 + 0.16 * ss(y, ym, ym + 0.025)) * (1 + 0.04 * Math.sin(P[i * 3] * 157 + P[i * 3 + 2] * 211))
        C[i * 3] *= f; C[i * 3 + 1] *= f * 0.99; C[i * 3 + 2] *= f * 0.96 // faint warm tarnish
      }
    }
    // BLIND-TRIM (PM t54): roller blind stands proud of the casing instead of reading as one flat cream panel.
    // Slim hardware (exposed fabric roll on two thin white brackets, satin end plugs), backlit linen with a gentle
    // tone falloff under the roll and slightly denser selvedges, a fine rolled hem (stitched pocket wrapped round a
    // slender bar) and soft contact shadows where the sash meets its reveal. Same drop (hem at y1 - 0.62), so the
    // flowering view below and the white casing are unchanged; no `r` draws, no new draw calls.
    const yb = y1 - 0.62
    const RY = y1 + 0.05, RZ = IZ - 0.075, FZ0 = IZ - 0.097, FZ1 = IZ - 0.103, fx0 = x0 - 0.03, fx1 = x1 + 0.03
    for (const s of [-1, 1]) {
      const xb = s < 0 ? x0 - 0.05 : x1 + 0.05
      A(plain, xb - 0.004, xb + 0.004, y1 + 0.008, y1 + 0.092, IZ - 0.035, IZ - 0.098, WHT) // slim bracket plate
      Sg(metal, [xb - s * 0.004, RY, RZ], [xb - s * 0.011, RY, RZ], 0.013, '#d6d1c6', T.cyl) // end plug
    }
    Sg(plain, [x0 - 0.039, RY, RZ], [x1 + 0.039, RY, RZ], 0.028, '#e6d9c2', T.cyl) // rolled fabric on the tube
    // backlit linen: soft graded bands (shaded under the roll, fuller toward the hem), denser selvedges
    const LIN = new THREE.Color('#ecdfc6'), PK = yb + 0.035, NB = 10, EW = 0.03
    for (let j = 0; j < NB; j++) {
      const ya = RY - ((RY - PK) * j) / NB, yc = RY - ((RY - PK) * (j + 1)) / NB, t = (j + 0.5) / NB
      const k = 0.9 + 0.1 * Math.sin(Math.min(1, t * 1.6) * Math.PI * 0.5)
      A(glow, fx0, fx0 + EW, yc, ya, FZ0, FZ1, LIN.clone().multiplyScalar(k * 0.95))
      A(glow, fx0 + EW, fx1 - EW, yc, ya, FZ0, FZ1, LIN.clone().multiplyScalar(k))
      A(glow, fx1 - EW, fx1, yc, ya, FZ0, FZ1, LIN.clone().multiplyScalar(k * 0.95))
    }
    // fine rolled hem: doubled-fabric pocket (reads a touch denser against the light), stitch line, slender bar
    A(glow, fx0, fx1, yb, PK, FZ0, FZ1, LIN.clone().multiplyScalar(0.88))
    A(glow, fx0 + 0.004, fx1 - 0.004, PK - 0.0035, PK - 0.001, FZ1, FZ1 - 0.0012, LIN.clone().multiplyScalar(0.8))
    Sg(plain, [fx0 + 0.003, yb - 0.003, IZ - 0.1], [fx1 - 0.003, yb - 0.003, IZ - 0.1], 0.0105, '#e8dcc6', T.cyl)
    for (const xe of [fx0, fx1]) Sg(plain, [xe - 0.003, yb - 0.003, IZ - 0.1], [xe + 0.003, yb - 0.003, IZ - 0.1], 0.0115, '#ddd6ca', T.cyl)
    Sg(plain, [xm, yb - 0.013, IZ - 0.1], [xm, yb - 0.27, IZ - 0.1], 0.0022, '#e6e0d4')
    Sp(plain, xm, yb - 0.283, IZ - 0.1, 0.018, 0.028, 0.018, '#e6e0d4', T.sph)
    // soft shadows: blind edges on the side casing, roll on the head casing, sash stiles / top rail into the reveal
    for (const xs of [x0 - 0.045, x1 + 0.045]) aoWall(xs, (RY + yb) / 2, IZ - 0.0305, 0.07, RY - yb, 0, 0.18, true)
    aoWall(xm, y1 + 0.022, IZ - 0.0355, x1 - x0 + 0.12, 0.08, 0, 0.2)
    for (const xs of [x0 + 0.04, x1 - 0.04]) aoWall(xs, (y0 + y1 - 0.04) / 2, ZO - 0.1205, 0.05, y1 - 0.04 - y0, 0, 0.28, true)
    aoWall(xm, y1 - 0.04, ZO - 0.0605, x1 - x0 - 0.2, 0.05, 0, 0.26)
  }
  // blind over the open French doors, kept well above the fly-through path (bottom 6.14 > 6.0)
  A(plain, -1.38, 1.38, 6.5, 6.66, IZ - 0.04, IZ - 0.14, WHT)
  Bx(glow, 0, 6.32, IZ - 0.1, 2.62, 0.36, 0.006, '#ecdfc6')
  A(plain, -1.33, 1.33, 6.12, 6.145, IZ - 0.115, IZ - 0.09, '#ebe6dc')

  // ---- warm ivory pendant (off the fly-through path) ----
  {
    const px = -0.8, pz = -563.2
    Cy(plain, px, CE - 0.02, pz, 0.24, 0.04, TRIMI) // small ceiling rose
    // PENDANT-SHADE (PM t50): stepped rose boss + soft contact rings where the rose meets the ceiling / canopy
    Cy(plain, px, CE - 0.047, pz, 0.17, 0.014, TRIMI)
    blob(px, CE - 0.002, pz, 0.64, 0.64, 0.16) // rose against the plaster (centre hidden by the rose)
    blob(px, CE - 0.0545, pz, 0.24, 0.24, 0.2) // canopy into the rose boss
    Cy(plain, px, CE - 0.06, pz, 0.07, 0.05, WHT)
    // PENDANT-CABLE (PM t51): the 1 cm 6-sided flex was ~1 px at 640x360 and dropped out intermittently. Now a
    // 12-sided round cord at 1.7 cm (>= ~1.5 px from the hold, stable silhouette, no rasterisation gaps), its top
    // buried in the canopy and its foot ending inside the cord grip. Existing `plain` / `metal` bags, no lights.
    Sg(plain, [px, CE - 0.075, pz], [px, 6.33, pz], 0.0085, '#2a2622', T.cyl)
    // small cord grip where the flex enters the shade crown: tapered brass sleeve seated on the collar + a knurled
    // lock-nut ring at its foot (base 6.3 = collar top, so no gap / coplanar faces with the collar)
    const TAPER_GRIP = toTpl(new THREE.CylinderGeometry(0.3, 0.5, 1, 12, 1)) // top r 9 mm (hugs the 8.5 mm cord), foot r 15 mm
    metal.add(TAPER_GRIP, xf(px, 6.338, pz, 0.03, 0.07, 0.03), '#b39f7c') // 6.303 .. 6.373
    Cy(metal, px, 6.306, pz, 0.021, 0.014, '#a8936f') // 6.299 .. 6.313, 1 mm into the collar
    // open spun shade (outer satin ivory), rim y 6.03 as before so the clearance is unchanged
    const SY = 6.16, SH = 0.26, SR = 0.46
    plain.add(T.shade, xf(px, SY, pz, SR, SH, SR), '#f1e4c8')
    // thin rolled lip bead at the rim (bottom ~6.023, same as the old disc underside)
    plain.add(T.lip, xf(px, SY - SH / 2 + 0.001, pz, SR, SR, SR, 0, Math.PI / 2), '#f7eedb')
    // top collar closing the shade crown + brass lamp socket with a shoulder ring
    Cy(plain, px, SY + SH / 2 + 0.004, pz, 0.05, 0.012, '#f1e4c8')
    Cy(metal, px, SY + SH / 2 - 0.035, pz, 0.023, 0.085, '#b39f7c')
    Cy(metal, px, SY + SH / 2 - 0.075, pz, 0.028, 0.008, '#c9b48e')
    // warm lamp (no flat light disc) + interior lit by it: hot near the socket, warmer and dimmer toward the lip
    Sp(glow, px, 6.15, pz, 0.075, 0.09, 0.075, '#fff4dc', T.sph)
    const g0 = glow.p.length / 3
    glow.add(inward(T.shadeIn), xf(px, SY - 0.002, pz, SR - 0.008, SH, SR - 0.008), '#ffffff')
    const HOT = new THREE.Color('#ffe9bf'), RIM = new THREE.Color('#d39a5c')
    for (let i = g0; i < glow.p.length / 3; i++) {
      const t = THREE.MathUtils.clamp((SY + SH / 2 - glow.p[i * 3 + 1]) / SH, 0, 1)
      const c = HOT.clone().lerp(RIM, Math.pow(t, 0.7)).multiplyScalar(1 - 0.32 * t * t)
      glow.c[i * 3] = c.r; glow.c[i * 3 + 1] = c.g; glow.c[i * 3 + 2] = c.b
    }
  }
  // AO strips at wall/floor + wall/ceiling + corners
  // soft floor contact only (no wall AO bands: interior plaster stays clean, evenly daylit)
  aoFloor(-RX, RX, BZ + 0.3, BZ - 0.3, FL + 0.004, 0.22)
  aoFloor(-RX, RX, IZ + 0.3, IZ - 0.3, FL + 0.004, 0.15)
  for (const s of [-1, 1]) aoFloor(s * (RX - 0.3), s * (RX + 0.3), IZ, BZ, FL + 0.004, 0.2)
  // ROOM-CORNERS (PM t50): plane separation for the far wall / ceiling is baked as continuous vertex shading on the
  // plaster skins (see CORNER-BANDS after the skins); no decal strips on the plaster, so no hard-edged bands.

  // ========== LEAF-DETAIL: fine botanical cards for the two near courtyard jacarandas. Each former solid ico
  // blossom becomes a few seeded alpha-tested cards (panicles / small clusters / nodding sprigs / bipinnate leaves)
  // spread over the same volume, plus an occasional small dark interior core so the crown keeps its mass and
  // self-shade. Own stream `fq`: the shared `r` draw sequence is untouched. Cards respect the caller's clearance. ==========
  const bloom = bags.bloom
  const fq = rng(88651), F = (a: number, b: number) => a + (b - a) * fq(), fp = <U,>(a: readonly U[]) => a[Math.floor(fq() * a.length)]
  const PANC = rect(0, 0, 256, 256, 512, 256), LEAFC = rect(256, 0, 256, 128, 512, 256), CLUC = rect(256, 128, 128, 128, 512, 256), SPRC = rect(384, 128, 128, 128, 512, 256)
  const FERN = ['#6f8a45', '#7d9850', '#62803e', '#58733a']
  /** clearance test for a card of half-extent `he` centred at (x,y,z) */
  type Clear = (x: number, y: number, z: number, he: number) => boolean
  /** LEAF-COHESION: optional per-card post-pass, evaluated after every `fq` draw for that card (so the stream - and
   *  the right tree that follows - is unchanged). `card` returns a size multiplier (0 = drop) and may retint `col`
   *  in place; `softCore` swaps the faceted flat-shaded ico interior core for a pair of crossed cluster cards. */
  type Tune = { card: (x: number, y: number, z: number, s: number, leaf: boolean, col: THREE.Color) => number; softCore?: boolean }
  const fit = (tune: Tune | undefined, clear: Clear, x: number, y: number, z: number, s: number, he: number, leaf: boolean, col: THREE.Color) => {
    if (!tune) return 1
    const m = tune.card(x, y, z, s, leaf, col)
    if (m <= 0) return 0
    return m === 1 || clear(x, y, z, he * m) ? m : 1
  }
  const flora = (x: number, y: number, z: number, sx: number, sy: number, sz: number, yaw: number, col: THREE.Color, green: boolean, shell: number, clear: Clear, tune?: Tune) => {
    const big = Math.max(sx, sz)
    if (shell < 0.8 && big > 0.14 && fq() < 0.5) {
      if (tune?.softCore) {
        // soft interior mass: two crossed dim cluster cards (no facets) keep the crown's self-shade
        const cw = big * 0.85, cy0 = y - sy * 0.1, cc = col.clone().multiplyScalar(0.72)
        if (clear(x, cy0, z, cw * 0.5)) for (const k of [0, 1]) bloom.add(T.plane, xf(x, cy0, z, cw, cw * 0.85, 1, yaw + (k * Math.PI) / 2), cc, 1, CLUC)
      } else Sp(foliage, x, y - sy * 0.1, z, sx * 0.42, sy * 0.5, sz * 0.42, col.clone().multiplyScalar(0.6), T.ico, yaw) // interior core
    }
    const n = big > 0.5 ? 4 : big > 0.3 ? 3 : big > 0.16 ? 2 : 1
    const cs = Math.min(big * 1.25, 0.6)
    for (let j = 0; j < n; j++) {
      const cx = x + F(-0.45, 0.45) * sx, cy = y + F(-0.35, 0.35) * sy, cz = z + F(-0.45, 0.45) * sz
      const a = yaw + (j * Math.PI) / n + F(-0.3, 0.3)
      if (green || fq() < 0.05) {
        // bipinnate leaf spread near-horizontal with a gentle droop
        const w = cs * F(1.3, 1.7), h = w * 0.5
        if (!clear(cx, cy, cz, w * 0.5)) continue
        const lc = green ? col.clone().multiplyScalar(F(0.9, 1.1)) : new THREE.Color(fp(FERN)).multiplyScalar(F(0.85, 1.05))
        const ry = F(-0.35, 0.35), rx = -Math.PI / 2 + F(-0.45, 0.45) // same draws, same order as before
        const m = fit(tune, clear, cx, cy, cz, w, w * 0.5, true, lc)
        if (m) bloom.add(T.plane, xf(cx, cy, cz, w * m, h * m, 1, ry, rx, a), lc, 1, LEAFC)
        continue
      }
      const u = fq(), tint = col.clone().multiplyScalar(F(0.9, 1.08))
      if (u < 0.6) {
        const w = cs * F(0.8, 1.0), h = cs * F(1.1, 1.35) // upright-to-leaning panicle
        if (!clear(cx, cy, cz, Math.max(w, h) * 0.5)) continue
        const rx = F(-0.3, 0.3), rz = F(-0.4, 0.4)
        const m = fit(tune, clear, cx, cy, cz, Math.max(w, h), Math.max(w, h) * 0.5, false, tint)
        if (m) bloom.add(T.plane, xf(cx, cy, cz, w * m, h * m, 1, a, rx, rz), tint, 1, PANC)
      } else {
        const w = cs * F(0.75, 1.05) // small irregular cluster or nodding sprig
        if (!clear(cx, cy, cz, w * 0.5)) continue
        const rx = F(-0.5, 0.5), rz = F(-0.6, 0.6)
        const m = fit(tune, clear, cx, cy, cz, w, w * 0.5, false, tint)
        if (m) bloom.add(T.plane, xf(cx, cy, cz, w * m, w * m, 1, a, rx, rz), tint, 1, u < 0.85 ? CLUC : SPRC)
      }
    }
  }

  // LEFT-BARK-TONE (t47.5 QA): after LEFT-LIMB the second jacaranda's stems still read flat pale grey. Restrained
  // brown-grey bark variation baked into the vertex colours of its wood (and the adjacent sash boughs / twigs, so they
  // match): warmer, deeper brown-grey low on the stems fading to a lighter sun-bleached grey in the crown wood (world
  // height), sun-facing faces greyer and lifted, undersides / shaded side warmer and darker (surface angle), faint
  // longitudinal fissures round each stem, ~12-16 cm scaly plate tones, crotch contact at the main forks and the root
  // crown. Deterministic position hash (no RNG draws), multiplies only `plain` vertices from `from` on; blossom cards /
  // foliage colours are untouched. `fine` scales the plate / fissure detail down on slender twigs.
  const LBARK_FORKS: V3[] = [[-7.0, 0.2, -553.8], [-6.4, 3.6, -554.4], [-7.4, 3.9, -553.2], [-5.6, 6.2, -555.6], [-3.9, 7.3, -557.6], [-4.2, 8.9, -553.4], [-4.1, 5.7, -557.9], [-6.14, 4.46, -554.8]]
  const bakeLeftBark = (from: number, fine = 1, xMax = Infinity) => {
    const P = plain.p, N = plain.n, C = plain.c, ss = THREE.MathUtils.smoothstep, cl = THREE.MathUtils.clamp
    const hsh = (a: number, b: number, c: number) => { const v = Math.sin(a * 91.7 + b * 263.3 + c * 57.1) * 43758.5453; return v - Math.floor(v) }
    for (let i = from; i < P.length / 3; i++) {
      const x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2]
      if (x > xMax) continue
      const nx = N[i * 3], ny = N[i * 3 + 1], nz = N[i * 3 + 2]
      const hgt = ss(y, 0.2, 8.5) // 0 stem foot -> 1 crown wood
      const plate = hsh(Math.floor(x / 0.12), Math.floor(y / 0.16), Math.floor(z / 0.12))
      const fiss = 0.5 + 0.5 * Math.sin(Math.atan2(nz, nx) * 5 + y * 2.3 + x * 0.7)
      const lit = Math.max(0, (-0.32 * nx + 0.55 * ny + nz) / 1.185) // facing the afternoon sun (-SUN)
      const sky = ny * 0.5 + 0.5
      let fk = 1
      for (const f of LBARK_FORKS) {
        const d = Math.hypot(x - f[0], y - f[1], z - f[2])
        if (d < 0.9) fk = Math.min(fk, 1 - 0.16 * Math.exp(-((d / 0.3) ** 2)))
      }
      const ground = 0.66 + 0.34 * ss(y, -0.05, 0.8)
      const under = 1 - 0.1 * ss(-ny, 0.2, 0.8)
      const tone = (0.8 + 0.1 * hgt + (0.1 * (plate - 0.5) - 0.05 * fiss) * fine + 0.05 * lit) * fk * ground * under
      const warm = cl((0.78 - 0.42 * hgt) * (0.7 + 0.6 * plate * fine) * (1 - 0.35 * lit) + 0.15 * (1 - sky), 0, 1)
      C[i * 3] *= tone * (1 + 0.09 * warm)
      C[i * 3 + 1] *= tone * (1 - 0.01 * warm)
      C[i * 3 + 2] *= tone * (1 - 0.15 * warm)
    }
  }

  // ========== SECOND JACARANDA (left neighbour's garden): limbs arch over the party wall so lavender
  // panicles hang across the balcony, filling both bedroom windows (left sash + open French doors) ==========
  {
    const BARK = '#85827c'
    const vLB = plain.p.length / 3 // LEFT-BARK-TONE: all of this block's `plain` geometry is bark (stems, limbs, collars, roots, peduncles)
    const purples = ['#a98bd8', '#b79ce2', '#9c7fd1', '#c3aae8', '#9277c9', '#b294dd']
    // cards stay clear of the facade and the fly-through path by their full half-extent
    const leftClear: Clear = (x, y, z, he) => z - he > FZ + 0.3 && Math.abs(x) - he > 1.62 && !nearPath(x, y, z, 1.4 + he)
    // LEAF-COHESION: limb segments + fine twig ends recorded for attached sprays / peduncles / isolation tests
    const segs: THREE.Line3[] = [], ends: [THREE.Vector3, THREE.Vector3][] = []
    // LEFT-LIMB (t47 QA): stems / limbs read as straight constant-radius grey pipes with sharp angular elbows. Each
    // limb is now a centripetal Catmull-Rom curve through its exact control points (no overshoot, endpoints
    // unchanged), long spans subdivided into short tapered pieces (radius eases continuously from point to point and
    // narrows to the tip), each piece sunk a little into the previous one so the bends read continuous, and every
    // fork start gets a low-poly swollen collar seated on its parent. `segs` / `ends` keep the original polylines
    // (attachment + clearance data unchanged), no RNG draws, existing `plain` bag only (no new draws).
    const LT = new Map<number, Tpl>()
    // FX52-BARK-TONE: `fine` = 20-sided, 3-ring variant for the two main stems (vertices for the sculpted bark ridges)
    const taperT = (k: number, fine = false) => {
      const kk = Math.round(THREE.MathUtils.clamp(k, 0.5, 1) * 50) / 50, key = fine ? kk + 2 : kk
      let t = LT.get(key)
      if (!t) { t = toTpl(new THREE.CylinderGeometry(0.5 * kk, 0.5, 1, fine ? 20 : 7, fine ? 3 : 1)); LT.set(key, t) }
      return t
    }
    const COLLAR = toTpl(new THREE.SphereGeometry(0.5, 7, 4))
    const limb = (pts: V3[], r0: number, r1: number) => {
      const n = pts.length, P = pts.map(V)
      const rv = pts.map((_, i) => (i < n - 1 ? r0 + ((r1 - r0) * i) / Math.max(1, n - 2) : r1 * 0.8))
      const curve = n > 2 ? new THREE.CatmullRomCurve3(P, false, 'centripetal') : null
      if (P[0].y > 0.5) plain.add(COLLAR, xf(P[0].x, P[0].y, P[0].z, rv[0] * 2.3, rv[0] * 2.5, rv[0] * 2.3), BARK) // seated fork collar
      for (let k = 0; k < n - 1; k++) {
        const m = curve ? Math.min(5, Math.max(1, Math.ceil(P[k].distanceTo(P[k + 1]) / 0.45))) : 1
        let a = P[k].clone()
        for (let j = 1; j <= m; j++) {
          const b = j === m ? P[k + 1].clone() : curve!.getPoint((k + j / m) / (n - 1))
          const ra = rv[k] + ((rv[k + 1] - rv[k]) * (j - 1)) / m, rb = rv[k] + ((rv[k + 1] - rv[k]) * j) / m
          const d = b.clone().sub(a), L0 = d.length()
          if (L0 < 1e-4) continue
          const a2 = a.clone().addScaledVector(d.normalize(), -Math.min(ra * 0.8, L0 * 0.3)) // seat into the previous piece / parent
          // FX52-BARK-TONE: ridged bark on the two main stems, order / fork tone on every other limb (before LEFT-BARK-TONE)
          const vP = plain.p.length / 3, stem = r0 >= 0.17
          plain.add(taperT(rb / ra, stem), seg(a2, b, ra * 2), BARK)
          if (stem) fx52Ridge(vP, a, b, r0 * 40)
          else fx52Limb(vP, P[0], P[n - 1], ra, 0.14)
          a = b
        }
        segs.push(new THREE.Line3(V(pts[k]), V(pts[k + 1])))
      }
      if (r1 <= 0.045) ends.push([V(pts[pts.length - 2]), V(pts[pts.length - 1])])
    }
    const _cp = new THREE.Vector3(), _pp = new THREE.Vector3()
    /** distance from p to the nearest recorded limb / peduncle (and that nearest point in `_cp`) */
    const reach = (p: THREE.Vector3) => {
      let best = Infinity
      for (const s of segs) { const d = s.closestPointToPoint(p, true, _pp).distanceTo(p); if (d < best) { best = d; _cp.copy(_pp) } }
      return best
    }
    // two grey stems from one crown, root flare
    const base: V3 = [-7.0, 0, -553.8]
    limb([[-7.0, -0.1, -553.8], [-6.7, 2.0, -554.1], [-6.4, 3.6, -554.4]], 0.21, 0.19)
    limb([[-7.05, -0.1, -553.75], [-7.3, 2.2, -553.4], [-7.4, 3.9, -553.2]], 0.19, 0.17)
    for (let k = 0; k < 5; k++) Sg(plain, [base[0], 0.2, base[2]], [base[0] + Math.cos(k * 1.3) * 0.6, 0.02, base[2] + Math.sin(k * 1.3) * 0.5], 0.09, BARK)
    blob(base[0], 0.09, base[2], 2.0, 2.0, 0.5)
    // limb A: over the wall-top in front of the balcony line, then drooping toward the left window
    limb([[-6.4, 3.6, -554.4], [-5.6, 6.2, -555.6], [-4.9, 7.6, -556.6], [-3.9, 7.3, -557.6], [-3.2, 6.6, -558.6], [-2.95, 6.05, -559.25]], 0.14, 0.025)
    limb([[-5.6, 6.2, -555.6], [-4.6, 6.4, -556.9], [-4.1, 5.7, -557.9], [-4.0, 5.2, -558.9]], 0.08, 0.02)
    limb([[-3.9, 7.3, -557.6], [-4.4, 6.8, -558.7], [-4.5, 6.2, -559.4]], 0.05, 0.018)
    // limb B: crown rising over the lane-side of the balcony (seen through the top of the French doors)
    limb([[-7.4, 3.9, -553.2], [-6.2, 7.4, -552.6], [-4.2, 8.9, -553.4], [-2.6, 8.3, -554.6]], 0.13, 0.04)
    limb([[-4.2, 8.9, -553.4], [-2.3, 8.0, -553.0]], 0.05, 0.03)
    limb([[-7.4, 3.9, -553.2], [-8.6, 7.0, -552.4], [-9.2, 8.6, -551.8]], 0.1, 0.04)
    // flowering spray drooping right outside the left sash (through the opened wing wall)
    limb([[-4.1, 5.7, -557.9], [-4.35, 5.25, -558.2], [-4.5, 4.95, -558.5]], 0.035, 0.015)
    limb([[-5.6, 6.2, -555.6], [-5.0, 5.6, -556.9], [-4.7, 5.1, -557.9], [-4.5, 4.85, -558.45]], 0.05, 0.018)
    // second spray arching down from the crown, seen beyond the centre doorway (kept left of the x=0 entry axis)
    limb([[-4.2, 8.9, -553.4], [-3.3, 7.6, -553.5], [-2.6, 6.3, -553.2], [-2.15, 5.3, -553.0]], 0.05, 0.016)
    // panicle clusters: [x, y, z, radius, count]
    const cl: [number, number, number, number, number][] = [
      [-3.0, 6.1, -559.3, 0.38, 22], [-3.35, 6.55, -558.6, 0.45, 28], [-3.9, 7.1, -557.7, 0.5, 30], [-4.5, 6.15, -559.35, 0.38, 22],
      [-4.25, 6.75, -558.5, 0.42, 24], [-4.0, 5.3, -558.85, 0.36, 20], [-4.15, 5.8, -557.95, 0.4, 22], [-4.6, 6.5, -557.0, 0.45, 26],
      [-3.4, 5.75, -559.5, 0.3, 16], [-2.75, 6.7, -558.2, 0.35, 18], [-5.2, 7.5, -556.3, 0.55, 30], [-4.4, 7.8, -557.2, 0.5, 26],
      [-2.7, 8.2, -554.6, 0.55, 30], [-2.35, 7.75, -553.0, 0.5, 26], [-3.3, 8.7, -553.9, 0.6, 34], [-4.2, 9.1, -553.2, 0.6, 32],
      [-5.6, 8.6, -552.8, 0.6, 30], [-6.6, 7.8, -552.4, 0.6, 30], [-8.7, 7.4, -552.3, 0.6, 28], [-9.1, 8.8, -551.8, 0.6, 30],
      [-5.9, 6.6, -555.3, 0.5, 24],
    ]
    // ---- LEAF-COHESION (own stream `sq`; `r`, `fq` and the right tree untouched): fine peduncles tie every truss
    // back to its limb, terminal sprays grow from the twig ends so limbs fade into blossom instead of stopping
    // short of a floating clump, isolated leaves are dropped / lifted out of near-black, tiny cards are nudged up
    // to a size that survives the alpha cut at distance, and interior cores are soft crossed cards, not facets ----
    const sq = rng(6203), S = (a: number, b: number) => a + (b - a) * sq(), sp = <U,>(a: readonly U[]) => a[Math.floor(sq() * a.length)]
    const attach = (cx: number, cy: number, cz: number) => {
      const c = new THREE.Vector3(cx, cy, cz), d = reach(c)
      if (d < 0.18 || d > 1.4) return
      const a = _cp.clone(), m = a.clone().lerp(c, 0.5)
      m.y -= Math.min(0.12, d * 0.12) // slight sag
      for (let i = 0; i <= 8; i++) {
        const p = i <= 4 ? a.clone().lerp(m, i / 4) : m.clone().lerp(c, (i - 4) / 4)
        if (!leftClear(p.x, p.y, p.z, 0.03)) return
      }
      Sg(plain, [a.x, a.y, a.z], [m.x, m.y, m.z], 0.015, BARK)
      Sg(plain, [m.x, m.y, m.z], [c.x, c.y, c.z], 0.01, BARK)
      segs.push(new THREE.Line3(a, m), new THREE.Line3(m.clone(), c))
    }
    /** cards rooted on a twig point: panicle base (local 0,-0.47) or sprig stem start (-0.42,-0.42) sits on `tip` */
    const spray = (tip: THREE.Vector3, dir: THREE.Vector3, n: number) => {
      const yaw0 = Math.atan2(-dir.z, dir.x)
      for (let j = 0; j < n; j++) {
        const pan = sq() < 0.5, w = pan ? S(0.22, 0.32) : S(0.28, 0.38), h = pan ? w * S(1.2, 1.45) : w
        const flip = !pan && sq() < 0.5 ? -1 : 1
        const yaw = yaw0 + S(-1.2, 1.2), rx = S(-0.35, 0.35), rz = pan ? S(-0.55, 0.55) : S(-0.4, 0.3)
        const col = new THREE.Color(sp(purples)).multiplyScalar(S(0.86, 1.0))
        const an = new THREE.Vector3(pan ? 0 : -0.42, pan ? -0.47 : -0.42, 0).applyMatrix4(xf(0, 0, 0, w * flip, h, 1, yaw, rx, rz))
        const c = tip.clone().sub(an)
        if (!leftClear(c.x, c.y, c.z, Math.max(w, h) * 0.5)) continue
        bloom.add(T.plane, xf(c.x, c.y, c.z, w * flip, h, 1, yaw, rx, rz), col, 1, pan ? PANC : SPRC)
      }
    }
    for (const [a, b] of ends) {
      const d = b.clone().sub(a).normalize()
      spray(b, d, 3)
      spray(a.clone().lerp(b, 0.55), d, 2)
    }
    const FRESH = new THREE.Color('#7d9850'), _tp = new THREE.Vector3()
    const leftTune: Tune = {
      softCore: true,
      card: (x, y, z, s, leaf, col) => {
        if (leaf) {
          if (reach(_tp.set(x, y, z)) > 0.7) return 0 // isolated leaf floating off the twigs
          col.lerp(FRESH, 0.4) // lift the darkest greens toward the fresh fronds
        }
        return s < 0.17 ? Math.min(1.3, 0.17 / s) : 1
      },
    }
    // extra trusses on their own random stream (so the right-hand tree's layout is unchanged)
    {
      const q = rng(5581), Q = (a: number, b: number) => a + (b - a) * q(), qp = <U,>(a: readonly U[]) => a[Math.floor(q() * a.length)]
      const extra: [number, number, number, number, number][] = [
        // just outside the left sash + along its drooping spray
        [-4.5, 4.9, -558.5, 0.42, 34], [-4.35, 5.3, -558.15, 0.34, 22], [-4.75, 5.15, -557.7, 0.36, 22], [-4.95, 5.6, -556.95, 0.38, 20],
        // beyond the centre doorway (left of the entry axis)
        [-2.1, 5.0, -553.0, 0.4, 34], [-2.45, 5.6, -553.15, 0.36, 24], [-2.75, 6.3, -553.25, 0.38, 22], [-2.25, 5.25, -553.6, 0.3, 16],
      ]
      for (const [cx, cy, cz, rad, n] of extra) {
        attach(cx, cy, cz)
        for (let k = 0; k < n; k++) {
          const t = q(), a = q() * 6.28, rr = rad * Math.sqrt(q()) * (1 - 0.5 * t)
          const x = cx + Math.cos(a) * rr, y = cy - rad * 0.6 + t * rad * 1.5, z = cz + Math.sin(a) * rr
          if (z < FZ + 0.32 || Math.abs(x) < 1.75) continue
          const green = q() < 0.08
          const col = green ? new THREE.Color(qp(['#556b34', '#4a5e2c', '#647a3a'])) : new THREE.Color(qp(purples)).multiplyScalar(0.82 + 0.18 * t)
          const sx = Q(0.11, 0.22), sy = Q(0.09, 0.17), sz = Q(0.11, 0.22)
          flora(x, y, z, sx, sy, sz, q() * 6.28, col, green, 0.7 + 0.3 * t, leftClear, leftTune)
        }
        if (cz < BAL) blob(cx + 0.25, FL + 0.04, cz + 0.1, rad * 2.2, rad * 1.8, 0.14, q() * 6.28)
      }
    }
    for (const [cx, cy, cz, rad, n] of cl) {
      attach(cx, cy, cz)
      for (let k = 0; k < n; k++) {
        const t = r(), a = r() * 6.28, rr = rad * Math.sqrt(r()) * (1 - 0.5 * t)
        const x = cx + Math.cos(a) * rr, y = cy - rad * 0.6 + t * rad * 1.5, z = cz + Math.sin(a) * rr
        if (z < FZ + 0.32 || Math.abs(x) < 1.75) continue // clear of the facade and the fly-through path
        const green = r() < 0.1
        const col = green ? new THREE.Color(pick(['#556b34', '#4a5e2c', '#647a3a'])) : new THREE.Color(pick(purples)).multiplyScalar(0.8 + 0.2 * t)
        const sx = R(0.12, 0.24), sy = R(0.1, 0.18), sz = R(0.12, 0.24) // same `r` draws, same order as before
        flora(x, y, z, sx, sy, sz, r() * 6.28, col, green, 0.7 + 0.3 * t, leftClear, leftTune)
      }
      // dappled shade under each truss: balcony deck behind the balustrade, else the neighbour's garden
      if (cz < BAL) blob(cx + 0.25, FL + 0.04, cz + 0.1, rad * 2.2, rad * 1.8, 0.16, r() * 6.28)
      else if (cx < -5.3) blob(cx - 0.4, 0.09, cz + 0.2, rad * 2.6, rad * 2.0, 0.18, r() * 6.28)
    }
    bakeLeftBark(vLB) // LEFT-BARK-TONE: stems, forks, limbs + peduncles of this tree only
    // a few fallen blossoms on the balcony deck
    // DECK-PETALS: these were closed 6-sided discs (tiny cylinders). Each is now the avenue ground-petal plane
    // given a slight cup: centre resting 1.5 mm above the deck slats (top FL + 0.033), rim lifted a few mm, a touch
    // more at the tip, so the thin edges catch light and read from the entrance. Both windings with opposed
    // normals (the near lifted edge shows its underside). Same `r` draws in the same order (x, z, size, colour),
    // same picked hue, existing `foliage` bag (no new draws); yaw / aspect come from an index hash. Petals that
    // would be buried in the pot base are skipped and those at the balustrade line pulled clear of the post feet.
    const PETAL: Tpl = (() => {
      const p: number[] = [], n: number[] = [], NS = 6
      const ring = (j: number, r0: number, lift: number) => {
        const a = (j / NS) * Math.PI * 2, c = Math.cos(a)
        return [r0 * c, lift * (1 + 0.4 * c), r0 * Math.sin(a)]
      }
      const tri = (a: number[], b: number[], c: number[]) => {
        const u = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]), w = new THREE.Vector3(c[0] - a[0], c[1] - a[1], c[2] - a[2])
        const f = u.cross(w).normalize()
        if (f.y < 0) { [b, c] = [c, b]; f.negate() } // front face opens upward (inside of the cup)
        for (const v of [a, b, c]) { p.push(v[0], v[1], v[2]); n.push(f.x, f.y, f.z) }
        for (const v of [a, c, b]) { p.push(v[0], v[1], v[2]); n.push(-f.x, -f.y, -f.z) }
      }
      const C0 = [0, 0, 0]
      for (let j = 0; j < NS; j++) {
        const m0 = ring(j, 0.28, 0.012), m1 = ring(j + 1, 0.28, 0.012), o0 = ring(j, 0.5, 0.06), o1 = ring(j + 1, 0.5, 0.06)
        tri(C0, m0, m1)
        tri(m0, o0, o1)
        tri(m0, o1, m1)
      }
      return { p, n, uv: new Array((p.length / 3) * 2).fill(0), count: p.length / 3 }
    })()
    const hsh = (k: number) => { const v = Math.sin(k) * 43758.5453; return v - Math.floor(v) }
    for (let i = 0; i < 60; i++) {
      const x = R(-4.7, -2.4), z0 = R(BAL - 0.15, FZ + 0.3), rad = R(0.02, 0.05), col = pick(purples) // same draws, same order
      const s = rad * 1.9, w = s * (0.62 + 0.28 * hsh(i * 12.9898 + 78.233)), yaw = hsh(i * 39.346 + 11.135) * 6.28
      const z = Math.min(z0, BAL - 0.12 - s * 0.5) // clear of the balustrade post feet (z BAL - 0.06 +/- 0.05)
      if (Math.hypot(x + 3.6, z - (BAL - 0.6)) < 0.23 + s * 0.5) continue // under the left pot: would be buried
      foliage.add(PETAL, xf(x, FL + 0.0345, z, s, s, w, yaw), col)
    }
  }

  // ========== BLOOM-VIEW: airy lavender sprays + slender feathery-leafed twigs filling the final sightline
  // (eye ~(0.35,4.52,-566.2) through the open doors / left sash); own random stream, x0 camera corridor kept clear ==========
  {
    const q = rng(9241), Q = (a: number, b: number) => a + (b - a) * q(), qp = <U,>(a: readonly U[]) => a[Math.floor(q() * a.length)]
    const TWIG = '#7f7a72'
    const vBV = plain.p.length / 3 // LEFT-BARK-TONE: this block's `plain` geometry is twig / rachis wood only
    const LEAF = ['#8aa652', '#97b25e', '#7e9a48', '#a3bc6a'] // fresh light yellow-green fronds, distinct from the dark hedge
    const lav = ['#b39ae0', '#c2abea', '#a78bd9', '#cdb8ef', '#b89ee6', '#d4c2f2']
    const ok = (x: number, y: number, z: number) => z > FZ + 0.3 && !nearPath(x, y, z, 1.4)
    // SASH-LEAFLETS: each tiny leaflet was a closed 5 mm box (12 tris). Now a folded, tapered leaf template: midrib
    // along local x (base -0.6 -> tip 0.6) at y -0.5, edges lifted to the top of the old box (V fold), widest near the
    // base and tapering to a point; footprint area ~ the old unit rectangle so window coverage holds. Both windings
    // with opposed normals (visible from either side on the single-sided foliage material): 8 tris. Same xf transform,
    // same `q` draws in the same order, same `foliage` bag.
    const LEAFLET: Tpl = (() => {
      const p: number[] = [], n: number[] = []
      const tri = (a: number[], b: number[], c: number[]) => {
        const u = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]), w = new THREE.Vector3(c[0] - a[0], c[1] - a[1], c[2] - a[2])
        const f = u.cross(w).normalize()
        if (f.y < 0) { [b, c] = [c, b]; f.negate() } // front face opens upward (inside of the fold)
        for (const v of [a, b, c]) { p.push(v[0], v[1], v[2]); n.push(f.x, f.y, f.z) }
        for (const v of [a, c, b]) { p.push(v[0], v[1], v[2]); n.push(-f.x, -f.y, -f.z) }
      }
      const B = [-0.6, -0.5, 0], T = [0.6, -0.5, 0]
      for (const s of [-1, 1]) {
        const L1 = [-0.12, 0.5, s * 0.8], L2 = [0.3, 0.2, s * 0.48]
        tri(B, L1, T)
        tri(L1, L2, T)
      }
      return { p, n, uv: new Array((p.length / 3) * 2).fill(0), count: p.length / 3 }
    })()
    const twig = (pts: V3[], r0: number, r1: number) => {
      for (let k = 0; k < pts.length - 1; k++) {
        const a = pts[k], b = pts[k + 1]
        Sg(plain, a, b, r0 + ((r1 - r0) * k) / Math.max(1, pts.length - 2), TWIG)
        const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], len = Math.hypot(dx, dy, dz), yaw = Math.atan2(-dz, dx)
        for (let s = 0.06; s < len; s += 0.12) {
          const t = s / len, x = a[0] + dx * t, y = a[1] + dy * t, z = a[2] + dz * t
          for (const side of [-1, 1]) {
            if (q() < 0.25) continue // gaps keep the fronds airy
            const lx = x + Q(-0.05, 0.05), ly = y + Q(-0.03, 0.04), lz = z + Q(-0.05, 0.05)
            if (!ok(lx, ly, lz)) continue
            // same draws, same order as the old Bx(...) call: length, width, colour, yaw spread, roll
            const sx = Q(0.08, 0.13), sz = Q(0.02, 0.03), col = qp(LEAF), ry = yaw + side * Q(0.8, 1.3), rz = Q(-0.5, 0.25)
            foliage.add(LEAFLET, xf(lx, ly, lz, sx, 0.005, sz, ry, 0, rz), col)
          }
        }
      }
    }
    // slender leafy branches reaching into the visible cone
    twig([[-2.6, 6.3, -553.2], [-2.1, 5.45, -553.1], [-1.75, 4.9, -553.0], [-1.65, 4.6, -553.0]], 0.022, 0.009)
    twig([[-2.15, 5.3, -553.0], [-2.22, 4.75, -552.9], [-2.1, 4.3, -553.0]], 0.018, 0.008)
    twig([[-2.75, 6.3, -553.25], [-2.5, 5.2, -552.7], [-2.4, 4.8, -552.6]], 0.016, 0.008)
    twig([[-4.5, 4.95, -558.5], [-4.48, 4.75, -558.55], [-4.45, 4.5, -558.6]], 0.014, 0.008)
    twig([[-4.1, 5.7, -557.9], [-4.3, 5.2, -558.2], [-4.6, 4.35, -558.9]], 0.014, 0.007)
    twig([[3.7, 7.4, -551.4], [2.8, 6.15, -550.7], [2.1, 5.2, -550.2], [1.85, 4.8, -550.0]], 0.026, 0.009)
    twig([[2.8, 6.15, -550.7], [2.3, 5.4, -550.4], [1.95, 4.3, -549.8]], 0.014, 0.007)
    twig([[3.4, 7.9, -552.0], [2.4, 6.8, -551.4], [1.6, 6.5, -551.0]], 0.018, 0.008)
    twig([[-2.3, 8.1, -553.0], [-0.8, 7.35, -552.6], [0.5, 7.05, -552.4]], 0.02, 0.009) // arching over the top of the frame
    // loose lavender panicles: [x, y, z, radius, count]; many small florets with gaps (lush but airy)
    const bloom: [number, number, number, number, number][] = [
      [-1.65, 4.6, -553.0, 0.42, 64], [-2.1, 4.2, -553.0, 0.38, 54], [-1.95, 5.15, -553.3, 0.34, 40], [-2.4, 4.75, -552.6, 0.3, 32],
      [-4.45, 4.55, -558.55, 0.4, 58], [-4.3, 5.0, -558.2, 0.32, 36], [-4.65, 4.3, -558.9, 0.28, 28],
      [1.85, 4.8, -550.0, 0.46, 66], [2.2, 5.35, -550.4, 0.4, 48], [1.95, 4.3, -549.8, 0.32, 34], [2.6, 6.0, -550.7, 0.4, 42],
      [1.6, 6.5, -551.0, 0.38, 38], [-0.6, 7.2, -552.6, 0.4, 42], [0.5, 6.95, -552.4, 0.36, 38],
    ]
    for (const [cx, cy, cz, rad, n] of bloom) {
      const pa: V3 = [cx, cy - rad * 0.7, cz], pb: V3 = [cx + Q(-0.05, 0.05), cy + rad * 0.6, cz]
      if (ok(...pa) && ok(...pb)) Sg(plain, pa, pb, 0.008, TWIG) // fine rachis
      for (let k = 0; k < n; k++) {
        const t = q(), a = q() * 6.28, rr = rad * Math.sqrt(q()) * (1 - 0.55 * t)
        const x = cx + Math.cos(a) * rr, y = cy - rad * 0.55 + t * rad * 1.4, z = cz + Math.sin(a) * rr * 0.85
        if (!ok(x, y, z)) continue
        const col = q() < 0.06 ? new THREE.Color('#e6dcf4') : new THREE.Color(qp(lav)).multiplyScalar(0.84 + 0.16 * t)
        const sx = Q(0.06, 0.13), sy = Q(0.05, 0.1), sz = Q(0.06, 0.13), yaw = q() * 6.28 // same draws, same order as before
        if (x < 0) {
          // LEAF-COHESION: left-tree florets become alpha cards (every other one, ~2x size) instead of faceted
          // pale ico clumps, so they match the botanical cards around them; any that can't clear the path stay ico
          const w = sx + sz, he = w * 0.55
          if (z - he > FZ + 0.3 && Math.abs(x) - he > 1.62 && !nearPath(x, y, z, 1.4 + he)) {
            if (k % 2 === 0) bags.bloom.add(T.plane, xf(x, y, z, w, w * 1.1, 1, yaw, (sy - 0.075) * 6, (sx - sz) * 5), col.multiplyScalar(0.96), 1, k % 4 ? SPRC : CLUC)
            continue
          }
        } else {
          // RIGHT-FLORETS (PM t47.5): the right spray read as large faceted lavender beads. Same botanical cards as the
          // left (every other floret, 2 tris vs a 20-tri ico), with a slightly staggered per-index yaw / tilt / roll
          // so neighbouring cards never share a plane; panicles mixed in, nodding. No ico fallback: a card that can't
          // fully clear the facade and the fly-through corridor (beside it, or well above it) at full or reduced
          // size is dropped. Same `q` draws in the same order (all taken above).
          if (k % 2) continue
          const pan = k % 6 === 0, st = (k >> 1) % 3 - 1
          for (const sc of [1, 0.65]) {
            const w = (sx + sz) * sc * (pan ? 0.95 : 1), h = w * (pan ? 1.3 : 1.1), he = Math.max(w, h) * 0.55
            const clear = z - he > FZ + 0.3 && !nearPath(x, y, z, 1.4 + he) && (x - he > 1.62 || y - he > py(z) + 1.8)
            if (!clear) continue
            const ry = yaw + st * 0.32, rx = (sy - 0.075) * 6 + st * 0.12, rz = (pan ? ((k >> 1) % 2 ? Math.PI : 0) : 0) + (sx - sz) * 5 - st * 0.18
            bags.bloom.add(T.plane, xf(x, y, z, w, h, 1, ry, rx, rz), col.multiplyScalar(0.96), 1, pan ? PANC : k % 4 ? SPRC : CLUC)
            break
          }
          continue
        }
        Sp(foliage, x, y, z, sx, sy, sz, col, T.ico, yaw)
      }
    }
    bakeLeftBark(vBV, 0.5, -1.0) // LEFT-BARK-TONE: left-tree twigs only (right spray wood unchanged)
  }

  // ========== COURT-BRANCH (t48 isolated view): the left tree's thin top bough (limb B's end -2.3,8.0 into the
  // BLOOM-VIEW twig arching over the frame to 0.5,7.05) read as a bare diagonal stick cutting up to the roof, ending in
  // 2-3 cm leaflet sprigs that vanish against brick and sky. It now carries short side branchlets that fork into 2-3
  // twiglets, each tipped with small fern-green bipinnate leaf cards (rachis base seated on the wood, staggered yaw /
  // nod / roll so neighbours never share a plane; mid-greens dark enough to read against the sky, cool against the
  // brick), plus a forked leafy tip past the twig end. Every card / twig stays in front of the facade, clear of the
  // fly-through corridor, and anything over |x| < 1.62 stays above y 6.9 by its half extent, so the balcony opening's
  // approach projection is kept clear. Own stream `cbr`: `r`, `fq`, `q` and every other layout untouched; existing
  // `plain` / `bloom` bags only (no new draws). ==========
  {
    const cbr = rng(41227), CB = (a: number, b: number) => a + (b - a) * cbr()
    const TWIG = '#7f7a72', vCB = plain.p.length / 3 // LEFT-BARK-TONE: this block's `plain` geometry is twig wood only
    const GREENS = ['#5f7d3a', '#6f8a45', '#58733a', '#7d9850', '#4f6a33', '#66833f']
    const clear = (x: number, y: number, z: number, he: number) =>
      z - he > FZ + 0.3 && !nearPath(x, y, z, 1.4 + he) && (Math.abs(x) - he > 1.62 || y - he > 6.9)
    const AN_LEAF = new THREE.Vector3(-0.47, 0, 0), _an = new THREE.Vector3()
    /** bipinnate leaf card with its rachis base on `p`, heading along screen angle `ang` (facing the approach, +z) */
    const leaf = (p: THREE.Vector3, ang: number, w: number) => {
      const yaw = CB(-0.45, 0.45), rx = CB(-0.3, 0.3), rz = ang + CB(-0.25, 0.25), flip = cbr() < 0.5 ? -1 : 1
      const h = w * CB(0.46, 0.56), col = new THREE.Color(GREENS[Math.floor(cbr() * GREENS.length)]).multiplyScalar(CB(0.9, 1.06))
      _an.copy(AN_LEAF).applyMatrix4(xf(0, 0, 0, w, h * flip, 1, yaw, rx, rz))
      const cx = p.x - _an.x, cy = p.y - _an.y, cz = p.z - _an.z // card base sits on the wood
      if (clear(cx, cy, cz, w * 0.5)) bloom.add(T.plane, xf(cx, cy, cz, w, h * flip, 1, yaw, rx, rz), col, 1, LEAFC)
    }
    const wood = (a: THREE.Vector3, b: THREE.Vector3, rad: number) => {
      if (clear(a.x, a.y, a.z, rad) && clear(b.x, b.y, b.z, rad)) Sg(plain, [a.x, a.y, a.z], [b.x, b.y, b.z], rad, TWIG)
    }
    /** side branchlet off a bough point, heading (dx, dy) on screen with a little depth, forking into leafy twiglets */
    const branchlet = (p: V3, dx: number, dy: number, len: number) => {
      const P = V(p), d = new THREE.Vector3(dx, dy, CB(-0.15, 0.15)).normalize()
      const E = P.clone().addScaledVector(d, len), head = Math.atan2(d.y, d.x)
      wood(P, E, 0.009)
      const M = P.clone().lerp(E, CB(0.4, 0.6))
      for (const s of [-1, 1]) leaf(M, head + s * CB(0.7, 1.1), CB(0.16, 0.22)) // leaflet pair mid-branchlet
      const nT = cbr() < 0.5 ? 3 : 2
      for (let k = 0; k < nT; k++) {
        const a = head + (nT === 3 ? (k - 1) * 0.55 : k ? 0.4 : -0.4) + CB(-0.15, 0.15), tl = CB(0.1, 0.16)
        const tw = E.clone().add(new THREE.Vector3(Math.cos(a) * tl, Math.sin(a) * tl, CB(-0.04, 0.04)))
        wood(E, tw, 0.005)
        leaf(tw, a + CB(-0.2, 0.2), CB(0.22, 0.3)) // terminal leaf
        leaf(E.clone().lerp(tw, 0.5), a + (k % 2 ? 0.9 : -0.9), CB(0.15, 0.2)) // side leaflet
      }
    }
    // [bough point, screen heading dx, dy, length]: alternate up / down along the bough, then a forked tip rising right
    const nodes: [V3, number, number, number][] = [
      [[-2.8, 8.24, -553.1], -0.35, 1, 0.34],
      [[-2.3, 8.05, -553.0], 0.15, -1, 0.3],
      [[-1.85, 7.875, -552.88], 0.2, 1, 0.3],
      [[-1.37, 7.635, -552.75], 0.3, -1, 0.26],
      [[-1.03, 7.465, -552.66], 0.1, 1, 0.3],
      [[-0.48, 7.276, -552.55], -0.25, 1, 0.24],
      [[-0.09, 7.186, -552.49], -0.15, 1, 0.32],
      [[0.5, 7.05, -552.4], 1, 0.4, 0.3],
      [[0.5, 7.05, -552.4], 0.5, 1, 0.26],
    ]
    for (const [p, dx, dy, len] of nodes) branchlet(p, dx, dy, len)
    bakeLeftBark(vCB, 0.5, -1.0) // LEFT-BARK-TONE: same treatment as the BLOOM-VIEW twig it grows from
  }

  // ========== SASH-CANOPY: mid-distance flowering bough framed by the left LOWER sash (PM t54 first-person QA) ==========
  // From the final hold (eye ~(0.35,4.52,-566.2), the closing sight line) the lower sash glass (x -3.85..-2.95,
  // y 3.81..4.825, z -560.3) looked through the opened wing wall onto limb A's bare wood, the coping and brick, under
  // the sparse pale garden crown. Sightline wedge through that glass, clipped by the wing-wall coping (y > 4.0 at
  // x -5.2, which drops the bottom ~1/3 of the sash: visible glass y ~4.15..4.825), at depth t = (z + 566.2) / 5.9:
  //   z -556.2 (t 1.69): x -6.77..-5.24, y 3.90..5.04   z -555.5 (t 1.81): x -7.27..-5.64, y 3.87..5.07
  //   z -554.65 (t 1.96): x -7.87..-6.11, y 3.81..5.12
  // Every truss centre below sits inside its depth's wedge (desktop + portrait share this eye; the bough lies on the
  // sash's own sightline, so it holds for any FOV that frames the sash). A slender bough grows off limb A into it:
  // loose lavender trusses with fern-green fronds and open gaps (sky + interior daylight read between the cards).
  // Existing botanical atlas + existing `plain` / `bloom` / `decal` bags only (no new draws); own stream, so `r`, `fq`
  // and every other layout are untouched. Cards stay outside the wing wall (x < -5.25), in front of the neighbour's
  // balustrade (z > BAL + 0.18) and ~6 m left of the fly-through / balcony entry (|x| < 1.3).
  {
    const sc = rng(31907), U = (a: number, b: number) => a + (b - a) * sc(), up = <E,>(a: readonly E[]) => a[Math.floor(sc() * a.length)]
    const BARK = '#85827c'
    const vSC = plain.p.length / 3 // LEFT-BARK-TONE: this block's `plain` geometry is bough / peduncle bark only
    const LAVB = ['#a689d9', '#b398e2', '#9b7fd2', '#bfa6ea', '#ad92df', '#c6afee'] // richer than the pale crown above
    const FRESHL = ['#7d9850', '#8aa652', '#6f8a45']
    const clear = (x: number, y: number, z: number, he: number) => x + he < -5.25 && z - he > BAL + 0.18 && y - he > 3.7 && !nearPath(x, y, z, 1.4 + he)
    const bough = (pts: V3[], r0: number, r1: number) => {
      for (let k = 0; k < pts.length - 1; k++) Sg(plain, pts[k], pts[k + 1], r0 + ((r1 - r0) * k) / Math.max(1, pts.length - 2), BARK)
    }
    // main bough leaves limb A at ~1/3 of its rise (-6.14,4.46,-554.8), arches toward the facade and droops
    const P1: V3 = [-6.2, 4.82, -555.35], P2: V3 = [-6.5, 4.88, -555.85], P3: V3 = [-6.6, 4.5, -556.25]
    bough([[-6.14, 4.46, -554.8], P1, P2, P3], 0.05, 0.018)
    bough([P1, [-5.9, 4.6, -555.8], [-5.75, 4.38, -556.05]], 0.026, 0.012)
    bough([[-6.14, 4.46, -554.8], [-6.65, 4.78, -555.05], [-6.92, 4.86, -555.2]], 0.03, 0.014)
    bough([[-6.65, 4.78, -555.05], [-7.05, 4.55, -554.85], [-7.28, 4.3, -554.65]], 0.02, 0.01)
    const VY = -0.57 // cards turned toward the sash sightline (eye -> sash ~ (-0.54, 0, 0.84))
    const trusses: [number, number, number, number, number, V3 | null][] = [
      [-6.0, 4.55, -555.5, 0.3, 12, P1], [-6.4, 4.75, -555.9, 0.32, 13, P2], [-6.45, 4.4, -556.2, 0.28, 10, P3],
      [-5.75, 4.3, -556.1, 0.24, 9, null], [-6.9, 4.9, -555.2, 0.3, 11, null], [-7.3, 4.25, -554.65, 0.28, 10, null],
      [-5.95, 5.0, -555.45, 0.22, 7, P1],
    ]
    // WINDOW-SPRIG (isolated window QA: flat purple planes, top right of the sash): every card faced within +/-0.7 rad
    // of one shared sightline yaw at 0.2-0.32 m, floating anywhere in its truss volume, so neighbours read as parallel
    // flat lavender sheets with square outlines. Same `sc` draws in the same order and the same card count (no added
    // density): cards are ~20% smaller with a varied aspect, each one's base (panicle foot / sprig stem start) is hung
    // on a point drawn in toward a fine rachis down the truss (attached, not floating), and planes are staggered by a
    // deterministic per-card hash (alternating yaw fans either side of the sightline, nodding tilt, broken roll) so no
    // two neighbours are coplanar or edge-aligned. Dense cluster cards become loose sprigs (more sky between florets).
    const wh = (i: number, s: number) => { const v = Math.sin(i * 12.9898 + s * 78.233) * 43758.5453; return v - Math.floor(v) }
    const AN_PAN = new THREE.Vector3(0, -0.47, 0), AN_SPR = new THREE.Vector3(-0.42, -0.42, 0), _an = new THREE.Vector3()
    let ci = 0
    for (const [cx, cy, cz, rad, n, anchor] of trusses) {
      const top: V3 = [cx, cy + rad * 0.3, cz]
      if (anchor) Sg(plain, anchor, top, 0.01, BARK) // fine peduncle back to the bough
      Sg(plain, top, [cx - 0.03, cy - rad * 0.45, cz + 0.02], 0.006, BARK) // WINDOW-SPRIG: fine rachis the cards hang on
      for (let k = 0; k < n; k++, ci++) {
        const a = U(0, 6.28), rr = rad * Math.sqrt(sc()), t = sc()
        // anchor drawn in toward the rachis (it runs from `top` down to cy - 0.45 rad)
        const ay = cy - rad * 0.5 + t * rad * 1.2, pull = 0.55 + 0.15 * wh(ci, 1)
        const x = cx + Math.cos(a) * rr * pull, y = ay, z = cz + Math.sin(a) * rr * 0.7 * pull
        const leaf = sc() < 0.2, kind = sc(), yd = U(-0.7, 0.7), rx0 = U(-0.35, 0.35), rz0 = U(-0.5, 0.5)
        const side = ci % 2 ? 1 : -1, h1 = wh(ci, 2), h2 = wh(ci, 3)
        const yaw = VY + side * (0.3 + 0.55 * h1) + yd * 0.45, rx = rx0 + side * 0.22 * (h2 - 0.3)
        if (leaf) {
          // bipinnate frond tipped toward the eye (not edge-on at sash height)
          const w = U(0.26, 0.36) * (0.78 + 0.14 * h2)
          if (!clear(x, y, z, w * 0.5)) continue
          const ry = U(-0.35, 0.35), tilt = -Math.PI / 2 + U(0.5, 0.95)
          bags.bloom.add(T.plane, xf(x, y, z, w, w * (0.42 + 0.16 * h1), 1, ry, tilt, yaw), new THREE.Color(up(FRESHL)).multiplyScalar(U(0.95, 1.1)), 1, LEAFC)
          continue
        }
        const col = new THREE.Color(up(LAVB)).multiplyScalar(0.86 + 0.14 * t + U(0, 0.06)) // sunlit tops a touch brighter
        const pan = kind < 0.5
        const w0 = pan ? U(0.2, 0.28) : U(0.2, 0.32), h0 = pan ? w0 * U(1.2, 1.4) : w0
        const s = 0.74 + 0.16 * h1, w = w0 * s * (0.9 + 0.2 * h2), h = h0 * s * (1.1 - 0.2 * h2)
        const flip = pan ? (h2 < 0.5 ? -1 : 1) : kind > 0.9 || h1 > 0.6 ? -1 : 1
        const rz = pan ? (h1 < 0.55 ? Math.PI : 0) + rz0 * 0.8 : rz0 * 0.7 + (h2 - 0.5) * 0.9 // panicles mostly nod off the rachis
        _an.copy(pan ? AN_PAN : AN_SPR).applyMatrix4(xf(0, 0, 0, w * flip, h, 1, yaw, rx, rz))
        const px = x - _an.x, py0 = y - _an.y, pz = z - _an.z // card base sits on its anchor point
        if (clear(px, py0, pz, Math.max(w, h) * 0.55)) bags.bloom.add(T.plane, xf(px, py0, pz, w * flip, h, 1, yaw, rx, rz), col, 1, pan ? PANC : SPRC)
      }
    }
    bakeLeftBark(vSC, 0.6) // LEFT-BARK-TONE: harmonise with limb A it grows from
    blob(-6.5, 0.09, -555.0, 1.6, 1.2, 0.12, 0.4) // faint dappled shade in the neighbour's garden below
  }

  // ========== SASH-VISTA (PM t54 landscape): hanging lavender sprays framed in the left LOWER sash glass ==========
  // QA: the lower pane still read as flat red brick + black verticals. SASH-CANOPY above was aimed from an assumed eye
  // (0.35,4.52,-566.2); the camera path's final hold is eye (0, py(-565) = 5, -565). Recomputed from that eye
  // (t = (z + 565) / 4.7 onto the lower-sash glass x -3.89..-2.95, y 3.81..4.825, z -560.3): rays through the lower
  // ~40-55% of the pane strike the wing wall's low brick (inner face x -4.8, coping top y 4.0) at z -559.1..-557.4, so
  // anything beyond the wall can only ever fill the top band. The sprays therefore hang in the near wedge between the
  // facade and the wing wall, which the whole lower pane looks onto:
  //   z -559.4 (t 1.19): x -4.63..-3.51, y 3.58..4.79   z -558.9 (t 1.30): x -4.8 (wall)..-3.83, y 3.46..4.77
  // (the old assumed eye sees the same wedge through the same glass). Three slender pendant twigs drop from limb A /
  // the left spray ends, hidden behind the right jamb until below the meeting rail; every card is tested against the
  // projection so nothing rises into the upper sash (sky kept) or lands off the glass, and tips stop just above the
  // sill. ~4 m left of the French-door entry (|x| < 1.3); clear of the facade, pier, downpipe and deck. Own stream:
  // `r`, `fq` and every other layout untouched; existing `plain` / `bloom` / `decal` bags only (no new draws).
  {
    const sv = rng(52817), U = (a: number, b: number) => a + (b - a) * sv(), up = <E,>(a: readonly E[]) => a[Math.floor(sv() * a.length)]
    const BARK = '#85827c'
    const vSV = plain.p.length / 3 // LEFT-BARK-TONE: this block's `plain` geometry is twig / rachis bark only
    const LAVS = ['#a689d9', '#b398e2', '#9b7fd2', '#bfa6ea', '#ad92df', '#c6afee']
    const FRESHS = ['#7d9850', '#8aa652', '#6f8a45']
    const EZ = -565, EY = py(EZ), SZ = -560.3 // final hold eye (x 0) and the lower-sash glass plane
    const onSash = (x: number, y: number, z: number) => { const t = (z - EZ) / (SZ - EZ); return [x / t, EY + (y - EY) / t] as const }
    /** card centre lands on the lower glass, its top stays below the meeting rail (upper-sash sky untouched) */
    const seen = (x: number, y: number, z: number, h: number) => {
      const [sx, sy] = onSash(x, y, z), top = onSash(x, y + h * 0.5, z)[1]
      return sx > -3.95 && sx < -2.9 && sy > 3.86 && top < 4.87
    }
    const clear = (x: number, y: number, z: number, s: number) =>
      x - 0.45 * s > -4.77 && x + 0.45 * s < -3.1 && z - 0.3 * s > FZ + 0.3 && y - 0.5 * s > 3.66 && !nearPath(x, y, z, 1.4 + s)
    const VY = Math.atan2(-3.42, SZ - EZ) // cards face along the eye -> sash sightline
    const twig = (pts: V3[], r0: number, r1: number) => {
      for (let k = 0; k < pts.length - 1; k++) Sg(plain, pts[k], pts[k + 1], r0 + ((r1 - r0) * k) / Math.max(1, pts.length - 2), BARK)
    }
    twig([[-3.2, 6.6, -558.6], [-3.42, 5.5, -559.1], [-3.6, 4.85, -559.35], [-3.78, 4.42, -559.42], [-3.86, 4.05, -559.38]], 0.022, 0.006) // off limb A
    twig([[-4.5, 4.85, -558.45], [-4.42, 4.45, -558.85], [-4.3, 4.12, -559.05], [-4.24, 3.9, -559.12]], 0.014, 0.006) // off the left spray
    twig([[-4.6, 4.35, -558.9], [-4.56, 4.15, -559.25], [-4.48, 3.95, -559.45]], 0.012, 0.005)
    /** pendant spray: fine rachis hanging `len` below the anchor, cards strung down it (panicles base-up, nodding sprigs) */
    // WINDOW-SPRIG (isolated window QA): the pendant cards hung up to 7 cm off their rachis, all within +/-0.6 rad of
    // the sightline yaw, so near the top right of the pane they read as flat parallel purple planes. Same `sv` draws in
    // the same order, same card count: cards ~15% smaller with a varied aspect, the card's own base (panicle foot /
    // sprig stem start) placed exactly on a point at most ~2 cm off the rachis, alternating yaw fans + staggered
    // tilt / roll from a deterministic per-card hash (no coplanar neighbours, no aligned rectangle edges), and dense
    // cluster cards swapped for loose sprigs. The projection tests (upper-sash sky kept) run on the final card.
    let hk = 0
    const hh = (i: number, s: number) => { const v = Math.sin(i * 39.346 + s * 11.135) * 43758.5453; return v - Math.floor(v) }
    const AN_PAN = new THREE.Vector3(0, -0.47, 0), AN_SPR = new THREE.Vector3(-0.42, -0.42, 0), _an = new THREE.Vector3()
    const hang = (ax: number, ay: number, az: number, len: number, n: number, drift: number) => {
      const end: V3 = [ax + drift, ay - len, az + U(-0.03, 0.03)]
      Sg(plain, [ax, ay, az], end, 0.006, BARK)
      for (let j = 0; j < n; j++, hk++) {
        const u = (j + U(0.2, 0.8)) / n, kind = sv()
        const jx = U(-0.07, 0.07), jz = U(-0.05, 0.05)
        const px = ax + (end[0] - ax) * u + jx * 0.25, py0 = ay + (end[1] - ay) * u, pz = az + (end[2] - az) * u + jz * 0.3
        const side = hk % 2 ? 1 : -1, h1 = hh(hk, 1), h2 = hh(hk, 2)
        const yaw = VY + side * (0.35 + 0.5 * h1) + U(-0.6, 0.6) * 0.4, rx = U(-0.3, 0.3) - side * 0.2 * (h2 - 0.3)
        if (kind < 0.12) {
          // drooping bipinnate frond tipped toward the eye
          const w = U(0.22, 0.3) * (0.8 + 0.12 * h2), cy = py0 - 0.04
          if (!clear(px, cy, pz, w) || !seen(px, cy, pz, w * 0.5)) continue
          bags.bloom.add(T.plane, xf(px, cy, pz, w, w * (0.42 + 0.16 * h1), 1, U(-0.3, 0.3), -Math.PI / 2 + U(0.6, 1.0), yaw), new THREE.Color(up(FRESHS)).multiplyScalar(U(0.95, 1.1)), 1, LEAFC)
          continue
        }
        const col = new THREE.Color(up(LAVS)).multiplyScalar(U(0.9, 1.04) - 0.08 * u)
        const pan = kind < 0.62, w0 = pan ? U(0.16, 0.24) * (1 - 0.25 * u) : U(0.18, 0.26), h0 = pan ? w0 * U(1.2, 1.45) : w0
        const rz0 = pan ? U(-0.45, 0.45) : U(-0.35, 0.35), flip = !pan && sv() < 0.5 ? -1 : 1
        const s = 0.8 + 0.12 * h1, w = w0 * s * (0.9 + 0.2 * h2), h = h0 * s * (1.1 - 0.2 * h2)
        const rz = pan ? Math.PI + rz0 * 0.85 : rz0 + (h2 - 0.5) * 0.7 // panicles nod base-up off the rachis
        const fl = pan && h1 > 0.5 ? -1 : flip
        _an.copy(pan ? AN_PAN : AN_SPR).applyMatrix4(xf(0, 0, 0, w * fl, h, 1, yaw, rx, rz))
        const cx = px - _an.x, cy = py0 - _an.y, cz = pz - _an.z // card base sits on the rachis point
        if (!clear(cx, cy, cz, Math.max(w, h)) || !seen(cx, cy, cz, h)) continue
        bags.bloom.add(T.plane, xf(cx, cy, cz, w * fl, h, 1, yaw, rx, rz), col, 1, pan ? PANC : SPRC)
      }
    }
    const sprays: [number, number, number, number, number, number][] = [
      [-3.62, 4.78, -559.36, 0.6, 5, -0.1], [-3.8, 4.4, -559.42, 0.55, 5, -0.04], // right of the pane (twig 1)
      [-4.42, 4.45, -558.86, 0.5, 5, 0.05], [-4.29, 4.1, -559.06, 0.38, 4, 0.03], // centre (twig 2)
      [-4.56, 4.15, -559.26, 0.4, 4, 0.06], [-4.59, 4.32, -558.95, 0.3, 3, 0.06], // left, by the jamb (twig 3)
    ]
    for (const [ax, ay, az, len, n, drift] of sprays) hang(ax, ay, az, len, n, drift)
    bakeLeftBark(vSV, 0.5) // LEFT-BARK-TONE: pendant twigs match limb A / the left spray they hang from
    blob(-4.1, FL + 0.038, -559.0, 1.0, 0.7, 0.1, 0.3) // faint dappled shade on the deck below
  }

  // ========== SASH-VIEW (PM t54): readable lavender spray behind the left UPPER sash glass ==========
  // QA: from the final hold (eye (0, py(-565) = 5, -565)) the upper pane (glass x -3.85..-2.95, visible y 4.93..5.44
  // between the meeting rail and the blind hem, z -560.3) looked through the opened wing wall onto the garden stems /
  // limb (dark trunk) and the far brick houses, with only tiny purple flecks. Its sightline wedge just past the
  // balcony line, at depth t = (z + 565) / 4.7 ~ 1.86 (z -556.1..-556.3): x -5.5..-7.2, y 4.9..5.8. A slender twig
  // leaves the left jacaranda's drooping limb (-5.6,6.2,-555.6 -> -5.0,5.6,-556.9) behind the right stile / blind
  // hem, arcs across the pane's upper band and carries pendant lavender sprays (nodding panicles + loose sprigs, the
  // odd fern frond) hanging into the middle of the glass. Every card is tested against the projection: its centre
  // lands on the upper glass, its top stays under y 5.34 on the pane (the sky / far band above is kept) and its foot
  // above the meeting rail. All geometry sits >= 3.8 m outside the glass, clear of the wing wall (x < -5.3 or past
  // the balcony line), the neighbour's balustrade / frieze / verandah roof (z > BAL + 0.2) and the fly-through path.
  // Own stream: `r`, `fq` and every other layout untouched; existing `plain` / `bloom` bags only (no new draws).
  {
    const sw = rng(64709), U = (a: number, b: number) => a + (b - a) * sw(), up = <E,>(a: readonly E[]) => a[Math.floor(sw() * a.length)]
    const BARK = '#85827c'
    const vSW = plain.p.length / 3 // LEFT-BARK-TONE: this block's `plain` geometry is twig / rachis bark only
    const LAVU = ['#b096e0', '#bea5ea', '#a68ad9', '#c9b2f0', '#b59ce6', '#ab90dd'] // light enough to read over trunk + brick
    const FRESHU = ['#7d9850', '#8aa652', '#6f8a45']
    const EZ = -565, EY = py(EZ), SZ = -560.3 // final hold eye (x 0) and the sash glass plane
    const onSash = (x: number, y: number, z: number) => { const k = (SZ - EZ) / (z - EZ); return [x * k, EY + (y - EY) * k] as const }
    /** card centre on the upper glass, top below the sky band, foot above the meeting rail */
    const seen = (x: number, y: number, z: number, h: number) => {
      const [sx, sy] = onSash(x, y, z), top = onSash(x, y + h * 0.5, z)[1], foot = onSash(x, y - h * 0.5, z)[1]
      return sx > -3.82 && sx < -2.98 && sy > 4.97 && top < 5.34 && foot > 4.9
    }
    const clear = (x: number, y: number, z: number, he: number) =>
      x + he < -5.3 && z - he > BAL + 0.2 && z + he < -555.4 && y - he > 4.3 && y + he < 6.2 && !nearPath(x, y, z, 1.4 + he)
    const VY = Math.atan2(-6.2, 8.75) // cards face along the eye -> spray sightline
    const twig = (pts: V3[], r0: number, r1: number) => {
      for (let k = 0; k < pts.length - 1; k++) Sg(plain, pts[k], pts[k + 1], r0 + ((r1 - r0) * k) / Math.max(1, pts.length - 2), BARK)
    }
    twig([[-5.33, 5.93, -556.185], [-5.62, 5.62, -556.22], [-5.98, 5.42, -556.26], [-6.42, 5.36, -556.28], [-6.85, 5.22, -556.3]], 0.016, 0.006)
    twig([[-5.98, 5.42, -556.26], [-6.18, 5.22, -556.17], [-6.27, 5.1, -556.13]], 0.01, 0.005)
    let hk = 0
    const hh = (i: number, s: number) => { const v = Math.sin(i * 27.619 + s * 13.471) * 43758.5453; return v - Math.floor(v) }
    const AN_PAN = new THREE.Vector3(0, -0.47, 0), AN_SPR = new THREE.Vector3(-0.42, -0.42, 0), _an = new THREE.Vector3()
    /** pendant spray: fine rachis hanging `len` below the anchor, cards hung by their own base on points along it */
    const hang = (ax: number, ay: number, az: number, len: number, n: number, drift: number) => {
      const end: V3 = [ax + drift, ay - len, az + U(-0.03, 0.03)]
      Sg(plain, [ax, ay, az], end, 0.005, BARK)
      for (let j = 0; j < n; j++, hk++) {
        const u = (j + U(0.2, 0.8)) / n, kind = sw()
        const px = ax + (end[0] - ax) * u + U(-0.02, 0.02), py0 = ay + (end[1] - ay) * u, pz = az + (end[2] - az) * u + U(-0.015, 0.015)
        const side = hk % 2 ? 1 : -1, h1 = hh(hk, 1), h2 = hh(hk, 2)
        const yaw = VY + side * (0.35 + 0.5 * h1) + U(-0.25, 0.25), rx = U(-0.3, 0.3) - side * 0.2 * (h2 - 0.3)
        if (kind < 0.1) {
          // drooping bipinnate frond tipped toward the eye
          const w = U(0.24, 0.32), cy = py0 - 0.04
          if (!clear(px, cy, pz, w * 0.5) || !seen(px, cy, pz, w * 0.4)) continue
          bags.bloom.add(T.plane, xf(px, cy, pz, w, w * (0.42 + 0.16 * h1), 1, U(-0.3, 0.3), -Math.PI / 2 + U(0.6, 1.0), yaw), new THREE.Color(up(FRESHU)).multiplyScalar(U(0.95, 1.1)), 1, LEAFC)
          continue
        }
        const pale = sw() < 0.08
        const col = new THREE.Color(pale ? '#dccff4' : up(LAVU)).multiplyScalar(U(0.95, 1.06) - 0.06 * u)
        const pan = kind < 0.6, w0 = pan ? U(0.2, 0.28) * (1 - 0.2 * u) : U(0.22, 0.3), h0 = pan ? w0 * U(1.2, 1.4) : w0
        const rz0 = pan ? U(-0.4, 0.4) : U(-0.35, 0.35)
        const w = w0 * (0.9 + 0.2 * h2), h = h0 * (1.1 - 0.2 * h2)
        const rz = pan ? Math.PI + rz0 * 0.85 : rz0 + (h2 - 0.5) * 0.7 // panicles nod base-up off the rachis
        const fl = (pan ? h1 > 0.5 : h1 > 0.45) ? -1 : 1
        _an.copy(pan ? AN_PAN : AN_SPR).applyMatrix4(xf(0, 0, 0, w * fl, h, 1, yaw, rx, rz))
        const cx = px - _an.x, cy = py0 - _an.y, cz = pz - _an.z // card base sits on the rachis point
        if (!clear(cx, cy, cz, Math.max(w, h) * 0.55) || !seen(cx, cy, cz, h)) continue
        bags.bloom.add(T.plane, xf(cx, cy, cz, w * fl, h, 1, yaw, rx, rz), col, 1, pan ? PANC : SPRC)
      }
    }
    const sprays: [number, number, number, number, number, number][] = [
      [-5.75, 5.55, -556.23, 0.42, 5, -0.05], [-6.05, 5.41, -556.26, 0.45, 6, -0.04], // right half of the pane
      [-6.42, 5.36, -556.28, 0.42, 6, -0.03], [-6.8, 5.23, -556.3, 0.36, 5, -0.02], // left half
      [-6.25, 5.12, -556.13, 0.3, 4, -0.03], // short spray off the side twig (centre)
    ]
    for (const [ax, ay, az, len, n, drift] of sprays) hang(ax, ay, az, len, n, drift)
    bakeLeftBark(vSW, 0.5) // LEFT-BARK-TONE: twigs match the limb they grow from
  }

  // ========== JACARANDA (right neighbour's garden, multi-trunk, leaning over the fence into the courtyard) ==========
  {
    const BARK = '#85827c' // grey base; COURT-BARK bakes grey-brown scaly variation + fork contact below
    // COURT-BARK (PM t47): this tree's bark read as uniform cement beside the approach trees. All of its bark (stems,
    // limbs, collars, roots, peduncles) lands in `plain` from `vBark` on; after the tree is built, a deterministic
    // position hash (no `r` draws) bakes scaly grey <-> brown plate tones, soft mottling, darker undersides, contact
    // darkening in the major forks (stem crotches + first two limb orders) and at the root crown into the vertex
    // colours. Same geometry and branch layout, no textures, no new draws.
    const vBark = plain.p.length / 3
    const forks: [THREE.Vector3, number][] = []
    // COURT-FORK (PM t47): major limbs were constant-radius pipes butting into each other with sliced flat caps.
    // Each limb / stem / root now tapers along its length (end radius ~ the child's start radius), its start is sunk
    // back inside the parent so the flat cap is buried, and every crotch gets a swollen ellipsoidal collar elongated
    // along the parent axis (slightly darker, like the bark wrinkle at a real fork). Same endpoints, same `r` draws
    // and order (no new random calls), existing `plain` bag only (no new draw calls).
    const BARKC = new THREE.Color(BARK), CROTCH = BARKC.clone().multiplyScalar(0.9)
    const LIMB = toTpl(new THREE.CylinderGeometry(0.36, 0.5, 1, 8, 1)) // end = 72% of start (child starts at 68%)
    const STEM = toTpl(new THREE.CylinderGeometry(0.37, 0.5, 1, 20, 12)) // FX52-BARK-TONE: finer stem (was 9 x 1) so ridges + plate tones have vertices
    const ROOT = toTpl(new THREE.CylinderGeometry(0.2, 0.5, 1, 7, 1))
    const COLLAR = toTpl(new THREE.SphereGeometry(0.5, 8, 5))
    /** tapered limb a -> b (start radius `rad`), start sunk into the parent so no sliced joint shows */
    const taper = (a: THREE.Vector3, b: THREE.Vector3, rad: number, t = LIMB, col: THREE.Color = BARKC) => {
      const d = b.clone().sub(a), L0 = d.length()
      if (L0 < 1e-4) return
      const a2 = a.clone().addScaledVector(d.divideScalar(L0), -Math.min(rad * 1.0, L0 * 0.3))
      plain.add(t, seg(a2, b, rad * 2), col)
    }
    /** organic crotch collar at `p`: ellipsoid swelling stretched along the parent direction `d` */
    const collar = (p: THREE.Vector3, d: THREE.Vector3, rad: number) =>
      plain.add(COLLAR, seg(p.clone().addScaledVector(d, -rad * 1.3), p.clone().addScaledVector(d, rad * 0.9), rad * 2), CROTCH)
    const tips: THREE.Vector3[] = []
    const limbs: [THREE.Vector3, THREE.Vector3, number][] = [] // for projected branch shadows
    const branch = (p: THREE.Vector3, d: THREE.Vector3, len: number, rad: number, depth: number) => {
      const e = p.clone().addScaledVector(d, len)
      if (nearPath(e.x, e.y, e.z, 1.7) || e.z < BAL + 0.3) { tips.push(p.clone()); return }
      const vL = plain.p.length / 3
      taper(p, e, rad)
      fx52Limb(vL, p, e, rad, 0.16) // FX52-BARK-TONE: branching tonal variation (no `r` draws)
      limbs.push([p.clone(), e.clone(), rad])
      if (depth === 0) { tips.push(e); return }
      collar(e, d, rad * 0.8) // fork collar the next limbs grow out of
      if (depth >= 3) forks.push([e.clone(), rad]) // COURT-BARK: major fork
      const kids = depth > 2 ? 3 : 2
      for (let k = 0; k < kids; k++) {
        const nd = d.clone().add(new THREE.Vector3(R(-0.7, 0.7), R(-0.05, 0.45), R(-0.6, 0.6))).normalize()
        branch(e, nd, len * R(0.62, 0.8), rad * 0.68, depth - 1)
      }
    }
    const base = new THREE.Vector3(8.4, 0, -553.6)
    // three thick grey stems from one root crown, splaying toward the courtyard
    const stems: THREE.Vector3[] = []
    for (const [dx, dz, h, rad] of [[-1.5, 0.3, 3.4, 0.26], [-0.5, -0.9, 3.8, 0.24], [0.3, 0.8, 3.1, 0.22]] as const) {
      const top = new THREE.Vector3(base.x + dx, h, base.z + dz)
      const foot = new THREE.Vector3(base.x + dx * 0.08, -0.1, base.z + dz * 0.08)
      const vS = plain.p.length / 3
      taper(foot, top, rad * 1.06, STEM) // swells slightly at the foot, ~0.78 rad at the crotch
      fx52Ridge(vS, foot, top, dx * 2.1 + dz * 3.7) // FX52-BARK-TONE: sculpted bark ridges up each stem
      collar(top, top.clone().sub(foot).normalize(), rad * 0.88) // crotch collar the leaders splay out of
      limbs.push([new THREE.Vector3(base.x, 0, base.z), top.clone(), rad])
      forks.push([top.clone(), rad]) // COURT-BARK: stem crotch
      stems.push(top)
    }
    // shared root crown where the three stems merge (lower half buried below the garden surface)
    plain.add(COLLAR, xf(base.x - 0.05, 0.12, base.z, 1.15, 0.7, 1.05), CROTCH)
    for (let k = 0; k < 6; k++) taper(new THREE.Vector3(base.x, 0.2, base.z), new THREE.Vector3(base.x + Math.cos(k * 1.1) * 0.75, 0.02, base.z + Math.sin(k * 1.1) * 0.6), 0.14, ROOT) // root flare
    const fork = new THREE.Vector3(base.x - 0.6, 3.4, base.z)
    const dirs = [[-0.75, 1, 0.25], [-0.5, 1, -0.4], [0.3, 1, 0.3], [-0.9, 0.7, 0.55], [0.1, 1, -0.6], [-0.95, 0.75, -0.2]] as const
    dirs.forEach((d, i) => branch(stems[i % 3], new THREE.Vector3(d[0], d[1], d[2]).normalize(), 2.5, 0.16, 4))
    const C = new THREE.Vector3(4.4, 8.2, -552.8), RAD = new THREE.Vector3(5.0, 2.8, 4.0)
    // natural jacaranda lavender (warmer, lighter violet rather than deep blue-purple)
    const purples = ['#a98bd8', '#b79ce2', '#9c7fd1', '#c3aae8', '#9277c9', '#b294dd']
    // cards keep the old blossom clearance envelope (centre margin 1.8 ~ ico edge 1.4) by their full half-extent
    const rightClear: Clear = (x, y, z, he) => !nearPath(x, y, z, Math.max(1.8, 1.4 + he)) && z - he > BAL + 0.3 && y - he > 3.3
    const place = (x: number, y: number, z: number, s: number, shell: number, leaf = 0.12, squash = 0.55) => {
      if (nearPath(x, y, z, 1.8) || z < BAL + 0.35 || y < 3.6) return false
      const lit = THREE.MathUtils.clamp((y - C.y) / RAD.y * 0.5 + 0.5 + (x - C.x) * 0.03, 0, 1)
      const col = new THREE.Color(pick(purples)).multiplyScalar(Math.min(1, 0.78 + 0.16 * shell + 0.14 * lit))
      const green = r() < leaf
      if (green) col.set(pick(['#556b34', '#4a5e2c', '#647a3a'])).multiplyScalar(0.7 + 0.3 * shell)
      const sx = s * R(0.9, 1.3), sy = s * R(squash, squash + 0.25), sz = s * R(0.9, 1.3) // same `r` draws, same order as before
      flora(x, y, z, sx, sy, sz, r() * 6.28, col, green, shell, rightClear)
      return true
    }
    // botanical depth: jacaranda flowers in terminal panicles, so blossoms clump into dense conical
    // trusses (darker at the base / canopy interior, bright lavender at the crowns) with gaps between
    const clusters: [THREE.Vector3, number][] = []
    const UP = new THREE.Vector3(0, 1, 0), XA = new THREE.Vector3(1, 0, 0)
    const panicle = (o: THREE.Vector3, out: THREE.Vector3, n: number, len: number) => {
      if (nearPath(o.x, o.y, o.z, 2.0) || o.z < BAL + 0.5 || o.y < 3.8) return
      const ax = out.clone().multiplyScalar(0.55).add(new THREE.Vector3(R(-0.25, 0.25), 1, R(-0.25, 0.25))).normalize()
      const p1 = ax.clone().cross(Math.abs(ax.y) < 0.9 ? UP : XA).normalize(), p2 = ax.clone().cross(p1)
      Sg(plain, [o.x - ax.x * 0.35, o.y - ax.y * 0.35, o.z - ax.z * 0.35], [o.x, o.y, o.z], 0.02, BARK) // peduncle
      let hits = 0
      for (let k = 0; k < n; k++) {
        const t = (k + r()) / n, rr = (1 - t * 0.8) * len * 0.34 * Math.sqrt(r()), a = r() * 6.28
        const q = o.clone().addScaledVector(ax, t * len).addScaledVector(p1, Math.cos(a) * rr).addScaledVector(p2, Math.sin(a) * rr)
        if (place(q.x, q.y, q.z, R(0.15, 0.26) * (1 - 0.4 * t), 0.62 + 0.38 * t, 0.03, 0.7)) hits++
      }
      if (hits > n / 3) clusters.push([o.clone().addScaledVector(ax, len * 0.4), len])
    }
    // loose fill (thinner than before so the trusses read as distinct clumps)
    for (let i = 0; i < 1500; i++) {
      const u = new THREE.Vector3(R(-1, 1), R(-1, 1), R(-1, 1))
      if (u.lengthSq() > 1 || u.lengthSq() < 0.01) { i--; continue }
      const shell = Math.pow(u.length(), 0.45)
      u.normalize().multiplyScalar(shell)
      const y = C.y + u.y * RAD.y * (u.y < 0 ? 0.6 : 1) // flatter umbrella underside
      place(C.x + u.x * RAD.x, y, C.z + u.z * RAD.z, R(0.32, 0.62), shell)
    }
    // trusses on the outer canopy shell (upper-biased, where the flowering wood is)
    for (let i = 0; i < 150; i++) {
      const u = new THREE.Vector3(R(-1, 1), R(-0.55, 1), R(-1, 1))
      if (u.lengthSq() < 0.05) { i--; continue }
      u.normalize()
      const sh = R(0.78, 1.0)
      const o = new THREE.Vector3(C.x + u.x * RAD.x * sh, C.y + u.y * RAD.y * sh * (u.y < 0 ? 0.6 : 1), C.z + u.z * RAD.z * sh)
      panicle(o, u, 9, R(0.55, 0.95))
    }
    for (const t of tips) {
      for (let k = 0; k < 4; k++) place(t.x + R(-0.6, 0.6), t.y + R(-0.2, 0.5), t.z + R(-0.6, 0.6), R(0.3, 0.5), 0.9)
      panicle(t, t.clone().sub(fork).setY(0).normalize(), 8, R(0.5, 0.8)) // terminal panicle on every branch tip
    }
    // owner 12/24: no dark canopy blobs
    false && blob(2.6, 0.112, -553.4, 9, 7, 0.28) // broad canopy shade over the courtyard
    blob(base.x, 0.09, base.z, 2.2, 2.2, 0.55)
    // fallen blossom carpet: courtyard pavers / planting bed / neighbour garden, footpath, kerb, road edge
    const surf = (z: number, x = 99) => (z < FENCE - 0.15 ? (x > -4.85 && x < 4.12 ? 0.104 : x >= 4.12 && x < 4.85 ? 0.12 : 0.08) : z < -547.4 ? 0.15 : z < -546.15 ? 0.12 : z < -545.85 ? 0.15 : 0.0)
    // branch shadows + dappled truss shade on the ground (canopy leans in from the right: shade thrown across the courtyard)
    {
      const SD = new THREE.Vector3(-0.3, -1, 0.1)
      const gnd = (p: THREE.Vector3) => new THREE.Vector3(p.x + SD.x * p.y, 0, p.z + SD.z * p.y)
      const shadeOK = (z: number) => z > BAL + 0.15 && z < -539 && Math.abs(z - FENCE) > 0.25
      for (const [a, b, rad] of limbs) {
        if (rad < 0.04) continue
        const A2 = gnd(a), B2 = gnd(b), dx = B2.x - A2.x, dz = B2.z - A2.z, Ln = Math.hypot(dx, dz)
        if (Ln < 0.05) continue
        const n = Math.max(1, Math.ceil(Ln / 0.45)), ang = Math.atan2(-dz, dx)
        for (let k = 0; k < n; k++) {
          const t = (k + 0.5) / n, x = A2.x + dx * t, z = A2.z + dz * t
          if (!shadeOK(z)) continue
          const h = a.y + (b.y - a.y) * t, w = rad * 2 * (1.3 + h * 0.07) // penumbra widens with height
          decal.add(T.plane, xf(x, surf(z, x) + 0.012, z, Ln / n + w * 0.4, w * 2.4, 1, 0, -Math.PI / 2, ang), '#000000', Math.min(0.34, 0.14 + rad * 0.8), LINE)
        }
      }
      for (const [c, len] of clusters) {
        const g = gnd(c)
        if (!shadeOK(g.z)) continue
        false && blob(g.x, surf(g.z, g.x) + 0.013, g.z, len * R(1.3, 1.9), len * R(1.0, 1.5), R(0.14, 0.22), r() * 6.28)
      }
    }
    // PETAL-SURFACE: the fallen petals / lilac patches were closed 6-sided cylinders (24 tris each, hidden undersides).
    // Each is now one upward-facing, gently cupped six-triangle fan on the same hexagonal footprint (old cylinder
    // vertices, radius s), rim at the old top height, centre dipped slightly; smooth cone normals keep the cup soft.
    // Single-sided (+y winding) so no underside shows. Layering: every patch (rim <= +0.0068) sits wholly below every
    // petal (centre >= +0.007); a tiny deterministic per-index lift (no `r` draws) keeps overlaps off a shared plane.
    // Same `r` draws in the same order, same counts, existing `foliage` bag.
    const PETAL: Tpl = (() => {
      const p: number[] = [], n: number[] = []
      const rim = (k: number) => { const t = (k / 6) * Math.PI * 2; return [0.5 * Math.sin(t), 0, 0.5 * Math.cos(t), Math.sin(t), Math.cos(t)] as const }
      for (let k = 0; k < 6; k++) {
        const a = rim(k), b = rim(k + 1)
        // template cone: centre (0,-1,0) up to the rim at y 0; normals are the cone's own (scaled correctly by the normal matrix)
        p.push(0, -1, 0, a[0], a[1], a[2], b[0], b[1], b[2])
        const la = Math.hypot(2, 1)
        n.push(0, 1, 0, (-2 * a[3]) / la, 1 / la, (-2 * a[4]) / la, (-2 * b[3]) / la, 1 / la, (-2 * b[4]) / la)
      }
      return { p, n, uv: new Array(36).fill(0), count: 18 }
    })()
    const lift = (i: number, k: number) => (((i * k) % 17) / 16) * 0.0008
    for (let i = 0; i < 1700; i++) {
      const a = r() * 6.28, rr = Math.abs(R(-1, 1) + R(-1, 1)) * 4.2
      const x = 3.5 + Math.cos(a) * rr * 1.15, z = -552.2 + Math.sin(a) * rr * 0.75
      if (z < BAL + 0.1 || z > -539 || (Math.abs(z - FENCE) < 0.2)) continue
      const s = R(0.025, 0.06)
      foliage.add(PETAL, xf(x, surf(z, x) + 0.009 + lift(i, 7), z, s * 2, 0.002, s * 2), pick(purples))
    }
    // PETAL-DEPTH (PM t47): the 90 larger lilac patches read as flat, translucent-looking purple discs (hard hexagonal
    // outline on the pavers / garden). Each keeps its exact `r` draws (x, z, size, colour, same order, same skips) and
    // its 6-triangle budget, but becomes a broken drift of three fallen florets scattered over the old footprint: two-
    // triangle kites (narrow darker tube end, flared asymmetric lip, slight bend + cup), each seated on the surface
    // under its own position. Scatter / shape / tone jitter runs on its own stream `pd` (`r` untouched). Layering kept:
    // every kite stays in the old patch band (<= +0.0068), below every small petal (>= +0.007). Existing `foliage` bag.
    const pd = rng(47231), D = (a: number, b: number) => a + (b - a) * pd(), I4 = new THREE.Matrix4()
    for (let i = 0; i < 90; i++) {
      const x = 3.5 + R(-4.5, 5), z = -552.2 + R(-4.5, 4.5)
      if (z < BAL + 0.2 || Math.abs(z - FENCE) < 0.3) continue
      const s = R(0.12, 0.35)
      const pc = new THREE.Color(pick(purples)).multiplyScalar(0.85)
      const a0 = pd() * 6.28
      for (let j = 0; j < 3; j++) {
        const a = a0 + (j * 6.28) / 3 + D(-0.9, 0.9), rr = s * (0.2 + 0.75 * Math.sqrt(pd()))
        const px = x + Math.cos(a) * rr, pz = z + Math.sin(a) * rr * 0.85
        const len = D(0.06, 0.1) * (0.85 + s * 0.6), yaw = D(0, 6.28), cs = Math.cos(yaw), sn = Math.sin(yaw)
        const wl = len * D(0.3, 0.45), wr = len * D(0.24, 0.4), m = D(0.55, 0.72), bend = D(-0.12, 0.12) * len, skew = D(-0.08, 0.08) * len
        const tint = D(0.9, 1.08)
        if (pz < BAL + 0.15 || Math.abs(pz - FENCE) < 0.22) continue // jitter drawn first: `pd` stays in step
        const y0 = surf(pz, px) + 0.005 + lift(i, 5) + j * 0.0003, cup = 0.0004
        const W = (u: number, v: number, h: number): V3 => [px + cs * u - sn * v, y0 + h, pz + sn * u + cs * v]
        const pB = W(-len * 0.5, 0, 0), pT = W(len * 0.5, bend, 0), pL = W(len * (m - 0.5), wl, cup), pR = W(len * (m - 0.5) + skew, -wr, cup)
        const p: number[] = [], n: number[] = [], tone: number[] = []
        const tri = (va: V3, vb: V3, vc: V3, ta: number, tb: number, tc: number) => {
          const ux = vb[0] - va[0], uy = vb[1] - va[1], uz = vb[2] - va[2], wx = vc[0] - va[0], wy = vc[1] - va[1], wz = vc[2] - va[2]
          let nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx
          if (ny < 0) { [vb, vc] = [vc, vb]; [tb, tc] = [tc, tb]; nx = -nx; ny = -ny; nz = -nz } // face +y (single-sided)
          const l = Math.hypot(nx, ny, nz) || 1
          for (const v of [va, vb, vc]) { p.push(v[0], v[1], v[2]); n.push(nx / l, ny / l, nz / l) }
          tone.push(ta, tb, tc)
        }
        tri(pB, pL, pT, 0.8, 1, 0.95)
        tri(pB, pT, pR, 0.8, 0.95, 1)
        const v0 = foliage.p.length / 3
        foliage.add({ p, n, uv: new Array((p.length / 3) * 2).fill(0), count: p.length / 3 }, I4, pc.clone().multiplyScalar(tint))
        const Cf = foliage.c
        for (let k = 0; k < tone.length; k++) { const o = (v0 + k) * 3; Cf[o] *= tone[k]; Cf[o + 1] *= tone[k]; Cf[o + 2] *= tone[k] }
      }
    }
    // COURT-BARK bake (only this tree's bark: `plain` from vBark on; nothing else enters `plain` in this block)
    {
      const P = plain.p, Nn = plain.n, Cb = plain.c, ss = THREE.MathUtils.smoothstep
      const hsh = (a: number, b: number, c: number) => { const v = Math.sin(a * 127.1 + b * 311.7 + c * 74.7) * 43758.5453; return v - Math.floor(v) }
      for (let i = vBark; i < P.length / 3; i++) {
        const x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2]
        // scaly plates: ~14 cm cells share one grey <-> brown tone, plus fine flake jitter and broad soft mottling
        const plate = hsh(Math.floor(x / 0.14), Math.floor(y / 0.14), Math.floor(z / 0.14))
        const flake = hsh(x * 7.3, y * 5.1, z * 6.7)
        const mott = 1 + 0.05 * Math.sin(x * 2.3 + y * 1.7) * Math.sin(z * 1.9 - y * 2.9)
        const tone = (0.86 + 0.2 * plate + 0.07 * (flake - 0.5)) * mott
        // contact darkening in the major forks (radial falloff scaled by the limb radius)
        let fk = 1
        for (const [p, rad] of forks) {
          const w = rad * 1.6, d = Math.hypot(x - p.x, y - p.y, z - p.z)
          if (d < w * 3) fk = Math.min(fk, 1 - 0.32 * Math.exp(-((d / w) ** 2)))
        }
        const under = Nn[i * 3 + 1] < -0.3 ? 0.92 : 1 // limb / collar undersides
        const ground = 0.62 + 0.38 * ss(y, -0.05, 0.9) // root crown contact
        const f = tone * fk * under * ground, warm = plate * (0.7 + 0.3 * flake)
        Cb[i * 3] *= f * (1.0 + 0.08 * warm)
        Cb[i * 3 + 1] *= f * (0.99 + 0.02 * warm)
        Cb[i * 3 + 2] *= f * (0.97 - 0.09 * warm)
      }
    }
  }

  // (former neighbour-garden eucalypts removed: those three front gardens now hold mature jacarandas, built in
  // the JACARANDA AVENUES block on its own seed. Burn exactly the random draws the gums used so the shared
  // stream `r` - and every later layout - is unchanged.)
  {
    for (const [bx, bz, h, lean] of [[-8.9, -553.4, 11, 0.6], [13.4, -553.6, 11.5, -0.4], [-21.5, -553.0, 12, -0.4]] as const) {
      for (let k = 0; k < 4; k++) {
        const a = k * 1.7 + r(), ex = bx + lean + Math.cos(a) * R(1.2, 2.2), ey = h * R(0.75, 0.92), ez = bz + Math.sin(a) * R(0.8, 1.6)
        for (let i = 0; i < 26; i++) {
          const x = ex + R(-1.4, 1.4), y = ey + R(-0.6, 1.2), z = ez + R(-1.2, 1.2)
          if (nearPath(x, y, z, 2) || z < BAL + 0.4) continue
          r(); r(); r(); r(); r() // 3x R() scale + pick() colour + yaw
        }
      }
      for (let i = 0; i < 36; i++) r() // 6 shade blobs x (5x R() + yaw)
    }
  }

  // ========== POWER POLES, WIRES, STREET LIGHT, CARS, BINS ==========
  {
    const PZ = -546.55, poles = [-65, -41, -17, 17, 41, 65]
    const WIRE = '#1b1b1b', wz = [-545.8, -546.3, -546.8, -547.3]
    for (const x of poles) {
      Cy(plain, x, 5.5, PZ, 0.15, 11, '#6a5d4e', T.cyl6)
      A(plain, x - 0.07, x + 0.07, 10.25, 10.37, PZ + 1.2, PZ - 1.2, '#5a4e40')
      // insulators seated on the crossarm top (10.37), tops still at 10.54 under the wires (10.55)
      for (const z of wz) Cy(plain, x, 10.455, z, 0.035, 0.17, '#8c8f88')
      Cy(metal, x, 8.25, PZ, 0.17, 0.25, '#3c3d3f')
      // yellow plate mounted on a back strap: band round the pole + backing bracket from inside the pole to the plate back
      Cy(metal, x, 2.45, PZ, 0.158, 0.04, '#55585b', T.cyl6)
      A(metal, x - 0.05, x + 0.05, 2.38, 2.52, PZ + 0.1, PZ + 0.161, '#55585b')
      A(plain, x - 0.25, x + 0.25, 2.3, 2.6, PZ + 0.16, PZ + 0.18, '#d9c94a')
      blob(x, 0.155, PZ, 0.6, 0.6, 0.45)
    }
    const sag = (a: V3, b: V3, s: number, n: number) => {
      return // owner 12/24: no overhead wires
      for (let i = 0; i < n; i++) {
        const t0 = i / n, t1 = (i + 1) / n
        const p = (t: number): V3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t - s * 4 * t * (1 - t), a[2] + (b[2] - a[2]) * t]
        Sg(plain, p(t0), p(t1), 0.012, WIRE, T.cyl6)
      }
    }
    for (let i = 0; i < poles.length - 1; i++) {
      for (const z of wz) sag([poles[i], 10.55, z], [poles[i + 1], 10.55, z], 0.65, 14)
      sag([poles[i], 8.25, PZ], [poles[i + 1], 8.25, PZ], 0.5, 14) // aerial bundled cable (min y ~7.75; camera y ~5.1 here)
    }
    // service drops to parapets
    for (const [px, hx] of [[17, 4.4], [17, 14.0], [-17, -10.5], [-17, -20.0], [41, 32.0], [-41, -38.0]] as const)
      sag([px, 8.2, PZ], [hx, 8.0, FZ + 0.05], 0.35, 10)
    // street light arm on pole -17
    // LAMP-HOUSING: the head read as a plain box with an exposed glow strip. Now a pole saddle (clamp band + mounting
    // plate on the lane face of the pole), the outreach arm seated on that plate, a short diagonal support brace from
    // a lower clamp collar up to the arm, a slip-fitter spigot into a tapered luminaire (full section at the rear,
    // narrowing in plan and dropping its top line toward the nose, flat underside), and the lamp lens recessed 1 cm up
    // inside a dark bezel rim under the housing. Undersides shaded in the vertex colours. Existing `metal` / `glow`
    // bags only (no new draws), no dynamic light, no `r` draws. All at y > 8.4, far above the camera path.
    {
      const LX = -17, HSG = '#8c8f92', SAD = '#7c7f82', RIM = '#4f5256'
      const vLamp = metal.p.length / 3
      // pole saddle: clamp band round the pole + mounting plate on the +z face, bolts through the plate
      Cy(metal, LX, 8.9, PZ, 0.172, 0.24, SAD)
      for (const y of [8.8, 9.0]) Cy(metal, LX, y, PZ, 0.178, 0.025, SAD) // band lips
      A(metal, LX - 0.08, LX + 0.08, 8.76, 9.06, PZ + 0.12, PZ + 0.2, SAD) // mounting plate (back buried in the band)
      for (const sx of [-1, 1]) for (const y of [8.8, 9.02]) Bx(metal, LX + sx * 0.05, y, PZ + 0.205, 0.022, 0.022, 0.012, '#5a5d61')
      // outreach arm from the plate to the housing spigot
      Sg(metal, [LX, 8.92, PZ + 0.18], [LX, 9.18, PZ + 2.12], 0.04, HSG)
      // short support brace: lower clamp collar (above the aerial-cable bracket) up to the arm
      Cy(metal, LX, 8.5, PZ, 0.168, 0.08, SAD)
      Sg(metal, [LX, 8.5, PZ + 0.15], [LX, 9.02, PZ + 0.95], 0.02, HSG)
      Cy(metal, LX, 9.02, PZ + 0.95, 0.03, 0.05, SAD, T.cyl6) // brace knuckle under the arm
      // slip-fitter spigot easing the arm into the housing rear
      Sg(metal, [LX, 9.165, PZ + 1.98], [LX, 9.18, PZ + 2.1], 0.055, SAD)
      // tapered luminaire: unit box with the nose end (+z) narrowed in plan and its top dropped (flat underside)
      const LUM: Tpl = (() => {
        const g = new THREE.BoxGeometry(1, 1, 1).toNonIndexed(), p = g.attributes.position
        for (let i = 0; i < p.count; i++) if (p.getZ(i) > 0) { p.setX(i, p.getX(i) * 0.62); if (p.getY(i) > 0) p.setY(i, -0.05) }
        g.computeVertexNormals()
        const t = toTpl(g)
        g.dispose()
        return t
      })()
      const HY0 = 9.09, HL = 0.62, HZ = PZ + 2.36
      metal.add(LUM, xf(LX, HY0 + 0.08, HZ, 0.3, 0.16, HL), HSG)
      // recessed lens: dark bezel rim hanging 2 cm under the flat underside, lens set 1 cm up inside it
      const RZ0 = PZ + 2.08, RZ1 = PZ + 2.6, RX0 = 0.1, RW = 0.015, RY0 = HY0 - 0.02, RY1 = HY0 + 0.002
      for (const sx of [-1, 1]) A(metal, LX + sx * RX0, LX + sx * (RX0 - RW), RY0, RY1, RZ0, RZ1, RIM)
      for (const [za, zb] of [[RZ0, RZ0 + RW], [RZ1 - RW, RZ1]] as const) A(metal, LX - RX0, LX + RX0, RY0, RY1, za, zb, RIM)
      A(glow, LX - 0.085, LX + 0.085, HY0 - 0.012, HY0 - 0.008, RZ0 + RW + 0.005, RZ1 - RW - 0.005, '#fff0d0')
      {
        const N = metal.n, C = metal.c
        for (let i = vLamp; i < metal.p.length / 3; i++) {
          const ny = N[i * 3 + 1], k = ny < -0.5 ? 0.62 : ny > 0.5 ? 1.04 : 0.86
          C[i * 3] *= k; C[i * 3 + 1] *= k; C[i * 3 + 2] *= k
        }
      }
    }
    // parked cars (local x forward)
    // CAR-PROFILE: the cars read as square full-width stacked boxes. Shared local-frame templates (built once, reused by
    // every car): the lower body is the side silhouette (vertical bumper faces, sloping bonnet up to the cowl, flat
    // waist, short boot deck) with true semicircular wheel-arch notches cut out of its foot, extruded across the width
    // with a rounded 3-step bevel - so the shoulders tuck in toward the waist, the bonnet / boot corners are rounded in
    // plan and the arch lips roll. The greenhouse is a tapered frustum (raked screens, tumblehome narrowing to the roof)
    // in the dark glass, capped by a matching tapered roof skin and a B-pillar band in body colour. Undersides and arch
    // liners are shaded dark in the vertex colours. Same placements, same `metal` / `glass` / `plain` / `glow` / `decal`
    // bags (no new draws), no `r` draws; plain unbadged bodies, no plates or lettering.
    /** convex hexahedron from a bottom section [xFront, xRear, halfWidth] at yb to a top section at yt (outward winding) */
    const carHex = (b: V3, t: V3, yb: number, yt: number): Tpl => {
      const v: V3[] = [
        [b[1], yb, -b[2]], [b[0], yb, -b[2]], [b[0], yb, b[2]], [b[1], yb, b[2]],
        [t[1], yt, -t[2]], [t[0], yt, -t[2]], [t[0], yt, t[2]], [t[1], yt, t[2]],
      ]
      const cen = v.reduce((a, q) => [a[0] + q[0] / 8, a[1] + q[1] / 8, a[2] + q[2] / 8] as V3, [0, 0, 0] as V3)
      const p: number[] = [], n: number[] = []
      for (const f of [[0, 1, 2, 3], [4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]]) {
        const [a, b2, c, d] = f.map((i) => V(v[i]))
        const nn = b2.clone().sub(a).cross(c.clone().sub(a)).normalize()
        const fc = a.clone().add(b2).add(c).add(d).multiplyScalar(0.25)
        const q = nn.dot(fc.sub(V(cen))) < 0 ? [a, d, c, b2] : [a, b2, c, d]
        if (q[1] === d) nn.negate()
        for (const [i, j, k] of [[0, 1, 2], [0, 2, 3]]) for (const w of [q[i], q[j], q[k]]) { p.push(w.x, w.y, w.z); n.push(nn.x, nn.y, nn.z) }
      }
      return { p, n, uv: new Array((p.length / 3) * 2).fill(0), count: p.length / 3 }
    }
    const CAR_BODY: Tpl = (() => {
      const BT = 0.12, BS = 0.07, D = 1.78 - 2 * BT, AR = 0.44, AY = 0.36 // bevel depth / size, core width, arch radius, sill line
      const pts = [new THREE.Vector2(-2.08, AY)]
      for (const ax of [-1.38, 1.38]) for (let k = 0; k <= 10; k++) {
        const a = Math.PI * (1 - k / 10) // over the top of each wheel, rear to front
        pts.push(new THREE.Vector2(ax + AR * Math.cos(a), AY + AR * Math.sin(a)))
      }
      for (const [px, py0] of [[2.08, AY], [2.08, 0.72], [1.98, 0.82], [1.2, 0.9], [0.8, 0.93], [-1.6, 0.95], [-1.98, 0.92], [-2.08, 0.84]])
        pts.push(new THREE.Vector2(px, py0)) // nose, bonnet to the cowl, waist, boot deck, tail
      const g = new THREE.ExtrudeGeometry(new THREE.Shape(pts), { depth: D, bevelEnabled: true, bevelThickness: BT, bevelSize: BS, bevelSegments: 3, curveSegments: 1 })
      g.translate(0, 0, -D / 2)
      const tp = toTpl(g)
      g.dispose()
      return tp
    })()
    const CAR_CABIN = carHex([0.8, -1.62, 0.77], [-0.05, -1.28, 0.6], 0.98, 1.42) // greenhouse: raked screens + tumblehome
    const CAR_ROOF = carHex([0.078, -1.338, 0.635], [-0.06, -1.26, 0.585], 1.36, 1.46) // roof skin hugging the cabin top
    // CAR-GLAZING: the greenhouse read as one solid dark slab down both sides. The cabin frustum is now body colour
    // (A / B / C pillars, belt seal and roof rails come from it), and the glazing is six separate flat panes lying on
    // its faces 4 mm proud, each inset from the face edges: a raked windscreen and rear window between thin A / C
    // pillars, and per side a front door glass and a rear door glass split by a slim B pillar, the rear one stopping
    // short of a broader C pillar that follows the rear-screen rake. Pane tops tuck under the roof skin. Replaces the
    // old B-pillar band: same triangle count (cabin 12 + panes 12 = old glass cabin 12 + band 12), no new draws.
    const CAR_GLASS: Tpl = (() => {
      const b0 = 0.8, b1 = -1.62, bw = 0.77, t0 = -0.05, t1 = -1.28, tw = 0.6, yb = 0.98, yt = 1.42, O = 0.004
      const lv = (a: number, b: number, v: number) => a + (b - a) * v
      const yA = (v: number) => lv(yb, yt, v), wA = (v: number) => lv(bw, tw, v)
      const p: number[] = [], n: number[] = []
      /** planar pane, offset O along its outward normal, wound to face outward */
      const pane = (q: V3[], nr: THREE.Vector3) => {
        const nn = nr.clone().normalize(), Q = q.map((v) => V(v).addScaledVector(nn, O))
        const f = Q[1].clone().sub(Q[0]).cross(Q[2].clone().sub(Q[0])).dot(nn) < 0 ? [Q[0], Q[3], Q[2], Q[1]] : Q
        for (const i of [0, 1, 2, 0, 2, 3]) { p.push(f[i].x, f[i].y, f[i].z); n.push(nn.x, nn.y, nn.z) }
      }
      // windscreen (A pillars 7.5 cm, cowl seal below, header under the roof skin)
      const ws = (v: number, s: number): V3 => [lv(b0, t0, v), yA(v), s * (wA(v) - 0.075)]
      pane([ws(0.05, -1), ws(0.05, 1), ws(0.88, 1), ws(0.88, -1)], new THREE.Vector3(yt - yb, b0 - t0, 0))
      // rear window (C pillars 10 cm)
      const rw = (v: number, s: number): V3 => [lv(b1, t1, v), yA(v), s * (wA(v) - 0.1)]
      pane([rw(0.07, -1), rw(0.07, 1), rw(0.88, 1), rw(0.88, -1)], new THREE.Vector3(-(yt - yb), t1 - b1, 0))
      // side glass: front door (A pillar edge follows the screen rake) | B pillar x -0.36..-0.47 | rear door | C pillar
      const V0 = 0.06, V1 = 0.86, AP = 0.08, CP = 0.2
      for (const s of [-1, 1]) {
        const sd = (x: number, v: number): V3 => [x, yA(v), s * wA(v)]
        const nr = new THREE.Vector3(0, -(tw - bw), s * (yt - yb))
        pane([sd(lv(b0, t0, V0) - AP, V0), sd(-0.36, V0), sd(-0.36, V1), sd(lv(b0, t0, V1) - AP, V1)], nr)
        pane([sd(-0.47, V0), sd(lv(b1, t1, V0) + CP, V0), sd(lv(b1, t1, V1) + CP, V1), sd(-0.47, V1)], nr)
      }
      return { p, n, uv: new Array((p.length / 3) * 2).fill(0), count: p.length / 3 }
    })()
    // CAR-WHEELS: the wheels were 12-sided solid cylinders with a flat silver disk standing proud of the body side, and
    // the open arch notch showed straight under the car. Wheel-local templates (axle along +y = outward, centre at the
    // origin), rotated by rx = s * pi/2 so the axle runs across the car (local z) with the outer face toward each side:
    // a 22-sided tyre (tread + outer sidewall annulus + closed inner face), a dark rim recess (inward barrel + face 3.5 cm
    // below the sidewall), a small hub and, on the near cars only, five restrained radial spokes + a thin rim lip that
    // stay inset below the tyre face. Tyre centre sits 5 mm below its radius (loaded contact patch on the road, y 0), its
    // outer face ~3 cm inside the body side, and a dark wheelhouse liner closes each arch at the tyre's inner face.
    // Existing `plain` / `metal` bags only (no new draws), no `r` draws.
    const cat = (...ts: Tpl[]): Tpl => {
      const p: number[] = [], n: number[] = []
      for (const t of ts) for (let i = 0; i < t.count * 3; i++) { p.push(t.p[i]); n.push(t.n[i]) }
      return { p, n, uv: new Array((p.length / 3) * 2).fill(0), count: p.length / 3 }
    }
    const WTR = 0.33, WTW = 0.22, WRR = 0.235, WRD = 0.035, WFACE = WTW / 2 - WRD, WSEG = 22
    const TYRE = cat(
      toTpl(new THREE.CylinderGeometry(WTR, WTR, WTW, WSEG, 1, true)), // tread
      toTpl(new THREE.RingGeometry(WRR, WTR, WSEG).rotateX(-Math.PI / 2).translate(0, WTW / 2, 0)), // outer sidewall
      toTpl(new THREE.CircleGeometry(WTR, WSEG).rotateX(Math.PI / 2).translate(0, -WTW / 2, 0)), // inner face
    )
    const RIM_WELL = cat(
      inward(toTpl(new THREE.CylinderGeometry(WRR, WRR, WRD, WSEG, 1, true).translate(0, WTW / 2 - WRD / 2, 0))), // recess barrel
      toTpl(new THREE.CircleGeometry(WRR, WSEG).rotateX(-Math.PI / 2).translate(0, WFACE, 0)), // dark rim face
    )
    const HUB = toTpl(new THREE.CylinderGeometry(0.05, 0.058, 0.02, 12, 1).translate(0, WFACE + 0.01, 0))
    const SPOKES = cat(
      toTpl(new THREE.RingGeometry(WRR - 0.02, WRR - 0.003, WSEG).rotateX(-Math.PI / 2).translate(0, WFACE + 0.004, 0)), // rim lip
      ...[0, 1, 2, 3, 4].map((k) => toTpl(new THREE.BoxGeometry(0.175, 0.012, 0.034).translate(0.1375, WFACE + 0.008, 0).rotateY((k * 2 * Math.PI) / 5))),
    )
    const car = (x: number, z: number, yaw: number, col: string) => {
      const C = L(xf(x, 0, z, 1, 1, 1, yaw))
      const near = Math.abs(x) < 20 // CAR-WHEELS: spokes only where the fly-through passes close
      const vCar = metal.p.length / 3
      C.t(metal, CAR_BODY, 0, 0, 0, 1, 1, 1, col)
      C.t(metal, CAR_ROOF, 0, 0, 0, 1, 1, 1, col)
      C.t(metal, CAR_CABIN, 0, 0, 0, 1, 1, 1, col) // CAR-GLAZING: body-colour pillars / frame round the panes
      { // undersides + wheel-arch liners in shade
        const N = metal.n, Cc = metal.c
        for (let i = vCar; i < metal.p.length / 3; i++) {
          const ny = N[i * 3 + 1], k = ny < -0.3 ? 0.3 : ny < 0.2 ? 0.94 : 1
          Cc[i * 3] *= k; Cc[i * 3 + 1] *= k; Cc[i * 3 + 2] *= k
        }
      }
      C.t(glass, CAR_GLASS, 0, 0, 0, 1, 1, 1, '#1c2228')
      for (const s of [-1, 1]) for (const t of [-1, 1]) {
        const wx = t * 1.38, wy = WTR - 0.005, wz = s * 0.755, rx = (s * Math.PI) / 2 // axle along local z, outer face +-0.865
        C.t(plain, TYRE, wx, wy, wz, 1, 1, 1, '#151515', 0, rx)
        C.t(plain, RIM_WELL, wx, wy, wz, 1, 1, 1, '#1b1c1e', 0, rx)
        C.t(metal, HUB, wx, wy, wz, 1, 1, 1, '#7d8085', 0, rx)
        if (near) C.t(metal, SPOKES, wx, wy, wz, 1, 1, 1, '#9a9da2', 0, rx)
        C.box(plain, wx, 0.585, s * 0.62, 0.9, 0.45, 0.02, '#0d0d0e') // wheelhouse liner (edges buried in the body)
      }
      for (const s of [-1, 1]) C.box(glow, 2.14, 0.66, s * 0.6, 0.04, 0.12, 0.3, '#f0eee6')
      for (const s of [-1, 1]) C.box(glow, -2.15, 0.76, s * 0.6, 0.04, 0.1, 0.28, '#8a1d18')
      C.box(metal, 0, 0.3, 0, 3.9, 0.12, 1.3, '#1a1a1a') // underbody between the wheels (arches stay open)
      blob(x, 0.006, z, 5, 2.4, 0.65, yaw)
    }
    // wheelie bins on the kerb
    // BIN-PROFILE (T44): the bins read as two stacked cuboids with no wheels. Each is now a tapered body (narrow foot
    // flaring to the rim, via the shared carHex frustum) over a set-back lower block that leaves a wheel well under a
    // rear overhang; two small tyres (scaled car TYRE / RIM_WELL / HUB templates) sit on a through-axle, their outer
    // faces ~1 cm inside the body sides (recessed). The lid keeps its old footprint with a front grab lip, and a
    // moulded rear handle flange + rolled grip sit under a row of hinge knuckles. Local frame: +x toward the lane (lid
    // opens to the road), handle / wheels toward the property; every part stays inside the old lid footprint
    // (x +-0.31, z -547.85..-548.65), so the walking width of the footpath is unchanged. Undersides, wheel well and
    // foot shading baked into vertex colours. Existing `plain` / `metal` / `decal` bags only, no `r` draws.
    const BIN_UP = carHex([0.29, -0.3, 0.245], [0.35, -0.35, 0.29], 0.36, 1.045) // main tapered body
    const BIN_LO = carHex([0.27, -0.15, 0.233], [0.288, -0.168, 0.243], 0.19, 0.365) // lower block ahead of the wheel well
    const BODY = '#2d5a3a', BODYD = new THREE.Color(BODY).multiplyScalar(0.82)
    const WK = 0.1 / WTR, WA = 0.055 / WTW // wheel radius 10 cm, tyre width 5.5 cm
    for (const [x, lid] of [[-8.6, '#c43a2a'], [-7.9, '#e4c63a'], [8.2, '#c43a2a'], [20.5, '#3f7a3a'], [21.2, '#c43a2a']] as const) {
      const B = L(xf(x, 0, -548.25, 1, 1, 1, -Math.PI / 2))
      const vBin = plain.p.length / 3
      B.t(plain, BIN_UP, 0, 0, 0, 1, 1, 1, BODY)
      B.t(plain, BIN_LO, 0, 0, 0, 1, 1, 1, BODY)
      B.box(plain, 0.22, 0.17, 0, 0.08, 0.04, 0.32, BODYD) // front foot on the paving
      // rear handle: moulded flange under the hinge + rolled grip along its foot
      B.box(plain, -0.365, 0.995, 0, 0.04, 0.07, 0.5, BODYD)
      B.t(plain, T.cyl, -0.38, 0.955, 0, 0.036, 0.46, 0.036, BODYD, 0, Math.PI / 2)
      const vLid = plain.p.length / 3
      shadePlain(vBin, (_x, y, _z, _nx, ny, nz) => (ny < -0.5 ? 0.45 : 1) * (nz < -0.5 && y < 0.37 ? 0.6 : 1) * (0.8 + 0.2 * THREE.MathUtils.smoothstep(y, 0.15, 0.5)))
      // lid: same footprint as before, front grab lip, hinge knuckles alternating lid / body along the rear
      B.box(plain, 0.015, 1.07, 0, 0.77, 0.05, 0.62, lid)
      B.box(plain, 0.3925, 1.03, 0, 0.015, 0.06, 0.6, lid)
      for (let k = 0; k < 5; k++) B.t(plain, T.cyl, -0.375, 1.07, -0.2 + k * 0.1, 0.04, 0.09, 0.04, k % 2 ? lid : BODYD, 0, Math.PI / 2)
      shadePlain(vLid, (_x, _y, _z, _nx, ny) => (ny < -0.5 ? 0.6 : ny > 0.5 ? 1 : 0.88))
      // recessed wheels on a through-axle under the rear overhang
      B.t(plain, T.cyl, -0.27, 0.247, 0, 0.03, 0.44, 0.03, '#2a2b2c', 0, Math.PI / 2)
      for (const s of [-1, 1]) {
        const rx = (s * Math.PI) / 2
        B.t(plain, TYRE, -0.27, 0.247, s * 0.195, WK, WA, WK, '#151515', 0, rx)
        B.t(plain, RIM_WELL, -0.27, 0.247, s * 0.195, WK, WA, WK, '#1b1c1e', 0, rx)
        B.t(metal, HUB, -0.27, 0.247, s * 0.195, WK, WA, WK, '#55585c', 0, rx)
      }
      blob(x, 0.156, -548.25, 0.9, 0.9, 0.5)
    }
  }

  // BLOOM-DENSITY: every jacaranda carries far more blossom. Each lavender card (6 vertices) gets extra copies turned about the
  // vertical and scattered around it, a little lower on average so the trusses hang; own random stream, leaf / hedge cards untouched.
  {
    const b = bags.bloom, n0 = b.p.length / 3, dr = rng(4242), EXTRA = 2
    const cy = (i: number, ang: number, ox: number, oy: number, oz: number, cx: number, cz: number, k: number, tone: number) => {
      const co = Math.cos(ang), si = Math.sin(ang), x = b.p[i * 3] - cx, z = b.p[i * 3 + 2] - cz, nx = b.n[i * 3], nz = b.n[i * 3 + 2]
      b.p.push(cx + (x * co + z * si) * k + ox, b.p[i * 3 + 1] + oy, cz + (-x * si + z * co) * k + oz)
      b.n.push(nx * co + nz * si, b.n[i * 3 + 1], -nx * si + nz * co)
      b.u.push(b.u[i * 2], b.u[i * 2 + 1]); b.c.push(b.c[i * 3] * tone, b.c[i * 3 + 1] * tone, b.c[i * 3 + 2] * tone)
    }
    if (n0 % 6 === 0) for (let v = 0; v < n0; v += 6) {
      const r0 = b.c[v * 3], g0 = b.c[v * 3 + 1], b0 = b.c[v * 3 + 2]
      if (!(b0 > g0 * 1.1 && r0 > g0 * 0.85)) continue // lavender only
      let cx = 0, cz = 0
      for (let j = 0; j < 6; j++) { cx += b.p[(v + j) * 3] / 6; cz += b.p[(v + j) * 3 + 2] / 6 }
      for (let e = 0; e < EXTRA; e++) {
        const ang = dr() * 6.283, ox = (dr() - 0.5) * 0.8, oy = (dr() - 0.62) * 0.6, oz = (dr() - 0.5) * 0.8, k = 0.8 + dr() * 0.45, tone = 0.86 + dr() * 0.24
        for (let j = 0; j < 6; j++) cy(v + j, ang, ox, oy, oz, cx, cz, k, tone)
      }
    }
    if (typeof console !== 'undefined') console.info('[glebe] bloom cards', n0 / 6, '->', b.p.length / 18)
  }

  // BAG-PEAK: convert one bag at a time and drop its JS scratch arrays right after its typed copies exist, so the
  // peak never holds every bag's number[] alongside every Float32Array. Float32BufferAttribute copies the data and
  // nothing reads a bag after this point; same keys/order, same attributes.
  const geos = {} as Record<keyof typeof bags, THREE.BufferGeometry>
  for (const k of Object.keys(bags) as (keyof typeof bags)[]) {
    const b = bags[k]
    // BAG-COLOR: opaque RGB-only plain / foliage bags store vertex colour as normalized Uint8 when every component is
    // finite in 0..1 and the quantisation error stays <= 0.002; HDR / out-of-range buffers and alpha bags stay float
    // BAG-UPLOAD: storage is chosen before the geometry is built, so the float colour attribute is never allocated for
    // quantised bags, and the typed array goes straight into a BufferAttribute (no second Uint8 copy)
    let color: THREE.BufferAttribute | undefined
    if ((k === 'plain' || k === 'foliage') && !b.alpha && b.c.length > 0) {
      const src = b.c, q = new Uint8Array(src.length)
      let ok = true
      for (let i = 0; i < src.length; i++) {
        const v = src[i]
        if (!Number.isFinite(v) || v < 0 || v > 1) { ok = false; break }
        const u = Math.round(v * 255)
        if (Math.abs(u / 255 - v) > 0.002) { ok = false; break }
        q[i] = u
      }
      if (ok) color = new THREE.BufferAttribute(q, 3, true)
    }
    geos[k] = b.geo(color)
    b.p = []; b.n = []; b.u = []; b.c = []
  }
  return geos
}

// ---------------- light shafts / sun patches ----------------
const beamVert = /* glsl */ `
attribute float aMode;
varying vec2 vUv; varying float vMode;
void main(){ vUv = uv; vMode = aMode; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`
const beamFrag = /* glsl */ `
uniform float uTime; uniform vec3 uColor;
varying vec2 vUv; varying float vMode;
float hh(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
  return mix(mix(hh(i), hh(i+vec2(1.0,0.0)), f.x), mix(hh(i+vec2(0.0,1.0)), hh(i+vec2(1.0,1.0)), f.x), f.y); }
// swaying jacaranda leaf / blossom shadow mask (1 = shaded)
float leaves(vec2 uv){
  vec2 s = vec2(sin(uTime*0.35), cos(uTime*0.27))*0.06;
  float n = vn(uv*vec2(4.0,7.0)+s)*0.6 + vn(uv*vec2(10.0,17.0)+s*2.0+3.7)*0.4;
  return smoothstep(0.5, 0.64, n);
}
void main(){
  float edge = smoothstep(0.0,0.18,vUv.x)*(1.0 - smoothstep(0.82,1.0,vUv.x));
  float a;
  if (vMode < 0.5) { // volumetric sheet: fades along its length
    a = edge * pow(1.0 - vUv.y, 1.3) * smoothstep(0.0,0.06,vUv.y) * 0.09;
    a *= 0.85 + 0.15*sin(uTime*0.6 + vUv.x*7.0);
    a *= 1.0 - 0.35*leaves(vUv*0.7 + 1.3);
  } else { // bright floor patch broken by leaf shadows
    a = edge * smoothstep(0.0,0.12,vUv.y)*(1.0 - smoothstep(0.88,1.0,vUv.y)) * 0.5;
    a *= 1.0 - 0.6*leaves(vUv);
  }
  gl_FragColor = vec4(uColor * a, a);
}`

function buildBeams() {
  const pos: number[] = [], uv: number[] = [], mode: number[] = []
  const quad = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3, m: number) => {
    // a,b = start edge (v=0), d,c = far edge (v=1)
    for (const [p, u, v] of [[a, 0, 0], [b, 1, 0], [c, 1, 1], [a, 0, 0], [c, 1, 1], [d, 0, 1]] as const) { pos.push(p.x, p.y, p.z); uv.push(u, v); mode.push(m) }
  }
  const toFloor = (p: THREE.Vector3) => { const t = (p.y - FL - 0.012) / -SUN.y; return new THREE.Vector3(p.x + SUN.x * t, FL + 0.012, p.z + SUN.z * t) }
  // side windows: sheets + floor patches
  for (const [x0, x1] of [[-3.95, -2.85], [2.85, 3.95]]) {
    const z = IZ - 0.05, y0 = 3.75, y1 = 5.43 // top cut by the part-lowered roller blind
    const tl = new THREE.Vector3(x0, y1, z), tr = new THREE.Vector3(x1, y1, z), bl = new THREE.Vector3(x0, y0, z), br = new THREE.Vector3(x1, y0, z)
    const far = (p: THREE.Vector3) => toFloor(p)
    quad(tl, tr, far(tr), far(tl), 0)
    const ym = (y0 + y1) / 2
    const ml = new THREE.Vector3(x0, ym, z), mr = new THREE.Vector3(x1, ym, z)
    quad(ml, mr, far(mr), far(ml), 0)
    const cm = new THREE.Vector3((x0 + x1) / 2, y0, z), cM = new THREE.Vector3((x0 + x1) / 2, y1, z)
    // vertical sheet: u across height
    quad(cm, cM, far(cM), far(cm), 0)
    quad(toFloor(bl), toFloor(br), toFloor(tr), toFloor(tl), 1)
  }
  // open French door: floor patch only (keeps the title area clean)
  {
    const z = IZ - 0.02
    const bl = new THREE.Vector3(-1.25, FL + 0.05, z), br = new THREE.Vector3(1.25, FL + 0.05, z)
    const tl = new THREE.Vector3(-1.25, 6.12, z), tr = new THREE.Vector3(1.25, 6.12, z)
    quad(toFloor(bl), toFloor(br), toFloor(tr), toFloor(tl), 1)
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  g.setAttribute('aMode', new THREE.Float32BufferAttribute(mode, 1))
  g.computeBoundingSphere()
  return g
}

// ---------------- dust motes (interior) + falling jacaranda petals ----------------
const ptVert = /* glsl */ `
attribute vec4 aSeed; attribute float aKind;
uniform float uTime; uniform float uScale;
varying float vKind; varying float vA; varying float vPx;
void main(){
  vec3 p = position; float size;
  if (aKind < 0.5) {
    p += vec3(sin(uTime*0.13+aSeed.x*6.28)*0.25, sin(uTime*0.09+aSeed.y*6.28)*0.18, cos(uTime*0.11+aSeed.z*6.28)*0.25);
    size = 0.012 + aSeed.w*0.012;
    vA = 0.35 + 0.65*abs(sin(uTime*0.7 + aSeed.w*30.0));
  } else {
    float H = 8.5;
    float f = mod(aSeed.x*H + uTime*(0.45 + 0.3*aSeed.y), H);
    p.y -= f;
    p.x += sin(uTime*0.9 + aSeed.z*20.0)*0.4 + f*0.18;
    p.z += cos(uTime*0.7 + aSeed.w*20.0)*0.3;
    size = 0.045 + aSeed.w*0.03;
    // PETAL-FADE: reversed-edge smoothstep(H, H-0.8, f) is undefined in GLSL (edge0 >= edge1); use 1 - ascending
    vA = smoothstep(0.0, 0.6, f) * (1.0 - smoothstep(H - 0.8, H, f));
  }
  vKind = aKind;
  vec4 mv = modelViewMatrix * vec4(p,1.0);
  // PETAL-FADE: soft fade as a petal nears the lens (balcony crossing) so a close sprite never flashes oversized
  if (aKind >= 0.5) vA *= smoothstep(0.4, 1.4, -mv.z);
  float px = size * uScale / max(-mv.z, 0.1);
  // FX52-PETAL-AA (t43-49 courtyard jacaranda): diagnosis - on the approach the falling petals (4.5-7.5 cm sprites,
  // 10-40 m away) project to well under 2 px. The rasteriser clamps a sub-pixel point to one full pixel, so each
  // far petal was drawn as a single full-strength pale-lavender pixel (unlit, un-tone-mapped, so brighter than the
  // graded canopy behind it) that snaps pixel to pixel as it falls: white glitter over the crown, and its hard
  // 0.3-0.5 disc edge gave 2-4 px petals broken, blocky coverage. Petals only: the sprite never rasterises below
  // 2.5 px and its alpha is scaled by the true / drawn area ratio (coverage-conserving, so a far petal becomes a
  // faint soft fleck instead of a bright pixel); the fragment edge widens to >= 1 px at small sizes. Near petals
  // (>= 5 px), dust motes, the canopy cards and their colours are unchanged. No new draws / uniforms / timing.
  if (aKind >= 0.5) {
    float cov = clamp(px / 2.5, 0.0, 1.0);
    vA *= cov * cov;
    px = max(px, 2.5);
  }
  vPx = px;
  gl_PointSize = px;
  gl_Position = projectionMatrix * mv;
}`
const ptFrag = /* glsl */ `
varying float vKind; varying float vA; varying float vPx;
void main(){
  vec2 c = gl_PointCoord - 0.5; float d = length(c);
  if (d > 0.5) discard;
  if (vKind < 0.5) {
    float a = (1.0 - smoothstep(0.0, 0.5, d)) * 0.55 * vA;
    gl_FragColor = vec4(vec3(1.0,0.86,0.62)*a, a);
  } else {
    // FX52-PETAL-AA: edge ramp at least ~1 px wide (0.3 -> 0.5 as before once the sprite is >= 5 px)
    float e0 = max(0.5 - max(0.2, 1.0 / max(vPx, 1.0)), 0.0);
    float a = (1.0 - smoothstep(e0, 0.5, d)) * vA;
    gl_FragColor = vec4(vec3(0.68,0.56,0.88)*a, a);
  }
}`

function buildParticles() {
  const r = rng(77)
  const pos: number[] = [], seed: number[] = [], kind: number[] = []
  // dust: inside the room, around the sun shafts, kept out of the title box (|x|<1.7, y 4..6.6 at the back)
  for (let i = 0; i < 520; i++) {
    const x = -4.4 + r() * 8.8, y = FL + 0.2 + r() * 3.5, z = IZ - 0.3 - r() * 9.5
    if (Math.abs(x) < 1.7 && y > 3.9 && y < 6.6) continue
    if (Math.abs(x - 1.7 + z + 567.5) < 1.3 && y > 3.6 && y < 5.4) continue // keep the closing sight line (centre title) clear
    pos.push(x, y, z); seed.push(r(), r(), r(), r()); kind.push(0)
  }
  // petals: under the jacaranda canopy (right of the path, drifting over the courtyard)
  for (let i = 0; i < 260; i++) {
    const x = 2.2 + r() * 6.8, y = 9.2 + r() * 1.5, z = -547.5 - r() * 8.5
    pos.push(x, y, z); seed.push(r(), r(), r(), r()); kind.push(1)
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('aSeed', new THREE.Float32BufferAttribute(seed, 4))
  g.setAttribute('aKind', new THREE.Float32BufferAttribute(kind, 1))
  // HOME-BOUNDS: conservative culling bounds derived from the base positions plus the worst-case ptVert motion.
  // Dust drifts at most +/-0.25 x, +/-0.18 y, +/-0.25 z. Petals fall f in [0, H=8.5) in -y, drift x by
  // sin*0.4 + f*0.18 (-0.4 .. +1.93) and z by +/-0.3. Pad by the largest sprite half-size (petal 0.075 world
  // units across: gl_PointSize = size * uScale / depth with uScale = px per unit at depth 1) plus a small margin.
  const box = new THREE.Box3(), q = new THREE.Vector3()
  for (let i = 0; i < kind.length; i++) {
    const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2]
    if (kind[i] < 0.5) {
      box.expandByPoint(q.set(x - 0.25, y - 0.18, z - 0.25))
      box.expandByPoint(q.set(x + 0.25, y + 0.18, z + 0.25))
    } else {
      box.expandByPoint(q.set(x - 0.4, y - 8.5, z - 0.3))
      box.expandByPoint(q.set(x + 0.4 + 8.5 * 0.18, y, z + 0.3))
    }
  }
  box.expandByScalar(0.075 / 2 + 0.05)
  g.boundingBox = box
  g.boundingSphere = box.getBoundingSphere(new THREE.Sphere())
  return g
}

// ---------------- set-local fill lighting ----------------
/*
  The global sun sits behind the row (-z), so the street facade, the jacaranda's camera side and the
  studio's back wall are all back-lit and crush to blue-black. Instead of extra scene lights (which would
  leak through walls without shadow maps and light other chapters), the set's materials get two cheap
  analytic diffuse terms masked by world position:
    - KEY: warm, low late-afternoon light from the street side (front-left, above) on everything outside
      the facade's inner face (and on roofs above the ceiling line). Wrapped for soft falloff.
    - FILL: soft warm bounce from the windows toward the back wall + both bookshelves, fading out toward
      the front of the room (floor/ceiling mood kept), and held back in the dark centre title panel.
*/
const FILL = {
  keyDir: { value: new THREE.Vector3(-0.5, 0.55, 0.85).normalize() },
  keyCol: { value: new THREE.Color(1.0, 0.72, 0.48).multiplyScalar(2.1) },
  fillDir: { value: new THREE.Vector3(0.0, 0.08, 1).normalize() },
  fillCol: { value: new THREE.Color(1.0, 0.8, 0.6).multiplyScalar(1.5) },
  // exterior-only soft bright sky bounce (lifts the back-lit facade, courtyard, balustrade, trunks)
  skyCol: { value: new THREE.Color(0.86, 0.9, 1.0).multiplyScalar(1.7) },
  // warm midday sun breaking through the jacaranda onto the courtyard walls + paving
  dapCol: { value: new THREE.Color(1.0, 0.82, 0.55).multiplyScalar(2.6) },
  dapT: { value: 0 },
  // courtyard bounce: warm light off the sunlit paving / apricot wall / neighbour render back onto the main
  // facade brick, paving and balcony rails. Linear, additive, unshadowed (reads even in the cast shadow).
  bncCol: { value: new THREE.Color(1.0, 0.88, 0.74).multiplyScalar(1.35) },
}
/*
  COURT-BOUNCE diagnosis: the sky/key masks were evaluated on modelMatrix * position and world normals,
  while every mask constant (FZ, IZ, BAL, yard box) is in this set's local frame; when the set group is
  placed/offset by its parent the exterior mask misses the facade + yard (nearly black after grading).
  All masks + normals are now evaluated in set-local space, and a dedicated courtyard bounce is added.
*/
function addFill(m: THREE.MeshStandardMaterial, key = 1, wrap = 0.35, fill = 1, sky = 1, dap = 1, bnc = 1) {
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, FILL, { gKey: { value: key }, gWrap: { value: wrap }, gFill: { value: fill }, gSky: { value: sky }, gDap: { value: dap }, gBnc: { value: bnc } })
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vGW;\nvarying vec3 vMX;\nvarying vec3 vMY;\nvarying vec3 vMZ;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvGW = transformed;\nvMX = normalize(modelMatrix[0].xyz);\nvMY = normalize(modelMatrix[1].xyz);\nvMZ = normalize(modelMatrix[2].xyz);')
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vGW;\nvarying vec3 vMX;\nvarying vec3 vMY;\nvarying vec3 vMZ;\nuniform vec3 keyDir, keyCol, fillDir, fillCol, skyCol, dapCol, bncCol;\nuniform float gKey, gWrap, gFill, gSky, gDap, dapT, gBnc;\n' +
        'float gbH(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }\n' +
        'float gbN(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f); return mix(mix(gbH(i), gbH(i+vec2(1.0,0.0)), f.x), mix(gbH(i+vec2(0.0,1.0)), gbH(i+vec2(1.0,1.0)), f.x), f.y); }')
      .replace('#include <lights_fragment_end>', /* glsl */ `#include <lights_fragment_end>
      {
        vec3 nV = inverseTransformDirection(normal, viewMatrix);
        vec3 nW = normalize(vec3(dot(nV, vMX), dot(nV, vMY), dot(nV, vMZ))); // set-local normal
        float ext = max(smoothstep(${(IZ + 0.01).toFixed(2)}, ${(IZ + 0.05).toFixed(2)}, vGW.z), smoothstep(${(CE + 0.2).toFixed(2)}, ${(CE + 0.5).toFixed(2)}, vGW.y));
        float kd = clamp((dot(nW, keyDir) + gWrap) / (1.0 + gWrap), 0.0, 1.0);
        vec3 add = ext * kd * gKey * keyCol;
        // soft sky dome bounce, exterior only (strongest on up / lane-facing faces, never zero on soffits)
        float hemi = 0.5 + 0.3 * nW.y + 0.2 * max(nW.z, 0.0);
        add += ext * hemi * gSky * skyCol;
        // sun through the leaves: courtyard walls / fence / facade base / paving between facade and lane fence
        float yard = step(-5.35, vGW.x) * step(vGW.x, 5.0) * smoothstep(-560.12, -559.98, vGW.z) * (1.0 - smoothstep(-549.9, -549.6, vGW.z)) * (1.0 - smoothstep(2.2, 2.6, vGW.y));
        vec2 dp = vec2(vGW.x + vGW.y * 0.35, vGW.z - vGW.y * 0.6) * 1.6;
        vec2 sw = vec2(sin(dapT * 0.35), cos(dapT * 0.27)) * 0.12;
        float lv = gbN(dp + sw) * 0.6 + gbN(dp * 2.7 + sw * 2.0 + 3.7) * 0.4;
        float sunF = clamp(0.45 + 0.55 * nW.y + 0.3 * abs(nW.x) + 0.2 * max(nW.z, 0.0), 0.0, 1.0);
        add += ext * yard * gDap * smoothstep(0.52, 0.66, lv) * sunF * dapCol;
        // courtyard bounce (exterior only, front facade face forward to the lane fence, below the eave)
        float court = step(-5.35, vGW.x) * step(vGW.x, 5.0) * smoothstep(-560.12, -559.98, vGW.z) * (1.0 - smoothstep(-549.9, -549.4, vGW.z)) * (1.0 - smoothstep(7.0, 7.4, vGW.y));
        float bf = 0.55 + 0.3 * max(nW.z, 0.0) + 0.2 * abs(nW.x) + 0.2 * max(-nW.y, 0.0) + 0.1 * max(nW.y, 0.0);
        add += ext * court * gBnc * bf * bncCol;
        // LEFT-SHADE (t47.5): the bare apricot courtyard wall read uniformly lit under the overhanging bough. Soft,
        // locally varying leaf shade on that wall only (both faces + a lighter touch on the coping top): driven by the
        // same dapple noise / sway as above (shade where the sun-fleck field is low) plus a broader canopy-clump
        // octave, inside a bough envelope centred under the limb crossing the wall-top. Every boundary is a smooth
        // falloff and the noise breaks the envelope, so no straight cut edges; attenuates the exterior analytic light
        // only (no lights, passes or animation timing touched).
        float lwM = smoothstep(-5.32, -5.2, vGW.x) * (1.0 - smoothstep(-4.8, -4.68, vGW.x))
          * smoothstep(-559.95, -559.55, vGW.z) * (1.0 - smoothstep(-550.45, -549.95, vGW.z))
          * (1.0 - smoothstep(2.32, 2.5, vGW.y));
        float lwSide = 1.0 - abs(nW.y);
        float lwW = lwSide + (1.0 - lwSide) * 0.6 * smoothstep(1.5, 2.2, vGW.y); // faces + coping top, never the paving
        float lwC = gbN(dp * 0.42 + sw * 0.5 + 11.3);
        float lwEnv = 0.4 + 0.6 * exp(-pow((vGW.z + 556.6 + (lwC - 0.5) * 1.6) / 2.7, 2.0));
        float lwSh = 0.6 * (1.0 - smoothstep(0.36, 0.62, lv)) + 0.4 * (1.0 - smoothstep(0.3, 0.72, lwC));
        add *= 1.0 - 0.5 * lwM * lwW * lwEnv * lwSh * (0.75 + 0.25 * smoothstep(0.3, 2.3, vGW.y));
        float ins = (1.0 - ext) * (1.0 - smoothstep(-570.2, -566.0, vGW.z)) * step(${(BZ - 0.05).toFixed(2)}, vGW.z) * step(abs(vGW.x), ${(RX + 0.05).toFixed(2)});
        // WALL-RECT: the old centre "title panel" hold-back (a hard x/y box that cut fill by 85% and daylight by 70%)
        // printed a flat grey floating rectangle on the far ivory wall; removed so the back wall is lit evenly
        // ROOM-LIGHT-FALLOFF: grade the interior daylight/fill so the ceiling, breast + back wall stop reading
        // uniformly lit: gentle falloff with depth from the sash reveals, soft contact darkening into the room's
        // corners / wall-ceiling / wall-floor junctions, and warm bounce off the red-brown boards on the low walls
        // + a faint warm wash on the ceiling. Multiplies / adds to the existing analytic terms only (no lights/passes).
        float rdz = clamp((${IZ.toFixed(2)} - vGW.z) / ${(IZ - BZ).toFixed(2)}, 0.0, 1.0); // 0 at the sash reveal, 1 at the back wall
        float rDepth = 1.0 - 0.24 * smoothstep(0.04, 1.0, rdz) - 0.06 * smoothstep(${(CE - 1.6).toFixed(2)}, ${CE.toFixed(2)}, vGW.y) * rdz;
        float cX = 1.0 - smoothstep(0.0, 0.7, ${RX.toFixed(2)} - abs(vGW.x));
        float cF = 1.0 - smoothstep(0.0, 0.45, vGW.y - ${FL.toFixed(2)});
        float cC = 1.0 - smoothstep(0.0, 0.7, ${CE.toFixed(2)} - vGW.y);
        float cB = 1.0 - smoothstep(0.0, 0.7, vGW.z - ${BZ.toFixed(2)});
        float cFr = 0.5 * (1.0 - smoothstep(0.0, 0.5, ${IZ.toFixed(2)} - vGW.z));
        float rCorner = clamp(cX * cC + cB * cC + cX * cB + 0.7 * (cX * cF + cB * cF) + cFr * (cC + cX), 0.0, 1.0);
        float rShade = rDepth * (1.0 - 0.2 * rCorner);
        float fd = clamp((dot(nW, fillDir) + 0.5) / 1.5, 0.0, 1.0);
        add += ins * fd * gFill * fillCol * rShade;
        // soft natural daylight through the open sashes/doors: whole room incl. ceiling + floor
        float room = (1.0 - ext) * step(${(BZ - 0.05).toFixed(2)}, vGW.z) * step(abs(vGW.x), ${(RX + 0.05).toFixed(2)}) * step(${(FL - 0.2).toFixed(2)}, vGW.y) * (1.0 - step(${(CE + 0.25).toFixed(2)}, vGW.y));
        float dayF = 0.5 + 0.3 * abs(nW.y) + 0.2 * max(nW.z, 0.0);
        add += room * dayF * gFill * vec3(1.0, 0.94, 0.84) * 0.9 * rShade;
        // warm indirect bounce off the sunlit boards: low walls / skirting / surround foot, fading up the wall and
        // toward the back; a much fainter warm wash on the down-facing ceiling (never on the floor itself)
        float lowB = 1.0 - smoothstep(${FL.toFixed(2)}, ${(FL + 1.6).toFixed(2)}, vGW.y);
        float sideF = 1.0 - clamp(abs(nW.y), 0.0, 1.0);
        add += room * gFill * vec3(1.0, 0.74, 0.55) * (0.3 * lowB * sideF + 0.1 * max(-nW.y, 0.0)) * (1.0 - 0.55 * rdz) * (1.0 - 0.5 * cF * cX);
        reflectedLight.directDiffuse += add * RECIPROCAL_PI * diffuseColor.rgb * (1.0 - metalnessFactor);
      }`)
  }
  m.customProgramCacheKey = () => 'glebeFill6'
  return m
}

/*
  CANOPY-SPARKLE (t46 / t49, 640x360 in motion): the right canopy and the left sprays showed high-contrast isolated
  white pixels. At low resolution each botanical card covers only a few pixels: sub-pixel floret gaps let single sky
  pixels flicker through the alpha cut, grazing cards catch Fresnel specular glints, and every card's own flat
  normal makes key / sky fill jump card to card. Driven by the screen-space texel footprint (atlas texels per pixel,
  from UV derivatives, so it adapts to resolution and distance), distant / minified fragments get a modest alpha lift
  (closes pinholes; the coverage-fit mips stay the base), a normal eased toward one shared canopy orientation and damped
  specular. Magnified near blossoms (< ~1.5 texels per pixel) are untouched: no LOD bias, no blur, same cut-outs.
  Chained after addFill (same fill terms), bloom material only, own program cache key; no timing / uniforms.
*/
function addCanopyStable(m: THREE.MeshStandardMaterial) {
  const prev = m.onBeforeCompile
  const uv = THREE.ShaderChunk.map_fragment.includes('vMapUv') ? 'vMapUv' : 'vUv'
  m.onBeforeCompile = (s, r) => {
    prev.call(m, s, r)
    // BLOSSOM-SWAY (owner 12/18): every blossom / leaf card drifts gently in the breeze (wall-clock, a few cm, phase by position)
    s.uniforms.uSwayT = skyUniforms.uTime
    s.vertexShader = 'uniform float uSwayT;\n' + s.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      { float sp_ = position.x * 0.9 + position.z * 0.7 + position.y * 0.5;
        float sk_ = 1.0 - step(abs(position.x + 0.74), 0.45) * step(abs(position.z + 565.15), 0.45) * step(abs(position.y - 4.0), 0.55); // owner: the potted plant on the desk does not sway
        transformed.x += sk_ * (0.14 * sin(uSwayT * 1.3 + sp_) + 0.06 * sin(uSwayT * 2.9 + sp_ * 2.3));
        transformed.y += sk_ * 0.06 * sin(uSwayT * 1.7 + sp_ * 1.4);
        transformed.z += sk_ * 0.1 * sin(uSwayT * 1.1 + sp_ * 0.8); }`)
    s.fragmentShader = s.fragmentShader
      .replace('#include <alphatest_fragment>', /* glsl */ `
      vec2 csT = ${uv} * vec2(512.0, 256.0);
      float csR = max(length(dFdx(csT)), length(dFdy(csT))); // atlas texels per pixel
      float csF = smoothstep(1.5, 4.0, csR);
      diffuseColor.a = min(1.0, diffuseColor.a * (1.0 + 0.5 * csF));
      #include <alphatest_fragment>`)
      .replace('#include <normal_fragment_maps>', /* glsl */ `#include <normal_fragment_maps>
      {
        vec3 csUp = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
        vec3 csN = normalize(vec3(0.0, 0.0, 0.7) + csUp);
        normal = normalize(mix(normal, csN, 0.6 * csF));
      }`)
      .replace('#include <aomap_fragment>', /* glsl */ `#include <aomap_fragment>
      {
        float csS = mix(1.0, 0.15, csF);
        reflectedLight.directSpecular *= csS;
        reflectedLight.indirectSpecular *= csS;
      }
      {
        // BLOOM-WHITE (t47 isolated daylight canopy, 420x380): the atlas is near-white and the vertex lavender is
        // mid-value (linear luma ~0.3), but sun + wrapped warm key (2.1x) + sky bounce (1.7x) on cards whose normals
        // are eased toward the shared up/viewer canopy normal (CANOPY-SPARKLE) push the diffuse far past 1, so the
        // tone-map shoulder flattens the lavender to near-white. Lavender fragments only (blue-dominant albedo; fern
        // greens, bark and every other material untouched): a soft luminance knee on the diffuse (+ matching
        // specular) that keeps the shadowed / mid cards exactly as they were, plus a light pull of the compressed
        // highlight back onto the albedo's own hue so the warm key doesn't bleach it toward grey-white.
        vec3 bwA = max(diffuseColor.rgb, vec3(1e-4));
        float bwMx = max(bwA.r, max(bwA.g, bwA.b));
        float bwLav = smoothstep(0.1, 0.28, (bwA.b - bwA.g) / bwMx);
        vec3 bwW = vec3(0.2126, 0.7152, 0.0722);
        vec3 bwD = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse;
        float bwL = dot(bwD, bwW);
        float bwE = max(bwL - 0.32, 0.0);
        float bwT = bwL - bwE + bwE / (1.0 + bwE / 0.24); // knee at 0.32, asymptote 0.56 (linear, pre-tone-map)
        float bwS = mix(1.0, bwT / max(bwL, 1e-4), bwLav);
        reflectedLight.directDiffuse *= bwS;
        reflectedLight.indirectDiffuse *= bwS;
        reflectedLight.directSpecular *= bwS;
        reflectedLight.indirectSpecular *= bwS;
        float bwH = bwLav * 0.3 * smoothstep(0.0, 0.25, bwE); // hue pull only where the knee engaged
        vec3 bwHue = bwA * (bwT / max(dot(bwA, bwW), 1e-4));
        vec3 bwDel = (bwHue - bwD * bwS) * bwH;
        reflectedLight.directDiffuse += bwDel;
      }`)
  }
  m.customProgramCacheKey = () => 'glebeFill6-canopy2-sway'
  return m
}

// ---------------- WINDOW-GLAZING: closed-pane reflections ----------------
/*
  The closed terrace panes were flat near-black cards (the set's sun is behind the row and there is no fill on
  glass). This shader adds a subtle, angle-dependent reflection along the real view-reflection ray (set-local, as in
  addFill): rays toward the lane are traced to a virtual canopy plane over the street trees and read as a broken
  lavender / fern-green jacaranda band with sky gaps, a sky gradient above and the dim street / fences below.
  Fresnel-weighted so it strengthens at grazing angles and drifts as the camera moves. Glaze bag only.
*/
/*
  GLASS-SKY: the reflected sky gradient was a hardcoded daylight horizon / zenith pair, so the panes ignored the active
  sky (dusk / overcast stayed daylight blue). Shared horizon + zenith uniforms (linear, fed once per frame from the
  active scene sky: fog colour = horizon, background colour = zenith; weight 0 when neither is a plain colour) are
  blended in only as the active sky falls below the current pane tone, so the neutral daylight response is unchanged.
  Uniforms only: no new pass, no extra draws, no timing touched.
*/
const GLAZE_SKY = {
  gzHor: { value: new THREE.Color(0.6, 0.66, 0.74) },
  gzZen: { value: new THREE.Color(0.34, 0.47, 0.7) },
  gzSkyW: { value: 0 },
}
/** GLASS-SKY: copy the active sky's horizon / zenith into the shared glaze uniforms (no allocations) */
function syncGlazeSky(scene: THREE.Scene) {
  const fog = scene.fog?.color
  const bg = (scene.background as THREE.Color | null)?.isColor ? (scene.background as THREE.Color) : null
  const hor = fog ?? bg, zen = bg ?? fog
  if (!hor || !zen) { GLAZE_SKY.gzSkyW.value = 0; return }
  GLAZE_SKY.gzHor.value.copy(hor)
  GLAZE_SKY.gzZen.value.copy(zen)
  GLAZE_SKY.gzSkyW.value = 1
}

function addGlaze(m: THREE.MeshStandardMaterial) {
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, GLAZE_SKY)
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vGP;\nvarying vec3 vGX;\nvarying vec3 vGY;\nvarying vec3 vGZ;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvGP = transformed;\nvGX = normalize(modelMatrix[0].xyz);\nvGY = normalize(modelMatrix[1].xyz);\nvGZ = normalize(modelMatrix[2].xyz);')
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vGP;\nvarying vec3 vGX;\nvarying vec3 vGY;\nvarying vec3 vGZ;\nuniform vec3 gzHor, gzZen;\nuniform float gzSkyW;\n' +
        'float gzH(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }\n' +
        'float gzN(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f); return mix(mix(gzH(i), gzH(i+vec2(1.0,0.0)), f.x), mix(gzH(i+vec2(0.0,1.0)), gzH(i+vec2(1.0,1.0)), f.x), f.y); }')
      .replace('#include <lights_fragment_end>', /* glsl */ `#include <lights_fragment_end>
      {
        vec3 vdV = normalize(vViewPosition); // fragment -> eye (view space)
        float ndv = clamp(abs(dot(normal, vdV)), 0.0, 1.0);
        vec3 rW = inverseTransformDirection(reflect(-vdV, normal), viewMatrix);
        vec3 rL = normalize(vec3(dot(rW, vGX), dot(rW, vGY), dot(rW, vGZ))); // set-local reflection ray
        vec3 skyH = vec3(0.6, 0.66, 0.74), skyZ = vec3(0.34, 0.47, 0.7);
        {
          // GLASS-SKY: follow the active sky once it drops below the daylight pane tone (daylight = unchanged);
          // a brighter-than-pane sky is never pushed into the glass, dimmer skies keep their own hue + level
          vec3 lw = vec3(0.2126, 0.7152, 0.0722);
          float lH = dot(gzHor, lw), lZ = dot(gzZen, lw);
          vec3 aH = gzHor * min(1.0, dot(skyH, lw) / max(lH, 1e-4));
          vec3 aZ = gzZen * min(1.0, dot(skyZ, lw) / max(lZ, 1e-4));
          float day = smoothstep(0.35, 0.95, 0.5 * (lH / dot(skyH, lw) + lZ / dot(skyZ, lw)));
          float gsw = clamp(gzSkyW, 0.0, 1.0) * (1.0 - day);
          skyH = mix(skyH, aH, gsw);
          skyZ = mix(skyZ, aZ, gsw);
        }
        vec3 refl = mix(skyH, skyZ, smoothstep(0.05, 0.8, rL.y));
        // GLASS-PLANE: only a forward (t > 0) hit on the z=-548 canopy plane counts (street-side panes beyond it, e.g.
        // the opposite houses, no longer project a canopy that sits behind the ray), and the canopy/street tone fades
        // in smoothly over rL.z .04 -> .12 instead of switching at the .04 cutoff (no reflected horizon pop on turns).
        if (rL.z > 0.04) {
          float t = (-548.0 - vGP.z) / rL.z;
          float gw = smoothstep(0.04, 0.12, rL.z) * smoothstep(0.0, 0.25, t);
          if (gw > 0.0) {
            // canopy plane over the house-side street trees / neighbours' front gardens
            vec2 hit = vGP.xy + rL.xy * t;
            float band = smoothstep(3.4, 4.6, hit.y) * (1.0 - smoothstep(9.6, 11.2, hit.y));
            float n = gzN(hit * vec2(0.85, 1.1)) * 0.6 + gzN(hit * 2.3 + 1.7) * 0.4;
            float cov = smoothstep(0.4, 0.6, n) * band;
            vec3 lav = mix(vec3(0.3, 0.23, 0.52), vec3(0.44, 0.36, 0.7), gzN(hit * 4.1 + 5.3));
            vec3 canopy = mix(lav, vec3(0.17, 0.22, 0.12), smoothstep(0.62, 0.8, gzN(hit * 1.7 + 9.1)) * 0.6);
            vec3 cr = mix(refl, canopy, cov);
            cr = mix(vec3(0.13, 0.12, 0.11), cr, smoothstep(2.4, 3.8, hit.y)); // street, fences, hedges below
            refl = mix(refl, cr, gw);
          }
        }
        float fr = 0.2 + 0.55 * pow(1.0 - ndv, 2.0);
        // COURT-GLAZING (t46): the main house's lower courtyard window (x -2.9..-0.7, y 0.75..2.6, under the balcony
        // slab) is seen from above the lane, so its reflection ray dips into the dark street tone and the pane read as
        // a flat black rectangle. On that pane only: a muted courtyard sky gradient (warm paving-grey low -> soft
        // grey-blue high, drifting gently with the reflection ray) and one faint vertical reflection break per sash
        // half, running parallel to the jamb stiles / centre mullion (offset off the mullion, slight view parallax,
        // faded at the top / bottom rails). Analytic only: no mirror pass, no new uniforms, no timing touched.
        float cg = step(-2.95, vGP.x) * step(vGP.x, -0.65) * step(0.7, vGP.y) * step(vGP.y, 2.65) * step(-560.25, vGP.z) * step(vGP.z, -560.1);
        if (cg > 0.5) {
          float cv = clamp((vGP.y - 0.75) / 1.85, 0.0, 1.0);
          float ce = 0.5 * smoothstep(-0.6, 0.5, rL.y) + 0.5 * cv;
          vec3 cSky = mix(vec3(0.34, 0.33, 0.31), vec3(0.47, 0.51, 0.57), smoothstep(0.0, 1.0, ce));
          float hx = vGP.x < -1.8 ? (vGP.x + 2.9) / 1.06 : (vGP.x + 1.76) / 1.06; // 0..1 across each sash half
          float bx = 0.3 + 0.08 * clamp(rL.x, -1.0, 1.0);
          float brk = exp(-pow((hx - bx) / 0.035, 2.0)) - 0.5 * exp(-pow((hx - bx - 0.07) / 0.05, 2.0));
          cSky *= 1.0 + 0.16 * brk * smoothstep(0.05, 0.2, cv) * (1.0 - smoothstep(0.8, 0.95, cv));
          refl = cSky;
          fr = max(fr, 0.28);
        }
        reflectedLight.indirectSpecular += refl * fr * 0.85;
      }`)
  }
  m.customProgramCacheKey = () => 'glebeGlaze4'
  return m
}

// ---------------- cinema brick: progressive PBR upgrade (high tier only) ----------------
/*
  Local CC0 maps (red_brick_03 diff / nor_gl / rough, 1k) replace the procedural brick diffuse + bump only once
  all three have decoded and been uploaded. Low tier, ?cinema=0, any load error or a timeout keep the procedural
  brick. Nothing suspends, so the scene never waits on these files.
*/
const CINEMA_BASE = `${import.meta.env.BASE_URL}cinema/red_brick_03_`
const CINEMA_TIMEOUT_MS = 15000
const COURSE_M = 0.086 // 76 mm brick + 10 mm joint (one course)
const CINEMA_TILE_FALLBACK_M = 1.0 // used when the course count can't be estimated from the image

function cinemaEnabled() {
  if (TIER !== 'high') return false
  try {
    return new URLSearchParams(window.location.search).get('cinema') !== '0'
  } catch {
    return false
  }
}

type Img = HTMLImageElement | HTMLCanvasElement | ImageBitmap

/** linear-space mean colour of an image (16x16 downsample), or null if it can't be read */
function meanLinear(img: Img): THREE.Color | null {
  try {
    const [, g] = canvas(16, 16)
    g.drawImage(img, 0, 0, 16, 16)
    const d = g.getImageData(0, 0, 16, 16).data
    const acc = new THREE.Color(0, 0, 0), c = new THREE.Color()
    for (let i = 0; i < d.length; i += 4) {
      c.setRGB(d[i] / 255, d[i + 1] / 255, d[i + 2] / 255, THREE.SRGBColorSpace)
      acc.r += c.r; acc.g += c.g; acc.b += c.b
    }
    return acc.multiplyScalar(1 / 256)
  } catch {
    return null
  }
}

/** whole number of brick courses across the (seamlessly tiling) image height, found by autocorrelating the
 *  row-mean luminance profile; null if there's no clear periodicity */
function estimateCourses(img: Img): number | null {
  try {
    const H = 256, W = 32
    const [, g] = canvas(W, H)
    g.drawImage(img, 0, 0, W, H)
    const d = g.getImageData(0, 0, W, H).data
    const p = new Float32Array(H)
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4
      p[y] += 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]
    }
    let mean = 0
    for (let y = 0; y < H; y++) mean += p[y] / H
    let e0 = 0
    for (let y = 0; y < H; y++) { p[y] -= mean; e0 += p[y] * p[y] }
    if (e0 <= 1e-6) return null
    const at = (f: number) => { const a = Math.floor(f), t = f - a; return p[a % H] * (1 - t) + p[(a + 1) % H] * t }
    const score: number[] = []
    let best = 0
    for (let n = 6; n <= 32; n++) {
      let s = 0
      for (let y = 0; y < H; y++) s += p[y] * at(y + H / n)
      score[n] = s / e0
      best = Math.max(best, score[n])
    }
    if (best < 0.3) return null
    // a period-P profile also peaks at 2P, 3P...: take the finest course count that scores near the best
    for (let n = 32; n >= 6; n--) if (score[n] >= best * 0.85) return n
    return null
  } catch {
    return null
  }
}

// ---------------- component ----------------
const _ptVp = new THREE.Vector4() // PARTICLE-SCALE scratch (active viewport, device / target pixels)

export default function GlebeHome() {
  const { geos, mats, owned, beamGeo, beamMat, ptGeo, ptMat } = useMemo(() => {
    const t = makeTextures()
    const geos = build()
    const std = (p: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial({ vertexColors: true, ...p })
    const mats = {
      // BRICK-MORTAR: aged roughness map (matte joints, per-brick faces; mean ~0.9 as before)
      brick: addFill(std({ map: t.brick, bumpMap: t.brickBump, bumpScale: 1.2, roughnessMap: t.brickRough, roughness: 1 })),
      plain: addFill(std({ map: t.noise, roughness: 0.82 })),
      // FLOOR-SHEEN: satin aged honey-brown boards; per-board roughness + bevel/grain bump break the sheen up (interior: no courtyard bounce)
      wood: addFill(std({ map: t.wood, roughnessMap: t.woodRough, bumpMap: t.woodBump, bumpScale: 0.5, roughness: 1, metalness: 0.0, envMapIntensity: 0.7 }), 1, 0.35, 0.6, 1, 1, 0),
      metal: addFill(std({ map: t.noise, roughness: 0.42, metalness: 0.55 }), 0.9, 0.35, 1, 1, 1, 0.8),
      ground: addFill(std({ map: t.noise2, roughness: 0.95 }), 0.35, 0.35, 1, 0.55, 1, 0.8), // already sunlit from above: light touch only (+ leaf-dappled sun + courtyard bounce on the paving)
      foliage: addFill(std({ roughness: 0.78, flatShading: true }), 1.1, 0.6, 1, 0.8, 0, 0.35), // wrapped: thin canopy reads translucent, not black
      roof: addFill(std({ map: t.noise2, roughness: 0.74, metalness: 0.15, envMapIntensity: 0.5 }), 0.55, 0.35, 1, 0.6, 0, 0), // silver corrugated iron, matte sheen (no clipping sparkle)
      glass: std({ roughness: 0.06, metalness: 0.85, envMapIntensity: 1.3 }),
      glaze: addGlaze(std({ roughness: 0.1, metalness: 0.3, envMapIntensity: 0.6 })), // WINDOW-GLAZING closed panes
      // IRON-MATERIAL: stove-black cast iron, satin-to-matte roughness variation + sand-cast bump for grazing relief;
      // interior fill held back a little so the authentic black isn't lifted to grey (no exterior terms reach it)
      iron: addFill(std({ map: t.ironMap, roughnessMap: t.ironRough, bumpMap: t.ironBump, bumpScale: 0.35, roughness: 1, metalness: 0.45, envMapIntensity: 0.75 }), 0.9, 0.35, 0.75, 1, 0, 0),
      glow: new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false }),
      lace: addFill(std({ alphaMap: t.lace, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.5, metalness: 0.45 }), 0.8),
      // LEAF-DETAIL: alpha-tested botanical cards (procedural atlas, no external files); same wrapped foliage fill
      // LEAF-COHESION: alpha-to-coverage softens the card cut-outs under MSAA (plain alpha test otherwise)
      // CANOPY-SPARKLE: footprint-driven stabilisation of distant / minified cards (near blossoms unchanged)
      bloom: addCanopyStable(addFill(std({ map: t.bloom, alphaTest: 0.45, alphaToCoverage: true, side: THREE.DoubleSide, roughness: 0.8 }), 1.1, 0.6, 1, 0.8, 0, 0.35)),
      decal: new THREE.MeshBasicMaterial({ vertexColors: true, alphaMap: t.decal, transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
    }
    const beamMat = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uColor: { value: new THREE.Color(1.0, 0.78, 0.52) } },
      vertexShader: beamVert, fragmentShader: beamFrag,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false,
    })
    const ptMat = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uScale: { value: 600 } },
      vertexShader: ptVert, fragmentShader: ptFrag,
      transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, fog: false,
    })
    // HOME-MAP-RELEASE: the exact set of textures this memo owns (noise / noise2 are shared by several materials and
    // the procedural brick may be swapped out by the cinema upgrade), deduplicated so each is disposed exactly once
    const owned = new Set<THREE.Texture>(Object.values(t))
    return { geos, mats, owned, beamGeo: buildBeams(), beamMat, ptGeo: buildParticles(), ptMat }
  }, [])

  useEffect(() => () => {
    Object.values(geos).forEach((g) => g.dispose())
    Object.values(mats).forEach((m) => m.dispose())
    // HOME-MAP-RELEASE: dispose owned textures from the deduplicated set, never via material keys: those may hold
    // shared maps (double dispose) or the cinema brick maps, which the cinema effect owns and releases itself
    owned.forEach((tx) => tx.dispose())
    beamGeo.dispose(); beamMat.dispose(); ptGeo.dispose(); ptMat.dispose()
  }, [geos, mats, owned, beamGeo, beamMat, ptGeo, ptMat])

  const { gl } = useThree()

  // cinema brick: swap in the CC0 PBR maps only once all three are ready; revert + dispose on unmount/remount
  useEffect(() => {
    if (!cinemaEnabled()) return
    const m = mats.brick
    const prev = { map: m.map, bumpMap: m.bumpMap, bumpScale: m.bumpScale, normalMap: m.normalMap, roughnessMap: m.roughnessMap, roughness: m.roughness, color: m.color.clone(), normalScale: m.normalScale.clone() }
    const loaded: THREE.Texture[] = []
    let dead = false, applied = false
    const loader = new THREE.TextureLoader()
    const load = (k: 'diff' | 'nor_gl' | 'rough') =>
      new Promise<THREE.Texture>((res, rej) => {
        loader.load(
          `${CINEMA_BASE}${k}_1k.jpg`,
          (tx) => { if (dead) { tx.dispose(); rej(new Error('cancelled')); return } loaded.push(tx); res(tx) },
          undefined,
          rej,
        )
      })
    let timer = 0, raf = 0
    const timeout = new Promise<never>((_, rej) => { timer = window.setTimeout(() => rej(new Error('cinema brick timeout')), CINEMA_TIMEOUT_MS) })

    // BRICK-CONTEXT: staged initTexture + swap are paused while the WebGL context is lost. On restore the GPU copies
    // are gone, so staging restarts from the full (already decoded) set - no reloads, one rAF chain at most, and the
    // swap runs exactly once. Listeners are removed on swap, failure or unmount.
    const el = gl.domElement
    const isLost = () => { try { return !!gl.getContext()?.isContextLost?.() } catch { return false } }
    let lost = isLost()
    let staged: THREE.Texture[] | null = null // full decoded set awaiting upload + swap
    let queue: THREE.Texture[] = []
    let swapFn: (() => void) | null = null
    const init = (gl as { initTexture?: (t: THREE.Texture) => void }).initTexture?.bind(gl)
    const step = () => {
      raf = 0
      if (dead || applied || lost || !swapFn) return
      if (isLost()) { lost = true; return } // wait for webglcontextrestored
      const tx = queue.shift()
      if (tx) {
        try { init?.(tx) } catch {
          if (isLost()) { lost = true; return } // restore restarts the whole queue
          giveUp(); return
        }
      }
      if (queue.length) raf = window.requestAnimationFrame(step)
      else { swapFn(); unlisten() }
    }
    const onLost = () => {
      lost = true
      if (raf) window.cancelAnimationFrame(raf)
      raf = 0
    }
    const onRestored = () => {
      lost = false
      if (dead || applied || !staged) return // still loading: the load path schedules staging itself
      queue = staged.slice() // uploads made before the loss are invalid now
      if (!raf) raf = window.requestAnimationFrame(step)
    }
    let listening = true
    el.addEventListener('webglcontextlost', onLost, false)
    el.addEventListener('webglcontextrestored', onRestored, false)
    function unlisten() {
      if (!listening) return
      listening = false
      el.removeEventListener('webglcontextlost', onLost, false)
      el.removeEventListener('webglcontextrestored', onRestored, false)
    }
    function giveUp() {
      dead = true
      if (raf) window.cancelAnimationFrame(raf)
      raf = 0
      unlisten()
      loaded.splice(0).forEach((tx) => tx.dispose())
    } // keep the procedural brick

    Promise.race([Promise.all([load('diff'), load('nor_gl'), load('rough')]), timeout])
      .then(([diff, nor, rough]) => {
        window.clearTimeout(timer)
        if (dead) return
        const img = diff.image as Img & { width: number; height: number }
        // plausible brick size: whole courses of 86 mm over the tile height, width from the image aspect
        const n = estimateCourses(img)
        const th = n ? THREE.MathUtils.clamp(n * COURSE_M, 0.5, 3) : CINEMA_TILE_FALLBACK_M
        const tw = th * (img.width && img.height ? img.width / img.height : 1)
        const aniso = Math.min(8, gl.capabilities.getMaxAnisotropy())
        diff.colorSpace = THREE.SRGBColorSpace
        nor.colorSpace = THREE.NoColorSpace
        rough.colorSpace = THREE.NoColorSpace
        for (const tx of [diff, nor, rough]) {
          tx.wrapS = tx.wrapT = THREE.RepeatWrapping
          tx.repeat.set(1 / tw, 1 / th) // world-metre UVs from the brick bag
          tx.anisotropy = aniso
          tx.needsUpdate = true
        }
        // warm matched albedo: scale the photo's mean to the procedural brick's mean (per channel, bounded)
        const pm = meanLinear(prev.map?.image as Img), cm = meanLinear(img)
        const gain = new THREE.Color(1.03, 1.0, 0.96) // slight warm bias
        if (pm && cm) {
          const g = (a: number, b: number) => THREE.MathUtils.clamp(a / Math.max(b, 1e-4), 0.6, 1.7)
          gain.multiply(new THREE.Color(g(pm.r, cm.r), g(pm.g, cm.g), g(pm.b, cm.b)))
        }
        const swap = () => {
          if (dead || applied) return
          m.map = diff
          m.bumpMap = null
          m.normalMap = nor
          m.normalMapType = THREE.TangentSpaceNormalMap
          m.normalScale.set(0.85, 0.85) // OpenGL (+Y) normals: no green flip
          m.roughnessMap = rough
          m.roughness = 1
          m.color.copy(gain)
          m.needsUpdate = true // new defines: recompiles with the same onBeforeCompile fill patch
          applied = true
        }
        // BRICK-UPLOAD-BUDGET: stage the GPU uploads at most one 1k map per animation frame (no three-texture hitch
        // in a single turn); the procedural brick stays bound until every map is resident, then all swap together
        // BRICK-CONTEXT: staging (step) lives at effect scope so a context restore can restart it
        staged = [diff, nor, rough]
        queue = staged.slice()
        swapFn = swap
        if (!lost && !isLost() && !raf) raf = window.requestAnimationFrame(step)
        else lost = true // webglcontextrestored starts staging
      })
      .catch(() => { window.clearTimeout(timer); giveUp() })

    return () => {
      window.clearTimeout(timer)
      if (raf) window.cancelAnimationFrame(raf)
      raf = 0
      dead = true
      unlisten()
      if (applied) {
        m.map = prev.map
        m.bumpMap = prev.bumpMap
        m.bumpScale = prev.bumpScale
        m.normalMap = prev.normalMap
        m.normalScale.copy(prev.normalScale)
        m.roughnessMap = prev.roughnessMap
        m.roughness = prev.roughness
        m.color.copy(prev.color)
        m.needsUpdate = true
      }
      loaded.splice(0).forEach((tx) => tx.dispose())
    }
  }, [mats, gl])
  // HOME-MOTION: bounded visual wind time (no jump on tab resume, held still under reduced motion); starts at 0
  // like the raw clock did, so the first frame looks identical. Visual-only: camera/animation timing untouched.
  const windT = useRef(0)
  const reducedMotion = useRef(false)
  useEffect(() => {
    const mq = typeof window !== 'undefined' && window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null
    if (!mq) return
    const on = () => { reducedMotion.current = mq.matches }
    on()
    mq.addEventListener?.('change', on)
    return () => mq.removeEventListener?.('change', on)
  }, [])
  useFrame((state, delta) => {
    syncGlazeSky(state.scene) // GLASS-SKY: shared horizon / zenith for the glaze (uniform copy only)
    // WIND-NAN: Math.max(NaN, 0) is NaN and would poison windT (and every uniform) forever; skip nonfinite /
    // non-positive deltas outright, keep the 1/20 s resume cap for finite ones
    if (!reducedMotion.current && Number.isFinite(delta) && delta > 0) windT.current += Math.min(delta, 1 / 20)
    const t = windT.current
    beamMat.uniforms.uTime.value = t
    ptMat.uniforms.uTime.value = t
    FILL.dapT.value = t
    // owner 12/24: the ~1M-triangle jacaranda crown is 600+ m away until the river pass: skip drawing it then (cost 10-17 ms/frame over Bondi and the harbour)
    const bl = homeGroup.current?.children.find((c) => c.name === 'home.merged.bloom'); if (bl) bl.visible = film.time >= 29
  })
  // PARTICLE-SCALE: uScale (px per world unit at view depth 1) is derived per draw from the viewport actually bound
  // for this pass (canvas viewport in device pixels, or the render target's own viewport for offscreen / scaled
  // passes and XR sub-views) and the active camera's current projection (P[1][1] = 1/tan(fov/2) incl. zoom and view
  // offset), instead of logical size.height * pixel ratio. No allocations: one module-level scratch Vector4.
  const ptRef = useRef<THREE.Points>(null)
  useEffect(() => {
    const pts = ptRef.current
    if (!pts) return
    const prev = pts.onBeforeRender
    pts.onBeforeRender = (renderer, _scene, camera) => {
      if (!(camera as THREE.PerspectiveCamera).isPerspectiveCamera) return
      renderer.getCurrentViewport(_ptVp)
      if (_ptVp.w > 0) ptMat.uniforms.uScale.value = _ptVp.w * camera.projectionMatrix.elements[5] * 0.5
    }
    return () => { pts.onBeforeRender = prev }
  }, [ptMat])

  const homeGroup = useRef<THREE.Group>(null)
  const shadowed = new Set(['brick', 'plain', 'wood', 'metal', 'lace', 'iron'])
  return (
    <group ref={homeGroup}>
      {(Object.keys(geos) as (keyof typeof geos)[]).map((k) => (
        <mesh key={k} name={`home.merged.${k}`} geometry={geos[k]} material={mats[k]} castShadow={shadowed.has(k)} receiveShadow={k !== 'glow' && k !== 'decal'} renderOrder={k === 'decal' ? 1 : 0} />
      ))}
      {/* HOME-BOUNDS: normal frustum culling. Beam verts are undisplaced (beamVert passes position through), so the
          computed sphere is exact; particle bounds include shader drift/fall + sprite radius (buildParticles). */}
      <mesh name="home.beams" geometry={beamGeo} material={beamMat} renderOrder={2} />
      <points ref={ptRef} name="home.particles" geometry={ptGeo} material={ptMat} renderOrder={3} />
      {/* warm ivory pendant + soft daylight bounce off the sunlit window reveal (no shadow maps, cheap) */}
      <pointLight position={[-0.8, 5.85, -563.2]} color="#ffd29a" intensity={16} distance={13} decay={2} />
      <pointLight position={[-2.9, 4.3, -561.0]} color="#fff1dc" intensity={3} distance={5} decay={2} />
    </group>
  )
}
