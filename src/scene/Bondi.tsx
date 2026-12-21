import { useEffect, useMemo } from 'react'
import * as T from 'three'
import { useFrame } from '@react-three/fiber'
import { useTranslation } from 'react-i18next'
import { useUi } from '../store/journey'

import BondiCoast, { sandGeometry } from './BondiCoast'

/** Sea surface in local XZ (no rotation), z <= 0 relative to the rail. Dense near the camera, coarse toward the horizon (~8k verts). */
function seaGeometry() {
  const ax = (lim: number) => { const a: number[] = []; for (let x = -lim; x <= lim + .01; x += 2.5) a.push(x); return a }
  const xs = [...[-450, -330, -240, -180, -140], ...ax(130), ...[140, 180, 240, 330, 450]]
  const zs: number[] = []
  let z = 0
  while (z > -900) { zs.push(z); z -= z > -40 ? 2 : z > -120 ? 4 : Math.max(4, -z * .12) }
  zs.push(-900)
  const pos: number[] = [], idx: number[] = [], W = xs.length
  for (const zz of zs) for (const x of xs) pos.push(x, 0, zz)
  for (let j = 0; j < zs.length - 1; j++) for (let i = 0; i < W - 1; i++) {
    const a = j * W + i, b = a + W
    idx.push(a, a + 1, b, a + 1, b + 1, b)   // xs ascending, zs descending: this winding faces +Y
  }
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3))
  g.setIndex(idx)
  return g
}

/** Shared GLSL: waterline (same formula + cusps as BondiCoast's sandGeometry shoreZ), value noise, irregular swell height. */
const common = `
  uniform float phase;
  float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  float vn(vec2 p) {
    vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
    return mix(mix(hash(i), hash(i + vec2(1., 0.)), f.x), mix(hash(i + vec2(0., 1.)), hash(i + 1.), f.x), f.y);
  }
  // metres seaward of the sand's waterline; sand meets the plane about .8 m inside its last vertex row, so d = 0 is the visible shore
  float seaward(float x, float z) {
    float q = x / 70.;   // squared by hand: GLSL pow() is undefined for a negative base
    float beach = 1. - smoothstep(110., 125., abs(x));   // past the sand the waterline returns to the rail
    float wig = .4 + .4 * sin(x * .45) * cos(x * .13);
    return (-12. - 36. * q * q + wig) * beach - z - .8 * beach;
  }
  // unit-ish height: two noise octaves drifting shoreward plus two noise-warped swells (never parallel stripes)
  float hgt(vec2 p, float t) {
    mat2 R = mat2(.8, .6, -.6, .8);
    vec2 q = p; float h = 0., a = .5;
    for (int i = 0; i < 2; i++) {
      h += a * (vn(q * .06 - vec2(0., t * .12 * (1. + float(i) * .7))) - .5) * 2.;
      q = R * q * 2.1 + 17.; a *= .5;
    }
    float w1 = dot(p, vec2(.17, .98)) * .11 + 2.5 * vn(p * .02) - t * .55;
    float w2 = dot(p, vec2(-.38, .92)) * .083 + 2. * vn(p * .03 + 9.) - t * .42;
    return h + .25 * (sin(w1) + sin(w2)) * (.6 + .8 * vn(p * .04 + 3.));
  }`

/** No scene fog: the chapter fog matches the sky and would erase the Pacific horizon. */
function seaMaterial() {
  return new T.ShaderMaterial({
    uniforms: { phase: { value: 0 } },
    vertexShader: `${common}
      varying vec3 wpos; varying vec3 wnor; varying vec3 view; varying vec2 lp;
      void main() {
        vec3 p = position;
        lp = p.xz;
        vec4 w0 = modelMatrix * vec4(p, 1.);
        float dist0 = length((viewMatrix * w0).xyz);
        // waves die out at the shoreline (sand stays above the plane) and with distance (no shimmer, fewer grazing artefacts)
        float amp = .55 * smoothstep(1., 28., seaward(p.x, p.z)) * (1. - smoothstep(120., 420., dist0));
        float h = hgt(p.xz, phase), e = 1.4;
        float hx = hgt(p.xz + vec2(e, 0.), phase), hz = hgt(p.xz + vec2(0., e), phase);
        wnor = normalize(vec3(-(hx - h) / e * amp, 1., -(hz - h) / e * amp));
        p.y = h * amp;
        vec4 mv = modelViewMatrix * vec4(p, 1.);
        view = mv.xyz;
        wpos = (modelMatrix * vec4(p, 1.)).xyz;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `${common}
      varying vec3 wpos; varying vec3 wnor; varying vec3 view; varying vec2 lp;
      void main() {
        float dist = length(view);
        float x = lp.x, z = lp.y;   // rail-relative; wpos carries the group's z offset
        float out_ = seaward(x, z);
        float d = max(out_, 0.);
        float near = 1. - smoothstep(60., 240., dist);
        // clear turquoise shallows (sand shows through) grading to cobalt in the deep
        vec3 c = mix(vec3(.16,.78,.70), vec3(.02,.58,.64), smoothstep(1., 22., d));
        c = mix(c, vec3(.01,.36,.58), smoothstep(22., 90., d));
        c = mix(c, vec3(.012,.20,.42), smoothstep(90., 280., d));

        // fine ripple normal from drifting noise, faded out with distance so the far sea never aliases into lines
        vec2 r = lp * .55 - vec2(0., phase * .5);
        float n0 = vn(r), n1 = vn(r * 2.3 + 5.);
        vec2 grad = vec2(vn(r + vec2(.3, 0.)) - n0 + .5 * (vn(r * 2.3 + vec2(5.7, 5.)) - n1),
                         vn(r + vec2(0., .3)) - n0 + .5 * (vn(r * 2.3 + vec2(5., 5.7)) - n1));
        vec3 N = normalize(wnor + vec3(grad.x, 0., grad.y) * .5 * (1. - smoothstep(30., 180., dist)));
        vec3 V = normalize(cameraPosition - wpos);
        // Fresnel: grazing views (low camera) mirror the sky, looking down shows the water colour
        float F = .02 + .98 * pow(1. - max(dot(N, V), 0.), 5.);
        vec3 R = reflect(-V, N);
        vec3 sky = mix(vec3(.74,.86,.92), vec3(.30,.55,.84), pow(clamp(R.y, 0., 1.), .45));
        c = mix(c, sky, clamp(F, 0., 1.) * (.25 + .75 * smoothstep(2., 40., d)));
        c *= .94 + .1 * (n0 - .5) * near;

        // foam: crest bands warped by noise and gated by speckle noise so they break into patches, never full-width lines
        float speck = vn(vec2(x, out_) * .9 + vec2(0., phase * .5)) * .6 + vn(vec2(x, out_) * 2.7 + vec2(7., phase * .8)) * .4;
        float s = out_ * .07 + 1.6 * vn(vec2(x * .035, out_ * .03)) + phase * .045;
        float band = fract(s);
        float crest = smoothstep(0., .12, band) * (1. - smoothstep(.12, .5, band));
        float fade = 1. - smoothstep(100., 115., abs(x));
        float fd = 1. - smoothstep(110., 260., dist);
        float foam = crest * smoothstep(.5, .66, speck) * (1. - smoothstep(8., 48., d)) * fd * .85;
        // swash on the sand: noisy lacy edge plus a thin wash
        float edge = 1.2 + 2.2 * vn(vec2(x * .3, phase * .3)) + .8 * sin(phase * .7 + x * .2);
        float lace = smoothstep(.45, .7, speck);
        foam = max(foam, (1. - smoothstep(.15, edge, d)) * mix(.55, 1., lace));
        c = mix(c, vec3(.55,.9,.86), (1. - smoothstep(0., 7., d)) * smoothstep(.3, .8, n1) * .3 * fade);
        c = mix(c, vec3(.97,.99,.97), clamp(foam * fade, 0., 1.));
        c = mix(c, vec3(.45,.68,.78), .35 * smoothstep(250., 700., dist));
        gl_FragColor = vec4(c, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  })
}

function signTexture(label: string) {
  const canvas = document.createElement('canvas')
  canvas.width = 512; canvas.height = 144
  const g = canvas.getContext('2d')!
  g.fillStyle = '#12506b'; g.fillRect(0, 0, 512, 144)
  g.strokeStyle = '#fff6df'; g.lineWidth = 6; g.strokeRect(11, 11, 490, 122)
  g.fillStyle = '#fff6df'; g.font = '700 62px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'
  g.fillText(label, 256, 76, 450)
  const texture = new T.CanvasTexture(canvas)
  texture.colorSpace = T.SRGBColorSpace
  texture.anisotropy = 4
  return texture
}

const rails: [number, number][] = [[.66, .07], [1.2, .12]]
const boards: [number, number, number, string, string][] = [
  [-9.5, -5, .1, '#f26b4e', '#fff3df'], [-10.6, -5.6, -.08, '#fff3df', '#1c7f91'], [-11.7, -4.8, .14, '#2aa6a1', '#ffd45c'],
  [10.5, -9, -.12, '#ffd45c', '#f26b4e'], [11.6, -9.5, .09, '#f6f0e2', '#12506b'],
]

export default function Bondi({ z }: { z: number }) {
  const { t } = useTranslation('chapters')
  const label = t('mywork.place').toUpperCase()
  const sign = useMemo(() => signTexture(label), [label])
  useEffect(() => () => sign.dispose(), [sign])
  const sand = useMemo(sandGeometry, [])
  const sea = useMemo(seaMaterial, [])
  const seaGeo = useMemo(seaGeometry, [])
  useEffect(() => () => seaGeo.dispose(), [seaGeo])
  useFrame((_, dt) => { if (!useUi.getState().reduced) sea.uniforms.phase.value += Math.min(dt, .05) })

  return <group position={[0, 0, z]}>
    <mesh geometry={sand} receiveShadow><meshStandardMaterial vertexColors roughness={1} /></mesh>
    {/* starts at the rail so the harbour water can stop there without a gap; vertices are displaced, so skip frustum culling */}
    <mesh material={sea} geometry={seaGeo} position={[0, .06, 0]} frustumCulled={false} />

    {/* promenade and balustrade closing the road */}
    <mesh position={[0, .1, 3]} receiveShadow><boxGeometry args={[60, .2, 6]} /><meshStandardMaterial color="#d8c7a8" roughness={.95} /></mesh>
    {rails.map(([y, h]) => <mesh key={y} position={[0, y, .15]} castShadow><boxGeometry args={[60, h, h]} /><meshStandardMaterial color="#f4efe2" /></mesh>)}
    {Array.from({ length: 31 }, (_, i) => <mesh key={i} position={[i * 2 - 30, .7, .15]} castShadow><boxGeometry args={[.13, 1.1, .13]} /><meshStandardMaterial color="#f4efe2" /></mesh>)}

    <group position={[5.2, 0, .5]}>
      {[-1.25, 1.25].map(x => <mesh key={x} position={[x, 1.05, -.05]} castShadow><boxGeometry args={[.12, 2.1, .12]} /><meshStandardMaterial color="#8b6440" /></mesh>)}
      <mesh position={[0, 2.15, .03]}><planeGeometry args={[3.2, .9]} /><meshBasicMaterial map={sign} /></mesh>
    </group>

    {boards.map(([x, bz, tilt, body, stripe]) => <group key={x} position={[x, 1.2, bz]} rotation={[-.06, 0, tilt]}>
      <mesh scale={[.38, 1.3, .08]} castShadow><sphereGeometry args={[1, 16, 12]} /><meshStandardMaterial color={body} roughness={.5} /></mesh>
      <mesh position={[0, 0, .08]}><boxGeometry args={[.09, 2.1, .02]} /><meshStandardMaterial color={stripe} /></mesh>
    </group>)}

    {/* sandstone headlands, boulders, dune grass and wrack-line litter, distance-culled */}
    <BondiCoast z={z} />
  </group>
}
