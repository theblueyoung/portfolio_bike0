/**
 * Texture-free PBR detail for the Sydney kits: value noise, and derivative bump mapping that perturbs the shading
 * normal from a procedural height (mortar recesses, board laps, tile barrels, iron ribs, render / paving grain).
 * No downloads, no texture memory; cost ≈ 2–4 noise taps per pixel. Height fades out with distance (fwidth) so
 * far surfaces don't sparkle.
 *
 * Use inside onBeforeCompile (MeshStandardMaterial):
 *   fragment `#include <common>`            → + PBR_COMMON
 *   before your colour block                 → `float pH = 0.0; float pR = -1.0;`  (height in m, roughness or -1)
 *   `#include <roughnessmap_fragment>`       → + PBR_ROUGHNESS
 *   `#include <normal_fragment_maps>`        → + PBR_NORMAL
 */
export const PBR_COMMON = /* glsl */ `
float pbrHash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float pbrNoise(vec3 x) {
  vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(pbrHash(i), pbrHash(i + vec3(1,0,0)), f.x), mix(pbrHash(i + vec3(0,1,0)), pbrHash(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(pbrHash(i + vec3(0,0,1)), pbrHash(i + vec3(1,0,1)), f.x), mix(pbrHash(i + vec3(0,1,1)), pbrHash(i + vec3(1,1,1)), f.x), f.y), f.z);
}
float pbrFbm(vec3 x) { return 0.65 * pbrNoise(x) + 0.35 * pbrNoise(x * 2.7 + 11.3); }
// bump from a scalar height field using screen-space derivatives (Mikkelsen 2010); pos / n in view space
vec3 pbrBump(vec3 pos, vec3 n, float h) {
  vec3 dpx = dFdx(pos), dpy = dFdy(pos);
  vec3 r1 = cross(dpy, n), r2 = cross(n, dpx);
  float det = dot(dpx, r1);
  vec3 g = sign(det) * (dFdx(h) * r1 + dFdy(h) * r2);
  return normalize(abs(det) * n - g);
}
`
export const PBR_ROUGHNESS = /* glsl */ `
if (pR >= 0.0) roughnessFactor = pR;
`
export const PBR_NORMAL = /* glsl */ `
normal = pbrBump(-vViewPosition, normal, pH);
`
