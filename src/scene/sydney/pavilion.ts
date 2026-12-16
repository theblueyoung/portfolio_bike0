import * as THREE from 'three'
import { PBR_COMMON, PBR_ROUGHNESS, PBR_NORMAL } from './pbr'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { releaseTree, LOD_HYSTERESIS } from './release'

/**
 * Australian beach pavilion (inter-war seaside civic style: long two-storey block, round-arched ground-floor arcade,
 * rendered cream walls, white trim, terracotta hip roof, raised central portico). Original design, generic style — not
 * a replica of any specific building.
 *
 * Pure three.js builder (no React, no DOM, no textures) so it can be unit-tested in Node.
 * Origin = ground centre of the footprint; the arcade faces +Z. Units: metres.
 *
 * LOD
 *   high  (< lodDistance): extruded arch bays, piers, trims, framed windows, tiled roof shader.   budget ≤ 8 draw calls
 *   low   (≥ lodDistance, default 220 m): one merged vertex-coloured mesh (massing + flat arch / window openings + roof). 1 draw call
 */

export interface PavilionOptions {
  length?: number      // x extent of the main block (m)
  depth?: number       // z extent (m)
  bay?: number         // arcade bay width (m)
  lodDistance?: number // switch distance (m)
  castShadow?: boolean
}

export const PAVILION_BUDGET = { high: { drawCalls: 8, triangles: 24000 }, low: { drawCalls: 1, triangles: 400 } }

const C = {
  wall: '#efe2c6', trim: '#fbf6ea', loggia: '#cdbd9c', roof: '#c2694a', glass: '#2c4452', frame: '#f4f1e8',
}

// ---------- shared dimensions ----------
function dims(o: PavilionOptions) {
  const bay = o.bay ?? 4
  const nBays = Math.max(5, Math.round((o.length ?? 60) / bay) | 1) // odd → a centre bay exists
  const L = nBays * bay
  const D = o.depth ?? 14
  const nSide = Math.max(2, Math.round(D / bay))
  const sideBay = D / nSide
  return {
    bay, nBays, L, D, nSide, sideBay,
    H1: 4.6,            // ground floor (arcade) height
    H2: 3.7,            // upper floor
    T: 0.55,            // arcade wall thickness
    LOGGIA: 3.2,        // loggia depth behind the arcade
    ARCH_W: bay * 0.68, // arch clear width
    SPRING: 2.7,        // springing height of the arch
    ROOF_H: 3.0, EAVE: 0.7,
    PORT_BAYS: 3, PORT_OUT: 1.6, PORT_H: 11.4, // central portico
  }
}
type Dims = ReturnType<typeof dims>

// ---------- geometry helpers ----------
/** one arcade bay: rectangle with a round-arched opening, extruded through the wall (centred on x, base at y=0, z from -T/2..T/2) */
function archBayGeometry(w: number, h: number, archW: number, spring: number, t: number, segs = 10) {
  const s = new THREE.Shape()
  s.moveTo(-w / 2, 0); s.lineTo(w / 2, 0); s.lineTo(w / 2, h); s.lineTo(-w / 2, h); s.lineTo(-w / 2, 0)
  const r = archW / 2, hole = new THREE.Path()
  hole.moveTo(-r, 0); hole.lineTo(-r, spring); hole.absarc(0, spring, r, Math.PI, 0, true); hole.lineTo(r, 0); hole.lineTo(-r, 0)
  s.holes.push(hole)
  const g = new THREE.ExtrudeGeometry(s, { depth: t, bevelEnabled: false, curveSegments: segs })
  g.translate(0, 0, -t / 2)
  return g
}

/** hip roof over a w × d rectangle (w ≥ d), eave at y=0 */
function hipRoofGeometry(w: number, d: number, h: number) {
  const hw = w / 2, hd = d / 2, rr = Math.max(0, hw - hd)
  const A = [-hw, 0, hd], B = [hw, 0, hd], Cc = [hw, 0, -hd], Dd = [-hw, 0, -hd], R1 = [-rr, h, 0], R2 = [rr, h, 0]
  const tri = (...p: number[][]) => p.flat()
  const pos = [
    ...tri(A, B, R2), ...tri(A, R2, R1),   // front
    ...tri(Cc, Dd, R1), ...tri(Cc, R1, R2), // back
    ...tri(B, Cc, R2),                      // right
    ...tri(Dd, A, R1),                      // left
    ...tri(A, Dd, Cc), ...tri(A, Cc, B),    // soffit (underside)
  ]
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.computeVertexNormals()
  return g
}

function boxAt(cx: number, cy: number, cz: number, sx: number, sy: number, sz: number) {
  return new THREE.BoxGeometry(sx, sy, sz).translate(cx, cy, cz)
}
function colorize(g: THREE.BufferGeometry, hex: string) {
  const geo = g.index ? g.toNonIndexed() : g
  const c = new THREE.Color(hex), n = geo.attributes.position.count, a = new Float32Array(n * 3)
  for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b }
  geo.setAttribute('color', new THREE.BufferAttribute(a, 3))
  if (geo.attributes.uv) geo.deleteAttribute('uv')
  return geo
}

// ---------- materials ----------
/** terracotta tile courses: horizontal course shadow lines + staggered joints, from world position (no texture) */
function tileMaterial() {
  const m = new THREE.MeshStandardMaterial({ color: C.roof, roughness: 0.82, side: THREE.DoubleSide })
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vTP;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvTP = (modelMatrix * vec4(transformed, 1.0)).xyz;')
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vTP;\n' + PBR_COMMON)
      .replace('#include <color_fragment>', `#include <color_fragment>
float pH = 0.0; float pR = -1.0;
{
  float row = vTP.y * 3.4;                                  // ~0.29 m courses
  float fr = fract(row);
  float course = smoothstep(0.0, 0.18, fr) * (1.0 - smoothstep(0.86, 1.0, fr) * 0.6);
  float along = (abs(vNormal.x) > abs(vNormal.z) ? vTP.z : vTP.x) * 4.2 + floor(row) * 0.5; // staggered barrel joints
  float joint = smoothstep(0.0, 0.08, abs(fract(along) - 0.5) * 2.0);
  float tone = fract(sin(dot(floor(vec2(along, row)), vec2(12.9898, 78.233))) * 43758.5453);
  float fw = max(fwidth(row), fwidth(along)); float aa = 1.0 - smoothstep(0.25, 0.6, fw); float bf = 1.0 - smoothstep(0.08, 0.2, fw);          // fade to the mean when a course spans < ~3 px (moiré)
  diffuseColor.rgb *= mix(0.86, mix(0.72, 1.0, course) * mix(0.82, 1.0, joint) * (0.92 + tone * 0.14), aa);
  float dist = 1.0 - smoothstep(0.015, 0.05, fwidth(vTP.y));
  pH = (course * 0.008 + joint * 0.004) * bf * dist;                           // tile lips + barrel joints
  pR = 0.7 + 0.12 * tone + 0.1 * (1.0 - course);
}`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n' + PBR_ROUGHNESS)
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n' + PBR_NORMAL)
  }
  m.customProgramCacheKey = () => 'pavilion-tiles'
  return m
}

/** painted render (stucco): fine grain relief, roughness variation, grime rising from the base (object-local y) */
function renderMaterial(color: string, roughness: number, key: string) {
  const m = new THREE.MeshStandardMaterial({ color, roughness })
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRP; varying float vRY;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvec4 rLP = vec4(transformed, 1.0);\n#ifdef USE_INSTANCING\nrLP = instanceMatrix * rLP;\n#endif\nvRP = (modelMatrix * rLP).xyz; vRY = rLP.y;')
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRP; varying float vRY;\n' + PBR_COMMON)
      .replace('#include <color_fragment>', `#include <color_fragment>
float fwP = fwidth(vRP.y + vRP.x);
float dist = 1.0 - smoothstep(0.015, 0.05, fwP);
float gNear = 1.0 - smoothstep(0.03, 0.09, fwP);                  // far: fine grain mean, no noise taps (blot is large-scale, kept)
float g = gNear > 0.0 ? mix(0.5, pbrFbm(vRP * 6.0), gNear) : 0.5, blot = pbrFbm(vRP * 0.7);
float grime = (1.0 - smoothstep(0.0, 0.9, vRY + (blot - 0.5) * 0.4)) * 0.16;   // splash-back at the foot
diffuseColor.rgb *= (0.95 + 0.08 * blot) * (1.0 - grime);
float pH = g * 0.0012 * dist; float pR = ${roughness.toFixed(2)} + 0.06 * (g - 0.5) - grime * 0.2;`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n' + PBR_ROUGHNESS)
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n' + PBR_NORMAL)
  }
  m.customProgramCacheKey = () => key
  return m
}

export function pavilionMaterials() {
  return {
    wall: renderMaterial(C.wall, 0.9, 'pavilion-render-wall'),
    trim: new THREE.MeshStandardMaterial({ color: C.trim, roughness: 0.75 }),
    loggia: renderMaterial(C.loggia, 0.95, 'pavilion-render-loggia'),
    roof: tileMaterial(),
    frame: new THREE.MeshStandardMaterial({ color: C.frame, roughness: 0.6 }),
    glass: new THREE.MeshStandardMaterial({ color: C.glass, roughness: 0.12, metalness: 0.2, envMapIntensity: 0.6 }),
    low: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 }),
  }
}
export type PavilionMaterials = ReturnType<typeof pavilionMaterials>

// ---------- instanced helper ----------
function instanced(geo: THREE.BufferGeometry, mat: THREE.Material, mats: THREE.Matrix4[], name: string, cast: boolean) {
  const im = new THREE.InstancedMesh(geo, mat, mats.length)
  mats.forEach((m, i) => im.setMatrixAt(i, m))
  im.instanceMatrix.needsUpdate = true
  im.computeBoundingSphere()
  im.castShadow = cast; im.receiveShadow = true; im.name = name
  return im
}
const M = (x: number, y: number, z: number, ry = 0, sx = 1, sy = 1, sz = 1) =>
  new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), ry), new THREE.Vector3(sx, sy, sz))

// ---------- high detail ----------
function buildHigh(d: Dims, mat: PavilionMaterials, cast: boolean) {
  const g = new THREE.Group(); g.name = 'pavilion-high'
  const { L, D, bay, nBays, nSide, sideBay, H1, H2, T, LOGGIA, ARCH_W, SPRING, ROOF_H, EAVE, PORT_BAYS, PORT_OUT, PORT_H } = d
  const zf = D / 2 - T / 2 // arcade wall centre plane (front)
  const portHalf = (PORT_BAYS * bay) / 2

  // 1) arcade bays (front, both short sides) — one instanced extruded geometry (front bay size; side bays scaled in x)
  const bayGeo = archBayGeometry(bay, H1, ARCH_W, SPRING, T)
  const bays: THREE.Matrix4[] = []
  for (let i = 0; i < nBays; i++) {
    const x = -L / 2 + bay * (i + 0.5)
    if (Math.abs(x) < portHalf) continue // portico bays handled below
    bays.push(M(x, 0, zf))
  }
  for (const s of [-1, 1]) for (let j = 0; j < nSide; j++) {
    const z = -D / 2 + sideBay * (j + 0.5)
    bays.push(M(s * (L / 2 - T / 2), 0, z, Math.PI / 2, sideBay / bay, 1, 1))
  }
  // portico: taller arches (scaled bay), set forward
  for (let k = 0; k < PORT_BAYS; k++) {
    const x = -portHalf + bay * (k + 0.5)
    bays.push(M(x, 0, zf + PORT_OUT, 0, 1, 1.32, 1))
  }
  g.add(instanced(bayGeo, mat.wall, bays, 'arcade', cast))

  // 2) wall boxes: upper storey shell, back wall, portico mass, corner piers  (instanced unit box)
  const unit = new THREE.BoxGeometry(1, 1, 1)
  const walls: THREE.Matrix4[] = []
  const box = (cx: number, cy: number, cz: number, sx: number, sy: number, sz: number) => walls.push(M(cx, cy, cz, 0, sx, sy, sz))
  box(0, H1 + H2 / 2, 0, L, H2, D)                                   // upper storey block (full footprint)
  box(0, H1 / 2, -D / 2 + (D - LOGGIA - T) / 2, L - 2 * T, H1, D - LOGGIA - T) // ground-floor rooms behind the loggia (back wall flush with the upper storey)
  const portD = PORT_OUT + T
  box(0, H1 * 1.32 + (PORT_H - H1 * 1.32) / 2, D / 2 + PORT_OUT / 2, PORT_BAYS * bay + 0.4, PORT_H - H1 * 1.32, portD) // portico upper mass
  for (const s of [-1, 1]) box(s * (portHalf + 0.25), H1 * 1.32 / 2, D / 2 + PORT_OUT / 2, 0.5, H1 * 1.32, portD)      // portico side cheeks
  for (const s of [-1, 1]) box(s * (L / 2 - 0.35), (H1 + H2 + 0.1) / 2, D / 2 - 0.35, 0.9, H1 + H2 + 0.1, 0.9)              // corner piers
  g.add(instanced(unit, mat.wall, walls, 'walls', cast))

  // 3) loggia back wall + ceiling (darker, receives the arcade shadow)
  const lg = mergeGeometries([
    boxAt(0, H1 / 2, D / 2 - T - LOGGIA + 0.1, L - 2 * T, H1, 0.2),
    boxAt(0, H1 - 0.1, D / 2 - T - LOGGIA / 2, L - 2 * T, 0.2, LOGGIA),
  ])!
  const loggia = new THREE.Mesh(lg, mat.loggia); loggia.receiveShadow = true; loggia.name = 'loggia'; g.add(loggia)

  // 4) trims: floor string course, eave cornice, portico cornice + parapet steps, plinth
  const trims: THREE.Matrix4[] = []
  const tbox = (cx: number, cy: number, cz: number, sx: number, sy: number, sz: number) => trims.push(M(cx, cy, cz, 0, sx, sy, sz))
  tbox(0, H1 + 0.12, 0, L + 0.3, 0.24, D + 0.3)
  tbox(0, H1 + H2 - 0.1, 0, L + 0.5, 0.3, D + 0.5)
  tbox(0, 0.15, D / 2 + 0.05, L + 0.2, 0.3, 0.2)
  tbox(0, PORT_H - 0.15, D / 2 + PORT_OUT / 2, PORT_BAYS * bay + 1.0, 0.35, portD + 0.5)
  tbox(0, PORT_H + 0.45, D / 2 + PORT_OUT / 2, PORT_BAYS * bay * 0.55, 0.9, portD * 0.7)  // stepped parapet
  tbox(0, PORT_H + 1.15, D / 2 + PORT_OUT / 2, PORT_BAYS * bay * 0.25, 0.5, portD * 0.5)
  tbox(0, H1 * 1.32 + 0.12, D / 2 + PORT_OUT + T / 2 + 0.02, PORT_BAYS * bay + 0.6, 0.24, 0.2)
  g.add(instanced(unit, mat.trim, trims, 'trims', cast))

  // 5) upper windows: frame (+ mullion/transom) and glass, one per bay on the front and back, one per side bay
  const WIN_W = bay * 0.42, WIN_H = 2.0, wy = H1 + 0.55 + WIN_H / 2
  const frames: THREE.Matrix4[] = [], glass: THREE.Matrix4[] = []
  // layered front-to-back offsets along the wall normal so nothing coincides (no z-fighting): frame < glass < bars < sill
  const win = (x: number, z: number, ry: number, out: number) => {
    const nx = Math.sin(ry), nz = Math.cos(ry)
    const at = (o: number) => [x + nx * (out + o), z + nz * (out + o)] as const
    let p = at(0.0);  frames.push(M(p[0], wy, p[1], ry, WIN_W + 0.22, WIN_H + 0.22, 0.06))            // surround, front +0.03
    p = at(0.045);    glass.push(M(p[0], wy, p[1], ry, WIN_W, WIN_H, 0.02))                          // glass,    front +0.055
    p = at(0.075);    frames.push(M(p[0], wy, p[1], ry, 0.06, WIN_H, 0.04))                          // mullion,  front +0.095
    frames.push(M(p[0], wy + WIN_H * 0.22, p[1], ry, WIN_W, 0.06, 0.04))                              // transom
    p = at(0.09);     frames.push(M(p[0], wy - WIN_H / 2 - 0.12, p[1], ry, WIN_W + 0.34, 0.1, 0.18))  // sill
  }
  for (let i = 0; i < nBays; i++) {
    const x = -L / 2 + bay * (i + 0.5)
    if (Math.abs(x) >= portHalf) win(x, D / 2, 0, 0.04)
    win(x, -D / 2, Math.PI, 0.04)
  }
  for (const s of [-1, 1]) for (let j = 0; j < nSide; j++) win(s * (L / 2), -D / 2 + sideBay * (j + 0.5), s * Math.PI / 2, 0.04)
  // portico: one tall central window
  const pz = D / 2 + PORT_OUT + T / 2 // portico front face
  frames.push(M(0, H1 * 1.32 + 2.4, pz + 0.04, 0, 2.2, 3.2, 0.08))
  glass.push(M(0, H1 * 1.32 + 2.4, pz + 0.08, 0, 1.8, 2.8, 0.06))
  frames.push(M(0, H1 * 1.32 + 2.4, pz + 0.12, 0, 0.08, 2.8, 0.06))
  frames.push(M(0, H1 * 1.32 + 2.4 + 0.7, pz + 0.12, 0, 1.8, 0.08, 0.06))
  frames.push(M(0, H1 * 1.32 + 0.75, pz + 0.1, 0, 2.6, 0.12, 0.22))
  g.add(instanced(unit, mat.frame, frames, 'frames', false))
  g.add(instanced(unit, mat.glass, glass, 'glass', false))

  // 6) roof: main hip + small hip over the portico parapet zone is replaced by the stepped parapet (flat) — one mesh
  const roof = new THREE.Mesh(hipRoofGeometry(L + EAVE * 2, D + EAVE * 2, ROOF_H).translate(0, H1 + H2, 0), mat.roof)
  roof.castShadow = cast; roof.receiveShadow = true; roof.name = 'roof'
  g.add(roof)
  return g
}

// ---------- low detail (single merged mesh) ----------
function buildLow(d: Dims, mat: PavilionMaterials, cast: boolean) {
  const { L, D, bay, nBays, nSide, sideBay, H1, H2, ROOF_H, EAVE, PORT_BAYS, PORT_OUT, PORT_H, T, ARCH_W, SPRING } = d
  const portD = PORT_OUT + T, portHalf = (PORT_BAYS * bay) / 2
  const zf = D / 2 - 0.8 + 0.02, zp = D / 2 + PORT_OUT + T / 2 + 0.02   // just proud of the massing / portico faces
  // flat openings that keep the near level's rhythm at the switch: arched arcade openings + upper windows (2–8 tris each)
  const arch = new THREE.ShapeGeometry((() => { const r = ARCH_W / 2, sh = new THREE.Shape(); sh.moveTo(-r, 0); sh.lineTo(r, 0); sh.lineTo(r, SPRING); sh.absarc(0, SPRING, r, 0, Math.PI, false); sh.lineTo(-r, 0); return sh })(), 3)
  const winQ = new THREE.PlaneGeometry(bay * 0.42 + 0.22, 2.2), wy = H1 + 0.55 + 1.0
  const OPEN = '#8f7e62', WIN = '#46555c'
  const at = (g: THREE.BufferGeometry, x: number, y: number, z: number, ry: number, sy = 1) => g.clone().scale(1, sy, 1).rotateY(ry).translate(x, y, z)
  const openings: THREE.BufferGeometry[] = [], wins: THREE.BufferGeometry[] = []
  for (let i = 0; i < nBays; i++) {
    const x = -L / 2 + bay * (i + 0.5)
    if (Math.abs(x) < portHalf) openings.push(at(arch, x, 0, zp, 0, 1.32))
    else { openings.push(at(arch, x, 0, zf, 0)); wins.push(at(winQ, x, wy, zf, 0)) }
    wins.push(at(winQ, x, wy, -D / 2 + 0.4 - 0.02, Math.PI))
  }
  for (const s of [-1, 1]) for (let j = 0; j < nSide; j++) {
    const z = -D / 2 + sideBay * (j + 0.5)
    openings.push(at(arch, s * (L / 2 + 0.02), 0, z, s * Math.PI / 2)); wins.push(at(winQ, s * (L / 2 + 0.02), wy, z, s * Math.PI / 2))
  }
  wins.push(at(new THREE.PlaneGeometry(2.2, 3.2), 0, H1 * 1.32 + 2.4, zp, 0))
  const parts = [
    colorize(boxAt(0, (H1 + H2) / 2, -0.4, L, H1 + H2, D - 0.8), C.wall),
    ...openings.map((g) => colorize(g, OPEN)), ...wins.map((g) => colorize(g, WIN)),
    colorize(boxAt(0, PORT_H / 2, D / 2 + PORT_OUT / 2, PORT_BAYS * bay + 0.4, PORT_H, portD), C.wall),
    colorize(boxAt(0, PORT_H + 0.45, D / 2 + PORT_OUT / 2, PORT_BAYS * bay * 0.55, 0.9, portD * 0.7), C.trim),
    colorize(hipRoofGeometry(L + EAVE * 2, D + EAVE * 2, ROOF_H).translate(0, H1 + H2, 0), C.roof),
  ]
  const mesh = new THREE.Mesh(mergeGeometries(parts)!, mat.low)
  mesh.castShadow = cast; mesh.receiveShadow = true; mesh.name = 'pavilion-low'
  return mesh
}

/** Build the pavilion as a THREE.LOD. Pass shared materials to reuse them across several pavilions. */
export function buildPavilion(o: PavilionOptions = {}, materials: PavilionMaterials = pavilionMaterials()) {
  const d = dims(o)
  const cast = o.castShadow ?? true
  const lod = new THREE.LOD(); lod.name = 'beach-pavilion'
  lod.addLevel(buildHigh(d, materials, cast), 0)
  lod.addLevel(buildLow(d, materials, cast), o.lodDistance ?? 220, LOD_HYSTERESIS)
  lod.userData.dims = { length: d.L, depth: d.D + d.PORT_OUT, height: Math.max(d.PORT_H + 1.4, d.H1 + d.H2 + d.ROOF_H) }
  return lod
}

/** draw calls (per render pass) and triangles of one LOD level */
export function levelStats(level: THREE.Object3D) {
  let drawCalls = 0, triangles = 0
  level.traverse((o) => {
    const m = o as THREE.Mesh
    if (!m.isMesh) return
    drawCalls++
    const g = m.geometry, tris = (g.index ? g.index.count : g.attributes.position.count) / 3
    triangles += tris * ((o as THREE.InstancedMesh).isInstancedMesh ? (o as THREE.InstancedMesh).count : 1)
  })
  return { drawCalls, triangles }
}

/** release geometries (materials are disposed by the owner of the shared set) */
export function disposePavilion(lod: THREE.LOD, mats?: PavilionMaterials) { return releaseTree(lod, mats ? Object.values(mats) : []) }

/** Build with its own materials; `dispose()` frees everything (used by the component and the lifecycle test). */
export function createPavilion(o: PavilionOptions = {}) {
  const mats = pavilionMaterials(), lod = buildPavilion(o, mats)
  return { object: lod, lod, mats, dispose: () => disposePavilion(lod, mats) }
}
