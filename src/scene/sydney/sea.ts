import * as THREE from 'three'

/**
 * Surf-beach sea for the Sydney kit (independent module, not wired into the app). One flat quad, no textures.
 * Same family as the Han river shader (analytic normals, sky fresnel, sun glitter) but tuned for open water:
 *  - swell: long crests rolling toward the shore (+ wind ripples on top), refracting slightly with distance
 *  - colour by depth: turquoise shallows → deep blue offshore, sand showing through right at the waterline
 *  - surf: breaking line a few metres out + wash/foam lace running up the sand, wet-sand darkening behind it
 * Plane space: the quad lies in XY before `rotation-x = -PI/2`; the shore is the +Y edge (world -Z side).
 * Fog: honours scene fog. Reduced motion: call `setSeaTime(mat, 0)` once and stop updating.
 */
export interface SeaOptions {
  width: number                       // along the shore (m)
  depth: number                       // shore → horizon side (m)
  sunDir?: THREE.Vector3
  sunColor?: THREE.Color
  skyTop?: { value: THREE.Color }     // pass the app's sky uniforms to stay in sync; defaults are a clear afternoon
  skyHorizon?: { value: THREE.Color }
}

const vert = /* glsl */ `
#include <fog_pars_vertex>
varying vec3 vW; varying vec2 vL;
void main(){
  vL = position.xy;
  vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz;
  vec4 mvPosition = viewMatrix * w; gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}
`
const frag = /* glsl */ `
#include <fog_pars_fragment>
uniform float uTime, uHalf; uniform vec3 uTop, uHorizon, uSun, uSunColor, uDeep, uMid, uShallow, uSand;
varying vec3 vW; varying vec2 vL;
float hash(vec2 p){ p = fract(p*vec2(123.34,456.21)); p += dot(p,p+45.32); return fract(p.x*p.y); }
float vnoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
  return mix(mix(hash(i), hash(i+vec2(1,0)), f.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), f.x), f.y); }
vec2 grad(vec2 p){ float e = 0.35; float c = vnoise(p); return vec2(vnoise(p+vec2(e,0.0)) - c, vnoise(p+vec2(0.0,e)) - c) / e; }
void main(){
  float off = uHalf - vL.y;                     // metres from the waterline (0 at the sand edge, grows out to sea)
  vec2 p = vL;
  float fw = fwidth(off);
  float near = 1.0 - smoothstep(0.08, 0.6, fw);  // detail fade: ripples / lace vanish once sub-pixel (no shimmer at grazing angles)
  // swell: crests parallel to the shore, travelling toward it (+y), slightly wavy so they don't read as stripes
  float ph = p.y * 0.52 - uTime * 1.1 + sin(p.x * 0.045 + uTime * 0.15) * 1.6;
  float sw = cos(ph);                            // slope of the swell along y
  vec2 g = vec2(0.0, sw * 0.07 * smoothstep(0.0, 14.0, off));
  g += grad(p * 0.21 + vec2(uTime * 0.25, uTime * 0.9)) * 0.06 * near;                 // wind chop
  g += grad(p * 0.9 + vec2(-uTime * 0.6, uTime * 1.7)) * 0.025 * near;                 // fine ripples
  vec3 n = normalize(vec3(-g.x, 1.0, g.y));      // plane space → world: local y = world -z
  vec3 V = normalize(cameraPosition - vW);
  float fres = 0.02 + 0.98 * pow(1.0 - max(dot(n, V), 0.0), 5.0);                      // Schlick, water F0 ≈ 0.02
  vec3 R = reflect(-V, n);
  // unresolved wave slopes tilt reflections up into bluer sky; keeps the far sea from turning into a pale sheet of horizon colour
  vec3 sky = mix(uHorizon, uTop, smoothstep(-0.02, 0.35, R.y + 0.1));
  // body colour by depth: sand through very shallow water → turquoise → deep blue
  vec3 body = mix(uShallow, uMid, smoothstep(2.0, 22.0, off));
  body = mix(body, uDeep, smoothstep(25.0, 90.0, off));
  body = mix(uSand * 0.82, body, smoothstep(0.0, 3.5, off));
  vec3 col = mix(body, sky, clamp(fres, 0.0, 0.6));
  // sun: tight specular + broad sheen + glitter on the chop
  float s = max(dot(R, uSun), 0.0);
  float glit = smoothstep(0.55, 0.9, vnoise(p * 1.6 + vec2(uTime * 0.4, uTime * 1.3)));
  col += uSunColor * (pow(s, 600.0) * 2.4 + pow(s, 60.0) * 0.25 + pow(s, 160.0) * glit * 0.9 * near);
  // surf: breaker line on each swell crest just offshore, white water running in, lace on the sand
  float crest = smoothstep(0.75, 1.0, -sin(ph));
  float breakZone = smoothstep(3.0, 6.0, off) * (1.0 - smoothstep(9.0, 15.0, off));
  float lace = vnoise(p * vec2(0.6, 2.2) + vec2(0.0, uTime * 0.8));
  float wash = (1.0 - smoothstep(0.0, 4.0, off)) * smoothstep(0.35, 0.7, lace);
  float foam = clamp(crest * breakZone * (0.6 + 0.4 * lace) + wash * 0.8, 0.0, 1.0);
  col = mix(col, vec3(0.94, 0.96, 0.95), foam * 0.85);
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}
`

export function seaMaterial(o: SeaOptions) {
  return new THREE.ShaderMaterial({
    fog: true,
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
      uTime: { value: 0 }, uHalf: { value: o.depth / 2 },
      uDeep: { value: new THREE.Color('#174e6e') }, uMid: { value: new THREE.Color('#2a8a9c') }, uShallow: { value: new THREE.Color('#62c3c0') }, uSand: { value: new THREE.Color('#e6d3a8') },
      uTop: { value: new THREE.Color('#86aedb') }, uHorizon: { value: new THREE.Color('#f6d5b2') },
      uSun: { value: (o.sunDir ?? new THREE.Vector3(-0.52, 0.34, -0.78)).clone().normalize() }, uSunColor: { value: (o.sunColor ?? new THREE.Color('#ffd9a8')).clone() },
    }]),
    vertexShader: vert, fragmentShader: frag,
  })
}
/** share the app's sky colours (UniformsUtils.merge clones, so re-link after creation) */
export function linkSky(mat: THREE.ShaderMaterial, top?: { value: THREE.Color }, horizon?: { value: THREE.Color }) {
  if (top) mat.uniforms.uTop = top
  if (horizon) mat.uniforms.uHorizon = horizon
}
export function setSeaTime(mat: THREE.ShaderMaterial, t: number) { mat.uniforms.uTime.value = t }

export function createSea(o: SeaOptions) {
  const geo = new THREE.PlaneGeometry(o.width, o.depth)
  const mat = seaMaterial(o)
  linkSky(mat, o.skyTop, o.skyHorizon)
  const mesh = new THREE.Mesh(geo, mat)
  mesh.rotation.x = -Math.PI / 2
  mesh.name = 'sydney-sea'
  return { object: mesh, material: mat, dispose: () => { geo.dispose(); mat.dispose() } }
}
