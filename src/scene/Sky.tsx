import { useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { SUN_COLOR, SUN_DIR } from './materials'

export const skyUniforms = {
  uTop: { value: new THREE.Color('#86aedb') },
  uHorizon: { value: new THREE.Color('#f6d5b2') },
  uSun: { value: SUN_DIR },
  uSunColor: { value: SUN_COLOR },
}

const vert = /* glsl */ `
varying vec3 vDir;
void main(){ vDir = normalize(position); vec4 p = modelViewMatrix * vec4(position,1.0); gl_Position = projectionMatrix * p; gl_Position.z = gl_Position.w; }
`
const frag = /* glsl */ `
uniform vec3 uTop, uHorizon, uSun, uSunColor; varying vec3 vDir;
void main(){
  vec3 d = normalize(vDir); float h = d.y;
  float t = pow(smoothstep(0.0, 0.8, max(h, 0.0)), 0.7);
  vec3 col = mix(uHorizon, uTop, t);
  float sd = max(dot(d, uSun), 0.0);
  col = mix(col, uSunColor, pow(sd, 6.0) * 0.24);                    // broad warm glow
  col += uSunColor * (pow(sd, 90.0) * 0.46 + smoothstep(0.9988, 0.9996, sd) * 1.35);   // halo + disc
  col = mix(col, uHorizon * 1.04, exp(-abs(h) * 7.0) * 0.55);       // horizon haze band
  if (h < 0.0) col = mix(col, uHorizon * 0.96, smoothstep(0.0, -0.3, h));
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`
export default function Sky() {
  const mesh = useRef<THREE.Mesh>(null!)
  const { camera } = useThree()
  const mat = useMemo(() => new THREE.ShaderMaterial({ uniforms: skyUniforms, vertexShader: vert, fragmentShader: frag, side: THREE.BackSide, depthWrite: false, fog: false }), [])
  useFrame(() => mesh.current.position.copy(camera.position), -2)
  // drawn LAST among the opaques (PM-PERF-M): it sits exactly on the far plane (z = w → depth 1.0, the clear value), so with
  // the default LessEqual test it still fills every pixel nothing covers, but covered pixels fail early-z and the sky's
  // fragment shader no longer runs under the whole city first (full-screen overdraw). Transparent passes still come after.
  return <mesh ref={mesh} renderOrder={1000} frustumCulled={false} material={mat}><sphereGeometry args={[400, 32, 16]} /></mesh>
}
