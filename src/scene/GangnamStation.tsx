import * as THREE from 'three'
import { useEffect, useMemo } from 'react'
import Inst, { xf, type InstItem } from './Inst'
import { mat } from './materials'
import { T_STATION, pointAt, tangentAt, yawOf } from './path'

// Left pavement, metres along the path (≈ z -145). Free gap between Streetscape's bench (d 140) and tree (d 151);
// the 4.5…6.35 m lateral lane clears the bollards' road side, the arcades (6.5) and StreetSigns (6.8).
const D = 146.25
const W = 1.85, X = -(4.5 + W / 2), LEN = 4.6, FRONT = LEN / 2
const HEAD_H = 1.25, ROOF_Y = 2.55
const GREEN = '#00a84d', INK = '#17211c'
const FONT = "'Inter Variable', 'Pretendard Variable', Pretendard, 'Apple SD Gothic Neo', 'Malgun Gothic', sans-serif"

// Fixed bilingual signage artwork (like the real station), so it is not switched by i18n.
function paint(canvas: HTMLCanvasElement) {
  const c = canvas.getContext('2d')!
  const { width: w, height: h } = canvas
  c.fillStyle = '#ffffff'; c.fillRect(0, 0, w, h)
  c.strokeStyle = GREEN; c.lineWidth = 36; c.strokeRect(18, 18, w - 36, h - 36)
  c.textAlign = 'center'; c.textBaseline = 'middle'
  c.fillStyle = INK
  c.font = `800 310px ${FONT}`; c.fillText('강남역', w / 2, 220, w - 90)
  c.font = `700 96px ${FONT}`; c.fillText('Gangnam Station', w / 2, 430, w - 100)
  c.font = `800 100px ${FONT}`; c.fillText('2호선', 472, 568)
  c.fillStyle = GREEN
  c.beginPath(); c.arc(245, 565, 66, 0, Math.PI * 2); c.fill()
  c.beginPath(); c.roundRect(645, 499, 220, 132, 66); c.fill()
  c.fillStyle = '#ffffff'
  c.font = `800 100px ${FONT}`; c.fillText('2', 245, 570); c.fillText('222', 755, 570)
}

function structure() {
  const solid: InstItem[] = []
  // Each entrance is x-symmetric, so the right one is the same boxes offset to -X (same draw call).
  const box = (x: number, y: number, z: number, w: number, h: number, d: number, color: string) => {
    for (const o of [X, -X]) solid.push({ m: xf(o + x, y, z, w, h, d), c: new THREE.Color(color) })
  }
  const stone = '#bdb6aa', steel = '#59656d'
  // Stairwell: the pavement cannot be cut, so darkening treads fake the descent away from the mouth.
  box(0, .11, 0, W - .3, .02, LEN, '#0d1214')
  for (let i = 0; i < 9; i++) {
    const shade = '#' + new THREE.Color('#d8d2c6').multiplyScalar((1 - i / 10) ** 2).getHexString()
    box(0, .128, FRONT - .2 - i * .48, W - .34, .016, .22, shade)
  }
  box(0, .13, FRONT + .1, W - .2, .06, .16, '#f2c230') // tactile warning strip
  // Parapets and railings on three sides; the mouth stays open toward the arriving rider.
  for (const s of [-1, 1]) {
    const x = s * (W / 2 - .08)
    box(x, .36, 0, .16, .52, LEN, stone)
    box(x, 1.15, 0, .07, .07, LEN, steel)
    box(x, .88, 0, .035, .035, LEN, steel)
    for (let i = 0; i <= 8; i++) box(x, .88, FRONT - .04 - i * (LEN - .08) / 8, .045, .55, .045, steel)
    for (const z of [FRONT - .08, 0, -FRONT + .08]) box(x, (ROOF_Y + .6) / 2, z, .09, ROOF_Y - .6, .09, steel)
    box(x, ROOF_Y + .02, 0, .14, .14, LEN + .2, GREEN)
  }
  box(0, .36, -FRONT + .08, W, .52, .16, stone)
  box(0, 1.15, -FRONT + .08, W, .07, .07, steel)
  for (let i = -3; i <= 3; i++) box(i * .22, .88, -FRONT + .08, .045, .55, .045, steel)
  // Roof ribs; the glass itself is a separate transparent mesh.
  for (let i = 0; i <= 4; i++) box(0, ROOF_Y + .06, FRONT - i * LEN / 4, W, .06, .08, steel)
  return solid
}

export default function GangnamStation() {
  const list = useMemo(structure, [])
  const box = useMemo(() => new THREE.BoxGeometry(), [])
  const sign = useMemo(() => {
    const canvas = document.createElement('canvas'); canvas.width = 1024; canvas.height = Math.round(1024 * HEAD_H / W)
    paint(canvas)
    const tex = new THREE.CanvasTexture(canvas); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8
    const face = new THREE.MeshBasicMaterial({ map: tex, toneMapped: false })
    const side = new THREE.MeshStandardMaterial({ color: GREEN, roughness: .6 })
    // BoxGeometry face order +x -x +y -y +z -z: lettering faces the road (+x left, -x right) and the arriving rider (+z).
    // Box UVs read correctly on every face, so no texture flip is needed.
    return { canvas, tex, face, side, left: [face, side, side, side, face, side], right: [side, face, side, side, face, side] }
  }, [])
  useEffect(() => {
    let alive = true
    Promise.all([`800 310px`, `700 100px`].map((f) => document.fonts.load(`${f} ${FONT}`, '강남역 호선 Gangnam Station 222')))
      .then(() => { if (alive) { paint(sign.canvas); sign.tex.needsUpdate = true } })
      .catch(() => {}) // fallback face is already painted
    return () => { alive = false }
  }, [sign])
  useEffect(() => () => { sign.tex.dispose(); sign.face.dispose(); sign.side.dispose() }, [sign])

  const { position, yaw } = useMemo(() => {
    const t = T_STATION
    return { position: pointAt(t), yaw: yawOf(tangentAt(t)) }
  }, [])

  return (
    <group name="gangnam-station" position={position} rotation-y={yaw}>
      <Inst list={list} geometry={box} material={mat('#ffffff', { rough: .55, metal: .2 })} />
      {[X, -X].map((x) => (
        <group key={x} position-x={x}>
          <mesh position={[0, ROOF_Y + .11, 0]}>
            <boxGeometry args={[W, .03, LEN]} />
            <meshStandardMaterial color="#a9d8d0" transparent opacity={.38} depthWrite={false} roughness={.15} />
          </mesh>
          <mesh position={[0, ROOF_Y + .13 + HEAD_H / 2, FRONT - W / 2]} material={x === X ? sign.left : sign.right} castShadow>
            <boxGeometry args={[W, HEAD_H, W]} />
          </mesh>
        </group>
      ))}
    </group>
  )
}
