import { useMemo } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { SUN_COLOR, SUN_DIR } from './materials'
import { skyUniforms, SKY_SUN_GLSL } from './Sky'
import { RIVER } from './path'
import { useUi } from '../store/journey'
import { TIER } from '../config/quality'

const vert = /* glsl */ `
#include <fog_pars_vertex>
varying vec3 vW;
void main(){
  vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz;
  vec4 mvPosition = viewMatrix * w; gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}
`
const frag = /* glsl */ `
#include <fog_pars_fragment>
uniform vec2 uEdge, uBridge; uniform float uTime; uniform vec3 uDeep, uShallow, uTop, uHorizon, uSun, uSunColor;
varying vec3 vW;
${SKY_SUN_GLSL}
float hash(vec2 p){ p = fract(p*vec2(123.34,456.21)); p += dot(p,p+45.32); return fract(p.x*p.y); }
float vnoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
  return mix(mix(hash(i), hash(i+vec2(1,0)), f.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), f.x), f.y); }
vec2 grad(vec2 p){ float e = 0.35; float c = vnoise(p); return vec2(vnoise(p+vec2(e,0.0)) - c, vnoise(p+vec2(0.0,e)) - c) / e; }
void main(){
  vec2 p = vW.xz;
  // Advect small ripples a little faster than the broad current (Cloud 21d3102).
  vec2 current = vec2(1.9, 0.1) * uTime;
  vec2 flow = p - current;
  // REAL-WATER: wind ripples in four sizes (10 m swell lines down to hand-sized chop), each faded out before it gets smaller than a pixel,
  // and ruffled in drifting patches so calm slicks sit between windier water, as on a real river.
  float px = length(fwidth(p));
  float ruf = 0.35 + 0.65 * smoothstep(0.3, 0.7, vnoise(p * 0.022 + uTime * 0.02));
  vec2 g = grad(flow * vec2(0.14, 0.26)) * 0.06;
  g += grad((p - current * 1.4) * vec2(0.5, 0.9) + 7.0) * 0.08 * ruf * (1.0 - smoothstep(0.25, 0.8, px * 0.9));
  ${TIER === 'low' ? '' : `g += grad((p + current * 0.6).yx * vec2(1.3, 1.9) + 3.0) * 0.1 * ruf * (1.0 - smoothstep(0.25, 0.8, px * 1.9));
  g += grad((p - current * 2.0) * vec2(3.1, 4.3)) * 0.09 * ruf * (1.0 - smoothstep(0.25, 0.8, px * 4.3));`}
  float w1 = dot(p, vec2(0.21, 0.09)) - uTime * 0.9, w2 = dot(p, vec2(-0.08, 0.31)) - uTime * 0.6;
  g += vec2(0.21, 0.09) * cos(w1) * 0.035 + vec2(-0.08, 0.31) * cos(w2) * 0.03;
  vec3 n = normalize(vec3(-g.x, 1.0, -g.y));
  vec3 V = normalize(cameraPosition - vW);
  float fres = 0.03 + 0.97 * pow(1.0 - max(dot(n, V), 0.0), 4.0);
  vec3 R = reflect(-V, n); R.y = abs(R.y);
  float low = skyLow(uHorizon);
  vec3 L = skySunDir(uSun, uHorizon);
  vec3 sunCol = skySunTint(uSunColor, uHorizon);
  vec3 zen = mix(uTop, vec3(.16,.27,.42), .62);
  vec3 sky = mix(uHorizon * vec3(.8,.86,.92), zen, smoothstep(0.0, 0.45, R.y));
  float dE = min(vW.z - uEdge.x, uEdge.y - vW.z);
  vec3 body = mix(uShallow, uDeep, smoothstep(2.0, 48.0, dE));        // lighter near the banks, deeper toward mid-river
  body *= 0.9 + 0.2 * vnoise(p * 0.05 + 9.0);                           // silt drifting in the current
  body += uShallow * 0.16 * max(dot(n, L) - L.y, 0.0) * 4.0;            // light scattered back out of wave faces tilted to the sun
  // far water: sub-pixel chop roughens the mirror, so it stays a deep blue-grey with the banks' trees mirrored in it instead of a white sheet
  float far = smoothstep(0.15, 1.2, px);
  sky = mix(sky, zen * 0.9 + uHorizon * 0.12, far * 0.6);
  float bankR = (1.0 - smoothstep(4.0, 26.0 + 30.0 * far, dE + (vnoise(p * vec2(0.6, 0.15)) - 0.5) * 8.0)) * smoothstep(0.1, 0.5, fres);
  sky = mix(sky, vec3(0.13, 0.2, 0.13), bankR * 0.75);
  vec3 col = mix(body, sky, clamp(fres, 0.0, mix(0.85, 0.6, far)));
  // drift lines: pale threads of foam and silt carried along with the current, so the flow itself is visible from the bridge
  col += vec3(0.07, 0.08, 0.075) * smoothstep(0.66, 0.9, vnoise((p - current * 1.15) * vec2(0.05, 0.75) + 5.0)) * (0.4 + 0.6 * vnoise((p - current) * 0.9)) * (1.0 - far * 0.6);
  // long wind streaks still read at distance, where the fine ripples are filtered away
  col *= 1.0 + (vnoise(p * vec2(0.012, 0.11) + uTime * 0.03) - 0.5) * 0.35 * far;
  // sun glitter: pinpoint sparkles off the fine chop, a softer lane around them
  float nh = max(dot(n, normalize(V + L)), 0.0);
  col += sunCol * vec3(1.0, 0.93, 0.8) * (pow(nh, 700.0) * 5.0 + pow(nh, 90.0) * 0.22) * ruf;
  // bridge reflection: deck, piers and arch ribs mirrored as dark, wobbling bands (no reflection pass)
  float wob = (vnoise(vec2(p.y * 0.6 - uTime * 0.7, p.x * 0.5)) - 0.5) * 2.4 + g.x * 6.0;
  float bx = abs(vW.x - uBridge.x + wob);
  float deck = (1.0 - smoothstep(6.8, 8.2, bx)) * (0.55 + 0.25 * sin(p.y * 3.1 + wob * 4.0));
  float ribs = (1.0 - smoothstep(0.0, 0.9, abs(bx - 5.6))) * 0.3;
  float piers = 0.0;
  for (int i = -1; i <= 1; i++) piers = max(piers, (1.0 - smoothstep(2.2, 3.6, abs(p.y - (uBridge.y + float(i) * 30.0)))) * (1.0 - smoothstep(4.4, 5.8, bx)));
  float refl = clamp(deck + ribs + piers * 0.4, 0.0, 1.0) * (1.0 - fres * 0.5);
  col = mix(col, mix(uDeep * 0.5, sky * 0.5, 0.25), refl * 0.78);
  col += sunCol * deck * pow(nh, 30.0) * 0.4;                        // gold catching the underside shadow edge
  float dEdge = min(vW.z - uEdge.x, uEdge.y - vW.z);                       // distance from the waterline of either bank
  col = mix(col, mix(uShallow * 1.15, col, 0.55), (1.0 - smoothstep(0.0, 14.0, dEdge)) * 0.7);   // shallow tint toward shore
  float foam = (1.0 - smoothstep(0.0, 1.6, dEdge)) * (0.55 + 0.45 * sin(flow.x * 0.9 + sin(flow.x * 0.23) * 3.0));
  col = mix(col, vec3(0.86, 0.9, 0.88), clamp(foam, 0.0, 1.0) * 0.3);
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}
`
/** Stylised river: analytic waves, sky fresnel, sun glitter. One flat quad, no textures. */
export default function Water({ position, size }: { position: [number, number, number]; size: [number, number] }) {
  const mat = useMemo(() => new THREE.ShaderMaterial({
    fog: true,
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
      uTime: { value: 0 }, uEdge: { value: new THREE.Vector2(RIVER.zNorth + 15, RIVER.zSouth - 15) }, uDeep: { value: new THREE.Color('#12303a') }, uShallow: { value: new THREE.Color('#2c5653') },
      uBridge: { value: new THREE.Vector2(RIVER.x, (RIVER.zSouth + RIVER.zNorth) / 2) },
      uTop: skyUniforms.uTop, uHorizon: skyUniforms.uHorizon, uSun: { value: SUN_DIR }, uSunColor: { value: SUN_COLOR },
    }]),
    vertexShader: vert, fragmentShader: frag,
  }), [])
  useFrame((_, dt) => { if (!useUi.getState().reduced) mat.uniforms.uTime.value += Math.min(dt, 0.05) })
  return <mesh position={position} rotation={[-Math.PI / 2, 0, 0]} material={mat} renderOrder={-25}>{/* before the depth-less ground (-20), which then covers it: the river used to draw over the park */}<planeGeometry args={size} /></mesh>
}
