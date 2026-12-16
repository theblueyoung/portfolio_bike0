import { Component, useLayoutEffect, useMemo, type ReactNode } from 'react'
import { useFrame } from '@react-three/fiber'
import { useGLTF } from '@react-three/drei'
import * as THREE from 'three'
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js'
import { crankAngle, restBlend, wheelAngle } from './motion'

import { MODELS } from '../../config/models'

const url = (p: string) => import.meta.env.BASE_URL + p
export const preloadModels = () => { for (const p of [MODELS.bike, MODELS.character]) if (p) useGLTF.preload(url(p)) }
const shadows = (o: THREE.Object3D) => o.traverse((c) => { if ((c as THREE.Mesh).isMesh) { c.castShadow = true; c.receiveShadow = false } })
// SkinnedMesh bounds are computed in bind pose, so a narrow portrait frustum can cull the posed rider mid-ride.
// The rider is always on screen anyway: skip culling for skinned meshes only.
const keepSkinned = (o: THREE.Object3D) => o.traverse((c) => { if ((c as THREE.SkinnedMesh).isSkinnedMesh) c.frustumCulled = false })

/** Bike GLB: spins nodes named Wheel_F / Wheel_R / Crank (optional Pedal_L / Pedal_R stay level). */
export function GlbBike({ path }: { path: string }) {
  const { scene } = useGLTF(url(path))
  const obj = useMemo(() => { const c = cloneSkinned(scene); shadows(c); keepSkinned(c); return c }, [scene])
  const n = useMemo(() => ({ f: obj.getObjectByName('Wheel_F'), r: obj.getObjectByName('Wheel_R'), c: obj.getObjectByName('Crank'), pl: obj.getObjectByName('Pedal_L'), pr: obj.getObjectByName('Pedal_R') }), [obj])
  useFrame(() => {
    const w = wheelAngle(), c = crankAngle()
    if (n.f) n.f.rotation.x = w
    if (n.r) n.r.rotation.x = w
    if (n.c) n.c.rotation.x = c
    if (n.pl) n.pl.rotation.x = -c
    if (n.pr) n.pr.rotation.x = -c
  })
  return <primitive object={obj} />
}

/**
 * Character GLB. Clip contract (docs/ASSET_PIPELINE.md §3): clip `Pedal`, 1.0 s = one crank turn, forward motion = clip plays forward.
 * Forward travel makes crankAngle() decrease, so clip time = euclideanModulo(-crankAngle / 2π, 1) × duration (reverse scroll plays it backwards).
 * Falls back to the first clip only if there is no clip named `Pedal`.
 */
export const PEDAL_CLIP = 'Pedal'
/** Optional clip `Stop`: one pose (waiting, one foot down). Cross-faded against `Pedal` by the stance blend; without it the legs just keep scrubbing `Pedal`. */
export const STOP_CLIP = 'Stop'
export function pickPedalClip(clips: THREE.AnimationClip[]) { return clips.find((c) => c.name === PEDAL_CLIP) ?? clips[0] }

export function GlbCharacter({ path }: { path: string }) {
  const { scene, animations } = useGLTF(url(path))
  // SkeletonUtils.clone rebinds SkinnedMesh to the cloned bones (plain scene.clone keeps pointing at the original skeleton)
  const obj = useMemo(() => { const c = cloneSkinned(scene); shadows(c); keepSkinned(c); return c }, [scene])
  const clip = useMemo(() => pickPedalClip(animations), [animations])
  // Own mixer bound to the cloned skeleton. drei's useAnimations resolves its root from a ref that is still null on the
  // first render, which left the clip bound to nothing (the legs never moved from the bind pose).
  const mixer = useMemo(() => new THREE.AnimationMixer(obj), [obj])
  const action = useMemo(() => (clip ? mixer.clipAction(clip) : undefined), [mixer, clip])
  const stopAction = useMemo(() => { const c = animations.find((a) => a.name === STOP_CLIP); return c && c !== clip ? mixer.clipAction(c) : undefined }, [mixer, animations, clip])
  const pose = () => {
    if (!action || !clip) return
    action.time = THREE.MathUtils.euclideanModulo(-crankAngle() / (Math.PI * 2), 1) * clip.duration
    if (stopAction) { const w = restBlend(); action.setEffectiveWeight(1 - w); stopAction.setEffectiveWeight(w); stopAction.time = 0 }
    mixer.update(0) // scrubbed by distance, never by wall-clock time
  }
  // initial pose before the first rendered frame (the intro shot shows the legs at crank angle 0, not the bind pose)
  useLayoutEffect(() => { if (!action) return; action.play(); action.paused = true; if (stopAction) { stopAction.play(); stopAction.paused = true } pose(); return () => { mixer.stopAllAction(); mixer.uncacheRoot(obj) } }, [action]) // eslint-disable-line react-hooks/exhaustive-deps
  useFrame(pose) // priority 0: must run after Rig (-1), which advances journey.current
  return <primitive object={obj} />
}

/** If a GLB fails to load, fall back to the placeholder instead of crashing the scene. */
export class Safe extends Component<{ fallback: ReactNode; children: ReactNode }, { err: boolean }> {
  state = { err: false }
  static getDerivedStateFromError() { return { err: true } }
  componentDidCatch(e: unknown) { console.warn('[models] GLB failed, using placeholder', e) }
  render() { return this.state.err ? this.props.fallback : this.props.children }
}
