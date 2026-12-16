import { useMemo } from 'react'
import { useFrame } from '@react-three/fiber'
import { animClock } from './animClock'
import * as THREE from 'three'
import { SUN_COLOR, SUN_DIR } from './materials'
import { skyUniforms } from './Sky'
import { RIVER } from './path'
import { TIER } from '../config/quality'
import { useUi } from '../store/journey'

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
uniform vec2 uEdge; uniform float uTime; uniform vec3 uDeep, uShallow, uTop, uHorizon, uSun, uSunColor;
varying vec3 vW;
float hash(vec2 p){ p = fract(p*vec2(123.34,456.21)); p += dot(p,p+45.32); return fract(p.x*p.y); }
float vnoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
  return mix(mix(hash(i), hash(i+vec2(1,0)), f.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), f.x), f.y); }
vec2 grad(vec2 p){ float e = 0.35; float c = vnoise(p); return vec2(vnoise(p+vec2(e,0.0)) - c, vnoise(p+vec2(0.0,e)) - c) / e; }
void main(){
  vec2 p = vW.xz;
  // current: everything drifts one way along the river (+x) at a gentle, constant speed (world units / s), so ripples AND glints visibly travel downstream
  vec2 fl = vec2(uTime * 1.15, uTime * 0.06);
  vec2 g = grad((p - fl) * 0.16) * 0.09${TIER === 'low' ? ' * 1.5' : ' + grad((p - fl * 1.45) * 0.52) * 0.055'};
  vec3 n = normalize(vec3(-g.x, 1.0, -g.y));
  vec3 V = normalize(cameraPosition - vW);
  float fres = pow(1.0 - max(dot(n, V), 0.0), 3.0);
  vec3 R = reflect(-V, n);
  vec3 sky = mix(uHorizon, uTop, smoothstep(0.0, 0.55, R.y));
  float dE = min(vW.z - uEdge.x, uEdge.y - vW.z);
  vec3 body = mix(uShallow, uDeep, smoothstep(2.0, 48.0, dE));        // bright near the banks, deeper blue-grey toward mid-river
  vec3 col = mix(body, sky, clamp(0.06 + fres * 0.4, 0.0, 0.34));
  float s = max(dot(R, uSun), 0.0);
  float sparkle = smoothstep(0.62, 0.86, vnoise((p - fl * 1.25) * 1.15));      // glints: smooth noise carried along the current (no per-second re-hash flicker)
  col += uSunColor * (pow(s, 380.0) * 1.8 + pow(s, 50.0) * 0.2 + pow(s, 14.0) * 0.04 + pow(s, 120.0) * sparkle * 0.35);
  float dEdge = min(vW.z - uEdge.x, uEdge.y - vW.z);                       // distance from the waterline of either bank
  col = mix(col, mix(uShallow * 1.15, col, 0.55), (1.0 - smoothstep(0.0, 14.0, dEdge)) * 0.7);   // shallow tint toward shore
  float foam = (1.0 - smoothstep(0.0, 1.6, dEdge)) * (0.55 + 0.45 * sin(vW.x * 0.9 - uTime * 1.4 + sin(vW.x * 0.23) * 3.0));
  col = mix(col, vec3(0.93, 0.95, 0.94), clamp(foam, 0.0, 1.0) * 0.8);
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
      uTime: { value: 0 }, uEdge: { value: new THREE.Vector2(RIVER.zNorth + 15, RIVER.zSouth - 15) }, uDeep: { value: new THREE.Color('#2b4960') }, uShallow: { value: new THREE.Color('#5f8fa6') },
      uTop: skyUniforms.uTop, uHorizon: skyUniforms.uHorizon, uSun: { value: SUN_DIR }, uSunColor: { value: SUN_COLOR },
    }]),
    vertexShader: vert, fragmentShader: frag,
  }), [])
  // reduced motion: a still surface (fixed phase); otherwise time-driven, so it flows even while the bike is stopped.
  // animClock, not the wall clock: no jump in the waves after a background tab / back-forward cache
  useFrame(() => { mat.uniforms.uTime.value = useUi.getState().reduced ? 7 : animClock.t })
  return <mesh position={position} rotation={[-Math.PI / 2, 0, 0]} material={mat}><planeGeometry args={size} /></mesh>
}
