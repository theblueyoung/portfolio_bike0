import { useEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { journey } from '../store/journey'
import { tangentAt, UP } from './path'
import { skyUniforms } from './Sky'
import { groundMaterial, SUN_COLOR, SUN_DIR } from './materials'
import { QUALITY } from '../config/quality'
import { film, FILM_CUT } from './RouteFilm'
import { story } from '../store/story'

/** ?cinema=0 forces the original procedural dome everywhere (no HDR fetch at all). */
const CINEMA = typeof window === 'undefined' || new URLSearchParams(window.location.search).get('cinema') !== '0'
const HDR_URL = `${import.meta.env.BASE_URL}cinema/kloofendal_48d_partly_cloudy_puresky_1k.hdr`
/** below 1: the HDR only supplies fill / reflections, the direct sun keeps the contrast */
const HDR_GAIN = 0.85
const lum = (c: THREE.Color) => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b

/** Area-weighted mean luminance (sun clipped so it doesn't double the real sun light) + sun azimuth of an equirect HDR. Strided: cheap. */
function calibrate(tex: THREE.DataTexture) {
  const { data, width: w, height: h } = tex.image as { data: ArrayLike<number>; width: number; height: number }
  const half = data instanceof Uint16Array
  const f = (i: number) => (half ? THREE.DataUtils.fromHalfFloat(data[i]) : data[i])
  let sum = 0, wsum = 0, peak = -1, peakU = 0
  for (let y = 0; y < h; y += 4) {
    const lat = (0.5 - (y + 0.5) / h) * Math.PI // row 0 = top of the sky
    const cw = Math.cos(lat)
    for (let x = 0; x < w; x += 4) {
      const i = (y * w + x) * 4
      const l = 0.2126 * f(i) + 0.7152 * f(i + 1) + 0.0722 * f(i + 2)
      sum += Math.min(l, 4) * cw; wsum += cw
      if (lat > 0 && l > peak) { peak = l; peakU = (x + 0.5) / w }
    }
  }
  const phi = (peakU - 0.5) * Math.PI * 2 // three's equirect: u = atan(z, x) / 2π + 0.5
  const yaw = phi - Math.atan2(SUN_DIR.z, SUN_DIR.x) // rotate the HDR's sun onto the scene sun's azimuth
  return { mean: Math.max(sum / Math.max(wsum, 1e-6), 1e-4), yaw }
}

/** Effective light direction (follows the sky's time of day). ContactShadow reads it so baked + real shadows agree. */
export const LIGHT = { dir: SUN_DIR.clone() }

const WARM = new THREE.Color(1, 0.66, 0.46)
const WHITE = new THREE.Color(1, 1, 1)
const c1 = new THREE.Color(), c2 = new THREE.Color()
const tan = new THREE.Vector3()
const smooth = THREE.MathUtils.smoothstep

/** Tiny gradient dome (sky top / horizon / ground bounce + sun lobe) baked to a PMREM for soft reflections. No external HDR. */
function makeDome() {
  const u = {
    uTop: { value: new THREE.Color() }, uHor: { value: new THREE.Color() }, uGnd: { value: new THREE.Color() },
    uSunCol: { value: new THREE.Color() }, uSun: { value: new THREE.Vector3() },
  }
  const scene = new THREE.Scene()
  scene.add(new THREE.Mesh(new THREE.SphereGeometry(10, 24, 12), new THREE.ShaderMaterial({
    uniforms: u, side: THREE.BackSide, depthWrite: false,
    vertexShader: 'varying vec3 d; void main(){ d = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: `uniform vec3 uTop, uHor, uGnd, uSunCol, uSun; varying vec3 d;
      void main(){
        float h = d.y;
        vec3 c = h > 0. ? mix(uHor, uTop, pow(h, .6)) : mix(uHor, uGnd, smoothstep(0., .35, -h));
        float s = max(dot(normalize(d), uSun), 0.);
        c += uSunCol * (pow(s, 48.) * 5. + pow(s, 6.) * .45);
        gl_FragColor = vec4(c, 1.);
      }`,
  })))
  return { scene, u }
}

export default function Lighting({ sun }: { sun: React.RefObject<THREE.DirectionalLight | null> }) {
  const { gl, scene } = useThree()
  const hemi = useRef<THREE.HemisphereLight>(null!)
  const rim = useRef<THREE.DirectionalLight>(null)
  const bounce = useRef<THREE.DirectionalLight>(null)
  const env = useMemo(() => (QUALITY.envLight ? {
    dome: makeDome(), pmrem: new THREE.PMREMGenerator(gl), rt: null as THREE.WebGLRenderTarget | null, t: 9, sig: -1,
    /** real HDR (Sydney daytime film only); `use` = what scene.environment currently shows, `fade` dips the intensity for an unveiled swap */
    hdr: null as { rt: THREE.WebGLRenderTarget; mean: number; yaw: number } | null, use: false, fade: 1,
  } : null), [gl])

  useEffect(() => () => {
    if (!env) return
    scene.environment = null
    scene.environmentRotation.set(0, 0, 0)
    env.rt?.dispose(); env.hdr?.rt.dispose(); env.pmrem.dispose()
    env.rt = null; env.hdr = null; env.use = false
  }, [env, scene])

  // High tier only (env exists only there): fetch + prefilter the HDR once, a moment after start-up so it never competes with the first frames.
  useEffect(() => {
    if (!env || !CINEMA) return
    let dead = false
    const id = setTimeout(async () => {
      try {
        const { HDRLoader } = await import('three/examples/jsm/loaders/HDRLoader.js')
        if (dead) return
        const tex = await new HDRLoader().loadAsync(HDR_URL)
        if (dead) { tex.dispose(); return }
        const cal = calibrate(tex)
        tex.mapping = THREE.EquirectangularReflectionMapping
        const rt = env.pmrem.fromEquirectangular(tex)
        tex.dispose() // the source texture is no longer needed once prefiltered
        if (dead) { rt.dispose(); return }
        env.hdr?.rt.dispose()
        env.hdr = { rt, ...cal }
      } catch (e) {
        if (!dead) console.warn('[lighting] cinema HDR unavailable, keeping the procedural dome', e)
      }
    }, 1500)
    return () => { dead = true; clearTimeout(id) }
  }, [env])

  useFrame((_, dtRaw) => {
    // runs after Rig (priority -1), so the sky / fog / ground colours it just wrote are this frame's time of day
    const hor = skyUniforms.uHorizon.value, top = skyUniforms.uTop.value, gnd = groundMaterial.color
    const low = smooth(hor.r - hor.b, 0.3, 0.72)
    LIGHT.dir.set(SUN_DIR.x, Math.max(0.24, THREE.MathUtils.lerp(SUN_DIR.y, 0.1, low)), SUN_DIR.z).normalize() // floor keeps shadows from stretching to grazing

    const s = sun.current
    if (s) {
      s.position.copy(s.target.position).addScaledVector(LIGHT.dir, 90)
      s.color.copy(SUN_COLOR).lerp(WARM, low)
      s.intensity = QUALITY.sunIntensity * (1 - 0.12 * low)
    }
    // sky above, warm bounce from the (chapter-coloured) ground below — not a flat brown
    hemi.current.color.copy(hor).lerp(top, 0.55)
    hemi.current.groundColor.copy(gnd).lerp(c1.copy(SUN_COLOR).lerp(WARM, low), 0.28).multiplyScalar(0.9)
    if (bounce.current) bounce.current.color.copy(gnd).lerp(SUN_COLOR, 0.4)
    if (rim.current) { // from ahead of the rider, over the road: cool edge light separating the silhouette from the background
      tangentAt(journey.current, tan)
      rim.current.position.copy(tan).multiplyScalar(0.8).addScaledVector(UP, 0.55).normalize().multiplyScalar(10)
      rim.current.color.copy(hor).lerp(WHITE, 0.4)
    }
    if (env) {
      env.t += dtRaw
      // Sydney daytime film only (past the cloud cut, not dusk); Seoul, dusk, the ride and any load failure stay on the dome.
      const want = !!env.hdr && film.active && film.time >= FILM_CUT[0] && low < 0.35
      if (want !== env.use) {
        // under the white cloud veil the swap is invisible; otherwise (e.g. HDR arriving mid-flight) dip the intensity, swap, come back
        if (story.wash > 0.5 || env.fade <= 0.35) {
          env.use = want
          if (!want) { env.sig = -1; env.t = 9 } // back to the dome: rebake right away for the current time of day
        } else env.fade = Math.max(0.35, env.fade - dtRaw / 0.3)
      } else env.fade = Math.min(1, env.fade + dtRaw / 0.3)

      if (env.use && env.hdr) { // no dome rebakes while the HDR is showing
        scene.environment = env.hdr.rt.texture
        scene.environmentRotation.set(0, env.hdr.yaw, 0)
        // calibrated to the dome's energy for the current sky colours, so the switch changes quality, not exposure
        const domeLum = 0.5 * lum(hor) + 0.3 * lum(top) + 0.2 * 0.8 * lum(gnd)
        scene.environmentIntensity = QUALITY.envIntensity * THREE.MathUtils.clamp(domeLum / env.hdr.mean, 0.1, 2) * HDR_GAIN * env.fade
      } else {
        const sig = hor.r + hor.g * 2 + hor.b * 3 + top.r + top.g * 2 + top.b * 3 + gnd.g * 2 + low * 4
        if (env.t > 0.6 && Math.abs(sig - env.sig) > 0.02) { // rebake only when the time of day actually moved
          env.t = 0; env.sig = sig
          const { u } = env.dome
          u.uTop.value.copy(top); u.uHor.value.copy(hor)
          u.uGnd.value.copy(gnd).lerp(c2.copy(SUN_COLOR).lerp(WARM, low), 0.25).multiplyScalar(0.8)
          u.uSunCol.value.copy(SUN_COLOR).lerp(WARM, low); u.uSun.value.copy(LIGHT.dir)
          const old = env.rt
          env.rt = env.pmrem.fromScene(env.dome.scene, 0, 0.1, 50, { size: 64 })
          old?.dispose()
        }
        if (env.rt) scene.environment = env.rt.texture
        scene.environmentRotation.set(0, 0, 0)
        scene.environmentIntensity = QUALITY.envIntensity * env.fade
      }
    }
  })

  const sh = QUALITY.shadowRange
  return (
    <>
      <hemisphereLight ref={hemi} intensity={QUALITY.hemiIntensity} />
      <directionalLight ref={sun} castShadow shadow-mapSize={[QUALITY.shadowMap, QUALITY.shadowMap]} shadow-bias={-0.0003} shadow-normalBias={0.03} shadow-radius={QUALITY.shadowRadius}
        shadow-camera-left={-sh} shadow-camera-right={sh} shadow-camera-top={sh} shadow-camera-bottom={-sh} shadow-camera-near={1} shadow-camera-far={220} />
      <directionalLight ref={rim} intensity={QUALITY.rimIntensity} />
      {QUALITY.envLight && <directionalLight ref={bounce} position={[0.3, -1, 0.2]} intensity={0.22} />}
    </>
  )
}
