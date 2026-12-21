import * as THREE from 'three'
import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { journey, steer } from '../store/journey'
import { pointAt, tangentAt, yawOf } from './path'
import { LIGHT } from './Lighting'
import { groundMaterial } from './materials'

/** Contact survives when the cyclist is entirely within another object's shadow.
 * Project a soft secondary silhouette in the sun's direction, without a shadow map. */
export default function ContactShadow() {
  const root = useRef<THREE.Mesh>(null!)
  const state = useMemo(() => {
    const axis = new THREE.Vector2()
    const material = new THREE.ShaderMaterial({
      transparent:true, depthWrite:false, uniforms:{ axis:{value:axis}, uLen:{value:.89}, uTint:{value:new THREE.Color(.009,.011,.016)} },
      vertexShader:`
        varying vec2 q;
        void main(){
          q = position.xz;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.);
        }`,
      fragmentShader:`
        varying vec2 q;
        uniform vec2 axis; uniform float uLen; uniform vec3 uTint;
        float blur(vec2 p,vec2 size){
          vec2 d=p/size;
          return exp(-dot(d,d));
        }
        void main() {
          vec2 contact = vec2(q.x,abs(q.y)-.62);
          float occlusion = .74*blur(contact,vec2(.103,.24)) + .33*blur(q,vec2(.36,.87));
          vec2 d = vec2(dot(axis,q),dot(vec2(-axis.y,axis.x),q));
          float body = blur(d-vec2(uLen,0.),vec2(.74*uLen/.89,.28));
          vec2 projectionOffset = q-.33*axis;
          float wheels = blur(vec2(projectionOffset.x,abs(projectionOffset.y)-.62),vec2(.32,.38));
          gl_FragColor=vec4(uTint,min(.91,occlusion+.39*body+.24*wheels));
        }`,
    })
    return { material, axis, tan:new THREE.Vector3(), plane:new THREE.PlaneGeometry(5.6,5.6).rotateX(-Math.PI/2) }
  }, [])
  useFrame(() => {
    const mesh = root.current
    pointAt(journey.current,mesh.position).y=.052
    const yaw = yawOf(tangentAt(journey.current,state.tan))
    mesh.position.x += -state.tan.z*steer.lat; mesh.position.z += state.tan.x*steer.lat // rightOf(tan) * lateral offset
    mesh.rotation.y = yaw
    const L = LIGHT.dir
    state.axis.set(-L.x*Math.cos(yaw)+L.z*Math.sin(yaw),-L.x*Math.sin(yaw)-L.z*Math.cos(yaw)).normalize()
    state.material.uniforms.uLen.value = .89*Math.min(1.8,Math.max(.8,.41/L.y)) // lower sun, longer projected body
    // shadow takes a hint of the ground colour (cool, never pure black) so it sits in the scene
    state.material.uniforms.uTint.value.copy(groundMaterial.color).multiplyScalar(.06).addScalar(.006)
  })
  return <mesh ref={root} geometry={state.plane} material={state.material} />
}
