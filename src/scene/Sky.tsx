import { useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { SUN_COLOR, SUN_DIR } from './materials'
import { useUi } from '../store/journey'

function cloudNoise() {
  let seed = 78
  const pixels = new Uint8Array(256 * 256)
  for(let i=0;i<pixels.length;i++) {
    seed = (Math.imul(seed,1664525)+1013904223) >>> 0
    pixels[i] = seed >>> 24
  }
  const tex = new THREE.DataTexture(pixels,256,256,THREE.RedFormat)
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping
  tex.magFilter = THREE.LinearFilter
  tex.minFilter = THREE.LinearMipMapLinearFilter
  tex.generateMipmaps = tex.needsUpdate = true
  return tex
}
export const skyUniforms = {
  uNoise: { value: cloudNoise() },
  uTop: { value: new THREE.Color('#86aedb') },
  uHorizon: { value: new THREE.Color('#f6d5b2') },
  uSun: { value: SUN_DIR },
  uSunColor: { value: SUN_COLOR },
  /** wind clock (s): real time, so the sky keeps drifting while the film is paused; eases to a stop under reduced motion */
  uTime: { value: 0 },
  /** 0 = Seoul's soft layered sky, 1 = Sydney: deep blue with crisp white fair-weather cumulus, almost no streaky cirrus (owner 12/18) */
  uPuff: { value: 0 },
}
const wind = { rate: 1, frame: -1 }

const vert = /* glsl */ `
varying vec3 vDir;
void main(){ vDir = normalize(position); vec4 p = modelViewMatrix * vec4(position,1.0); gl_Position = projectionMatrix * p; gl_Position.z = gl_Position.w; }
`
/** Time of day from the horizon colour the Rig already feeds in: warm horizon -> low peach sun, cool horizon -> high blue-sky sun. Shared with Water. */
export const SKY_SUN_GLSL = /* glsl */ `
float skyLow(vec3 hor){ return smoothstep(.3, .72, hor.r - hor.b); }
vec3 skySunDir(vec3 sun, vec3 hor){
  float low = skyLow(hor);
  return normalize(vec3(sun.x, mix(sun.y, .1, low), sun.z));
}
vec3 skySunTint(vec3 sunColor, vec3 hor){ return mix(sunColor, vec3(1., .66, .46), skyLow(hor)); }
`
const frag = /* glsl */ `
uniform sampler2D uNoise;
${SKY_SUN_GLSL}
// ev: extra per-octave advection. Base drift (added to p by the caller) is scaled up by every octave turn, so all
// octaves slide together; ev*i shifts the finer octaves against the coarse ones = wind shear, shapes slowly evolve
float fbm(vec2 p, int oct, vec2 ev) {
  float n=0.;
  mat2 turn=mat2(1.67,1.24,-1.24,1.67);
  float amp=.51;
  for(int i=0;i<5;i++) {
    if(i>=oct) break;
    n += amp*texture2D(uNoise,p + ev*float(i)).r;
    p=turn*p;
    amp*=.51;
  }
  return n;
}
// same 5 fetches and summation order as fbm(p,5,ev); also hands back the 4-octave partial sum (x) next to the full
// 5-octave value (y), so shading can difference like-for-like octaves without any extra texture samples
vec2 fbm45(vec2 p, vec2 ev) {
  float n=0., n4=0.;
  mat2 turn=mat2(1.67,1.24,-1.24,1.67);
  float amp=.51;
  for(int i=0;i<5;i++) {
    if(i==4) n4=n;
    n += amp*texture2D(uNoise,p + ev*float(i)).r;
    p=turn*p;
    amp*=.51;
  }
  return vec2(n4, n);
}
uniform vec3 uTop, uHorizon, uSun, uSunColor; uniform float uTime, uPuff; varying vec3 vDir;
void main(){
  // degenerate inputs (zero-length / non-finite vDir or uSun) make normalize() return NaN; the negated compares are
  // also true for NaN, so those fall back to a finite unit vector. Valid directions pass through bit-for-bit unchanged.
  vec3 d = normalize(vDir);
  if (!(abs(dot(d, d) - 1.0) < 0.01)) d = vec3(0.0, 1.0, 0.0);
  float h = d.y;
  float low = skyLow(uHorizon);
  vec3 sun = skySunDir(uSun, uHorizon);
  if (!(abs(dot(sun, sun) - 1.0) < 0.01)) sun = vec3(0.0, 1.0, 0.0);
  vec3 sunCol = skySunTint(uSunColor, uHorizon);
  // sun proximity bounded to [0,1] so the pow() glow/halo and the disc smoothstep always see a finite, in-range base
  float sd = clamp(dot(d, sun), 0.0, 1.0);
  // chase-cam looks near the horizon, so the blue must arrive within the first ~25 degrees; zenith is forced to a deep blue even when a chapter feeds a pale uTop
  vec3 zen = mix(mix(uTop, vec3(.07,.22,.55), .62), vec3(.04,.2,.62), uPuff * .6);
  float t = pow(smoothstep(0.0, 0.5, max(h, 0.0)), 0.62);
  vec3 col = mix(uHorizon, mix(uTop, zen, smoothstep(.0,.3,h)), t);
  col = mix(col, zen, smoothstep(.35,.95,h) * .7);
  // sunset: peach band around the sun, rose-violet toward the zenith on the far side
  col = mix(col, mix(uHorizon, vec3(.62,.42,.6), .5), low * smoothstep(.1,.7,h) * (1.-sd) * .35);
  // low cumulus on a perspective plane; one extra fetch toward the sun gives self-shadowing
  // near-isotropic footprint (the old .005/.013 split stretched every cloud ~2.6x sideways) and a softer
  // perspective floor so horizon clouds foreshorten without smearing into long flat bands
  // below the horizon every layer's coverage is exactly 0 (cirrus h<.05, alto h<.06, cumulus h<.015), so the whole
  // cloud block is a no-op there: skip it. cover stays 0, which leaves halo/disc (1 - cover*.7) and haze untouched.
  // Any quad straddling h=0 has h<.015 on its lit side, where coverage is still 0, so implicit-LOD fetches can't show.
  float cover = 0.;
  // low-cloud optical coverage in front of the sun's halo/glow: 0 in clear sky and below the horizon (halo and glow
  // stay bit-for-bit unattenuated there), ~0 on thin margins (silver edges keep the full halo), -> 1 in thick banks
  float occ = 0.;
  if (h > 0.0) {
  vec2 cs = mix(vec2(.0085,.0105), vec2(.0042,.0052), uPuff); // owner 12/24: Sydney = big billowy cumulus, Seoul keeps the thin dusk streaks
  float pz = max(.07, h + .05);
  // wind: three layers on their own planes, each with its own heading and speed (veering with height = shear).
  // uTime is wall-clock seconds (keeps drifting while the film is paused), never wrapped -> no popping.
  vec2 wLow = vec2(.00011, -.00005) * uTime;   // low cumulus: steady along-wind drift
  vec2 evLow = vec2(-.00003, .00006) * uTime;  // finer cumulus detail veers against the body: slow boiling
  vec2 uv = d.xz * cs / pz + wLow;
  // light offset taken in the same uv space as the clouds and with a fixed length, so the lit side faces the sun from every heading
  vec2 sxz = sun.xz * cs;
  vec2 sdv = sxz / max(length(sxz), 1e-5) * .0062;
  // light two-axis warp from decorrelated fetches (a scalar warp pushes both axes equally and draws oily contour bands)
  vec2 wp = (vec2(fbm(uv*2.3+7.,2,evLow*2.), fbm(uv*2.3+19.,2,evLow*2.)) - .5) * .012 * (1. - .9 * uPuff); // Sydney: no warp = round billows, not swirls
  vec2 d45 = fbm45(uv + wp, evLow);
  float dens = d45.y;    // 5-octave shape: coverage, thickness and outline unchanged
  float dens4 = d45.x;   // its own 4-octave partial: matches the octaves of the sunward fetch below
  float dens2 = fbm(uv + sdv + wp, 4, evLow);
  // forward scattering toward the sun, shared by every layer
  float fwd = pow(sd, 3.) * .75 + pow(sd, 12.) * .9;
  // upper layers first (the low cumulus passes in front of them)
  // thin high cirrus streaks, fastest and veered furthest from the low wind
  vec2 cuv = vec2(d.x * .012, d.z * .05) / max(.1, h + .05) + vec2(.00024, .00012) * uTime;
  float cir = smoothstep(.52,.85,fbm(cuv + 3.1, 3, vec2(.00005, -.00002) * uTime)) * smoothstep(.05,.35,h);
  col = mix(col, mix(vec3(1.), sunCol, .3 + low * .5), cir * (.24 + fwd * .18) * (1. - .9 * uPuff));
  // mid altocumulus deck on a higher, flatter plane: drifts across the cumulus at a different rate -> layered parallax depth
  vec2 auv = d.xz * .021 / max(.12, h + .14) + vec2(-.00004, -.00012) * uTime;
  float alto = fbm(auv + 11.3, 3, vec2(.00004, .00002) * uTime);
  float acov = smoothstep(.56,.8,alto) * smoothstep(.06,.32,h);
  vec3 aCol = mix(mix(vec3(.94,.96,1.), sunCol, .22 + low * .5), col, .3) + sunCol * fwd * (.3 + low * .3);
  col = mix(col, aCol, acov * .3 * (1. - .85 * uPuff));
  float far = 1. - smoothstep(.03,.32,h);                     // 0 overhead -> 1 at the horizon
  cover = mix(smoothstep(.36,.8,dens), smoothstep(.38,.56,dens), uPuff) * smoothstep(.015,.2,h);   // wide ramp = soft outline; Sydney: separate, hard-edged puffs with blue between
  float thick = smoothstep(.5,.95,dens);                      // dense cores are darker and rounder
  // matched 4-vs-4 octave difference: a true directional gradient. The old 4-vs-5 form leaked the whole 5th octave
  // (mean -.017 plus its fine grain) into the lighting as sun-independent speckle; with the sun overhead (sdv -> 0)
  // grad now goes cleanly to 0 instead of leaving that grain behind, and the low-sun rim keys on real sunward edges
  float grad = dens2 - dens4;                                 // >0: more cloud toward the sun = we see the shadowed flank
  // cumulus depth: sun-facing flanks bright, cores and bellies darker, plus a little powder darkening on the
  // thinnest wisps so domes read as rounded volume instead of a flat decal
  // base .76 (was .7): restores the mean lift the unmatched 5th octave used to add (.51^5 * .5 * 3.4 = .059), exposure unchanged
  float lit = .76 - grad * 3.4 - thick * .3 + smoothstep(.6,.95,dens) * max(-grad, 0.) * 2.2;
  lit -= (1. - smoothstep(.36,.52,dens)) * .08;
  lit = clamp(lit + .08 * uPuff + .2 * uPuff * smoothstep(.45,.9,dens), 0., 1.); // Sydney: bright tops, grey-blue bellies like cumulus photos
  // aerial perspective: distant clouds lose light/shade contrast rather than just fading out
  lit = mix(lit, .6, far * .55);
  // cool blue-grey cloud bellies (not horizon beige) so towers read as volume against the blue
  vec3 shade = mix(vec3(.36,.46,.64), uHorizon * .62, .22 + low * .38) * mix(vec3(1.), vec3(.95,.8,1.05), low);
  vec3 lite = mix(vec3(1.,.98,.95), sunCol * 1.12, .18 + low * .62);
  vec3 cloud = mix(shade, lite, lit);
  // edge transmission: thin margins glow when the sun sits behind them (forward scattering), strongest on the sunward edge
  float edge = cover * (1. - smoothstep(.05,.6,cover)) * (1. - thick);
  float rim = edge * fwd * (.8 + clamp(-grad * 6., 0., 1.) * .6);
  cloud += sunCol * rim * (.55 + low * .9) * (1. - far * .5);
  // backlit translucency: thinner bodies between eye and sun glow from within, dense cores stay dark -> luminous depth
  float thin = 1. - smoothstep(.45,.9,dens);
  cloud += sunCol * fwd * thin * (.16 + low * .2) * (1. - far * .6);
  cloud = mix(cloud, col, clamp(smoothstep(.0,.2,.2-h) + far * .38, 0., 1.));   // melt into the haze near the horizon; clamped so the blend never extrapolates past the haze colour
  col = mix(col, cloud, mix(.86, .97, uPuff) * cover);
  // derived from the cover/thick already computed above (no extra fetches): the cover ramp skips the thin outline so
  // rims stay silver, thick weights dense cores, and it relaxes with distance like the cloud's own melt into the haze
  occ = cover * smoothstep(.25,.9,cover) * (.45 + .55 * thick) * (1. - far * .4);
  }
  // sun transmission through the low deck: the tight halo is soaked up most, the broad glow (mostly in-scattered air
  // light in front of the clouds) only partly; neither goes to zero, so a bank in front of the sun still reads backlit
  col = mix(col, sunCol, pow(sd, 6.0) * (.24 + low * .26) * (1. - occ * .4));            // broad warm glow
  col += sunCol * (pow(sd, 90.0) * (.46 + low * .3) * (1. - occ * .62) + smoothstep(0.9988, 0.9996, sd) * 1.35 * (1. - cover * .7));   // halo + disc
  col = mix(col, uHorizon * 1.04, exp(-abs(h) * 12.0) * (.6 - .2 * (1. - low)));       // horizon haze band
  if (h < 0.0) col = mix(col, uHorizon * 0.96, smoothstep(0.0, 0.3, -h));
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`
export default function Sky() {
  const mesh = useRef<THREE.Mesh>(null!)
  const { camera } = useThree()
  const mat = useMemo(() => new THREE.ShaderMaterial({ uniforms: skyUniforms, vertexShader: vert, fragmentShader: frag, side: THREE.BackSide, depthWrite: false, fog: false }), [])
  useFrame((state, dt) => {
    mesh.current.position.copy(camera.position)
    const f = state.clock.elapsedTime
    if (f === wind.frame) return // one wind step per frame even if Sky is mounted twice
    const target = useUi.getState().reduced ? 0 : 1
    if (wind.frame === -1) wind.rate = target // very first frame: start at the real setting (reduced-motion load never drifts); later toggles still ease
    wind.frame = f
    const step = dt > 0 ? Math.min(dt, 0.1) : 0 // tab resume / bad clock: no jump
    wind.rate += (target - wind.rate) * (1 - Math.exp(-2 * step)) // reduced motion: drift eases out, never snaps
    skyUniforms.uTime.value += step * wind.rate
  }, -2)
  return <mesh ref={mesh} renderOrder={-30} frustumCulled={false} material={mat}><sphereGeometry args={[400, 32, 16]} /></mesh>
}
