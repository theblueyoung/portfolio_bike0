import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { film, heroAt } from './RouteFilm'
import { LIGHT } from './Lighting'
import { SUN_COLOR } from './materials'
import { skyUniforms } from './Sky'

/**
 * RouteFilm cloud punch-through: a sunlit cumulus deck the hero climbs through in 0–4 s, with fast wisps whipping past the
 * camera and a thin high layer above, so the sky opens once the deck is behind. World space (rendered as a sibling of the
 * Rider root, never inherits its rotation / visibility). Laid out once per film from heroAt:
 * local frame = origin heroAt(0) on the ground, -Z = horizontal heading of the climb.
 *
 * Rendering: camera-facing instanced quads (no point-size cap, so puffs can be bigger than the screen), per-puff fake
 * sphere lighting from the sun, noise-eroded edges, back-to-front sorted every frame, faded out as they reach the lens.
 */
const DECK = 230, RING = 60, HIGH = 36, WISP = 150
const N = DECK + RING + HIGH + WISP
const BASE = 24 // deck base altitude (m)
const rnd = (i: number, k: number) => { const x = Math.sin(i * 127.1 + k * 311.7) * 43758.5453; return x - Math.floor(x) }
const sm = THREE.MathUtils.smoothstep

const VERT = /* glsl */ `
attribute vec3 aOff; attribute vec4 aShape; attribute float aTone;
uniform float uNear;
varying vec2 vP, vN; varying float vA, vTone, vSeed;
void main(){
  vec4 mv = modelViewMatrix * vec4(aOff, 1.);
  float sz = aShape.x; vec2 c = position.xy;
  mv.xy += vec2(c.x, c.y * aShape.w) * sz;                        // billboard, optionally flattened (stratus)
  float dz = -mv.z;
  vA = aShape.z * smoothstep(uNear, uNear + 2. + sz * .35, dz);   // dissolve as it reaches the lens instead of clipping
  float a = aShape.y * 6.2831; vN = mat2(cos(a), sin(a), -sin(a), cos(a)) * c;
  vP = c; vTone = aTone; vSeed = aShape.y;
  gl_Position = projectionMatrix * mv;
}`
const FRAG = /* glsl */ `
uniform vec3 uSun, uSunCol, uLit, uShade; uniform float uOpacity, uTime;
varying vec2 vP, vN; varying float vA, vTone, vSeed;
float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(h(i), h(i + vec2(1., 0.)), f.x), mix(h(i + vec2(0., 1.)), h(i + vec2(1., 1.)), f.x), f.y); }
float fbm(vec2 p){ float s = 0., a = .5; for (int i = 0; i < 4; i++) { s += a * vn(p); p = p * 2.03 + 17.1; a *= .5; } return s; }
void main(){
  float r = length(vP);
  if (r > 1.) discard;
  float n = fbm(vN * 1.7 + vSeed * 31. + vec2(uTime * .025, 0.));
  float dens = smoothstep(1., .18, r + (n - .5) * .95);           // soft, cauliflower-eroded rim
  float a = dens * vA * uOpacity;
  if (a < .003) discard;
  vec3 nrm = vec3(vP * 1.1 + (n - .5) * .7, sqrt(max(0., 1. - r * r)) + .2); // fake sphere normal (view space)
  nrm = normalize(nrm);
  float lam = clamp(dot(nrm, uSun) * .6 + .45, 0., 1.);
  float top = clamp(vTone + vP.y * .25, 0., 1.);                   // crowns lit, bellies in shade
  vec3 col = mix(uShade, uLit, lam * mix(.5, 1., top));
  col += uSunCol * pow(max(0., -uSun.z), 3.) * (1. - dens) * .55; // silver lining looking into the sun
  gl_FragColor = vec4(col, a);
  #include <colorspace_fragment>
}`

type Src = { off: Float32Array; shape: Float32Array; tone: Float32Array; z: Float32Array; ord: number[] }

const _o = new THREE.Vector3(), _f = new THREE.Vector3(), _rt = new THREE.Vector3(), _w = new THREE.Vector3(), _v = new THREE.Vector3()
const UP = new THREE.Vector3(0, 1, 0)

/** Lays the deck out around the film's track (local frame → world). */
function layout(src: Src) {
  heroAt(0, _o); heroAt(4, _f)
  _f.sub(_o).setY(0)
  if (_f.lengthSq() < 1e-6) _f.set(0, 0, -1)
  _f.normalize(); _rt.crossVectors(_f, UP).normalize()
  const O = _o.clone().setY(0), F = _f.clone(), R = _rt.clone()
  const toLocal = (p: THREE.Vector3, out: THREE.Vector3) => { _v.subVectors(p, O); return out.set(_v.dot(R), p.y, -_v.dot(F)) }
  // hero track in local space; the descent after the peak must stay in clear air
  const track: THREE.Vector3[] = []
  for (let i = 0; i <= 90; i++) track.push(toLocal(heroAt(i / 10, _w), new THREE.Vector3()))
  const peak = track.reduce((b, p, i) => (p.y > track[b].y ? i : b), 0)
  let n = 0
  const put = (x: number, y: number, z: number, size: number, alpha: number, aspect: number, tone: number, seed: number) => {
    _w.copy(O).addScaledVector(R, x).addScaledVector(UP, y).addScaledVector(F, -z)
    src.off.set([_w.x, _w.y, _w.z], n * 3)
    src.shape.set([size, seed, alpha, aspect], n * 4)
    src.tone[n] = tone
    n++
  }
  const clear = (x: number, y: number, z: number, size: number) => { // push puffs under the glide path; return false to drop
    let top = Infinity
    for (let j = peak; j < track.length; j++) {
      const p = track[j]
      if (Math.abs(z - p.z) < size * 0.6 + 6 && Math.abs(x - p.x) < size * 0.6 + 12) top = Math.min(top, p.y - 5 - size * 0.35)
    }
    return Math.min(y, top)
  }
  // 1) cumulus deck: flat bases, lumpy crowns, thinning out toward the glide
  for (let i = 0; i < DECK; i++) {
    const x = (rnd(i, 1) - 0.5) * 150, z = 40 - rnd(i, 2) * 150
    const crown = BASE + 11 + 11 * (0.5 + 0.5 * Math.sin(x * 0.045 + 1.3) * Math.cos(z * 0.05 - 0.7)) + rnd(i, 3) * 3
    const k = Math.sqrt(rnd(i, 4))
    let y = BASE + (crown - BASE) * k
    const size = THREE.MathUtils.lerp(26, 11, k) + rnd(i, 5) * 8 // wide at the base, tighter knots on the crowns
    y = clear(x, y, z, size)
    const edge = sm(z, -115, -80) * sm(Math.abs(x), 80, 55)
    const keep = y > BASE - 6
    put(x, y, z, size, keep ? (0.55 + rnd(i, 6) * 0.35) * edge : 0, k < 0.25 ? 0.6 : 1, (y - BASE) / (crown - BASE + 1e-3), rnd(i, 7))
  }
  // 2) the deck continuing out to the sides: a sea of cloud once above it
  for (let i = 0; i < RING; i++) {
    const s = rnd(i, 11) < 0.5 ? -1 : 1, x = s * (75 + rnd(i, 12) * 160), z = 60 - rnd(i, 13) * 180
    put(x, BASE + 4 + rnd(i, 14) * 12, z, 30 + rnd(i, 15) * 25, 0.7, 0.55, 0.4 + rnd(i, 16) * 0.5, rnd(i, 17))
  }
  // 3) thin high layer: depth above, the "open sky" after the punch-through
  for (let i = 0; i < HIGH; i++) {
    const x = (rnd(i, 21) - 0.5) * 320, z = 80 - rnd(i, 22) * 360
    put(x, 88 + rnd(i, 23) * 26, z, 45 + rnd(i, 24) * 45, 0.28 + rnd(i, 25) * 0.15, 0.28, 0.9, rnd(i, 26))
  }
  // 4) wisps hugging the climb: they whip past the lens and sell the speed
  for (let i = 0; i < WISP; i++) {
    const t = 0.5 + rnd(i, 31) * 4.2
    toLocal(heroAt(t, _w), _v)
    const s = rnd(i, 32) < 0.5 ? -1 : 1
    const x = _v.x + s * (3.5 + rnd(i, 33) * 15), y = _v.y + (rnd(i, 34) - 0.4) * 16, z = _v.z + (rnd(i, 35) - 0.5) * 12
    const inDeck = sm(y, BASE - 8, BASE) * (1 - sm(y, BASE + 30, BASE + 40))
    put(x, y, z, 3 + rnd(i, 36) * 7, (0.3 + rnd(i, 37) * 0.3) * (0.45 + 0.55 * inDeck), 0.55 + rnd(i, 38) * 0.45, 0.6, rnd(i, 39))
  }
}

export default function Flight() {
  const mesh = useRef<THREE.Mesh>(null!)
  const laid = useRef(false)
  const { geo, mat, src } = useMemo(() => {
    const geo = new THREE.InstancedBufferGeometry()
    geo.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3))
    geo.setIndex([0, 1, 2, 0, 2, 3])
    for (const [k, s] of [['aOff', 3], ['aShape', 4], ['aTone', 1]] as const) {
      const a = new THREE.InstancedBufferAttribute(new Float32Array(N * s), s); a.setUsage(THREE.DynamicDrawUsage); geo.setAttribute(k, a)
    }
    geo.instanceCount = N
    const mat = new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false,
      uniforms: {
        uNear: { value: 1.2 }, uOpacity: { value: 0 }, uTime: { value: 0 },
        uSun: { value: new THREE.Vector3() }, uSunCol: { value: new THREE.Color() }, uLit: { value: new THREE.Color() }, uShade: { value: new THREE.Color() },
      },
    })
    const src: Src = { off: new Float32Array(N * 3), shape: new Float32Array(N * 4), tone: new Float32Array(N), z: new Float32Array(N), ord: Array.from({ length: N }, (_, i) => i) }
    return { geo, mat, src }
  }, [])

  useFrame((state) => {
    const m = mesh.current
    if (!film.active) { m.visible = false; laid.current = false; return }
    if (!laid.current) { layout(src); laid.current = true } // once per film run
    const t = film.time
    const op = sm(t, 0, 0.4) * (1 - sm(t, 9, 10.5))
    m.visible = op > 0.001
    if (!m.visible) return
    const cam = state.camera, u = mat.uniforms
    u.uOpacity.value = op; u.uTime.value = state.clock.elapsedTime
    u.uSun.value.copy(LIGHT.dir).transformDirection(cam.matrixWorldInverse)
    u.uSunCol.value.copy(SUN_COLOR)
    u.uLit.value.copy(SUN_COLOR).lerp(_white, 0.55).multiplyScalar(1.05)
    u.uShade.value.copy(skyUniforms.uHorizon.value).lerp(_slate, 0.55)
    // back-to-front by view depth (normal blending of soft puffs needs it)
    const e = cam.matrixWorldInverse.elements, { off, shape, tone, z, ord } = src
    for (let i = 0; i < N; i++) z[i] = e[2] * off[i * 3] + e[6] * off[i * 3 + 1] + e[10] * off[i * 3 + 2] + e[14]
    ord.sort((a, b) => z[a] - z[b])
    const A = geo.attributes as unknown as Record<'aOff' | 'aShape' | 'aTone', THREE.InstancedBufferAttribute>
    const O = A.aOff.array as Float32Array, S = A.aShape.array as Float32Array, T = A.aTone.array as Float32Array
    for (let j = 0; j < N; j++) {
      const i = ord[j]
      O[j * 3] = off[i * 3]; O[j * 3 + 1] = off[i * 3 + 1]; O[j * 3 + 2] = off[i * 3 + 2]
      S[j * 4] = shape[i * 4]; S[j * 4 + 1] = shape[i * 4 + 1]; S[j * 4 + 2] = shape[i * 4 + 2]; S[j * 4 + 3] = shape[i * 4 + 3]
      T[j] = tone[i]
    }
    A.aOff.needsUpdate = A.aShape.needsUpdate = A.aTone.needsUpdate = true
  })
  return <mesh ref={mesh} geometry={geo} material={mat} frustumCulled={false} renderOrder={3} visible={false} />
}
const _white = new THREE.Color(1, 1, 1), _slate = new THREE.Color('#8d9bb6')
