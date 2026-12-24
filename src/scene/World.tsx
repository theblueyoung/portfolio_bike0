import StartMountains from './StartMountains'
import StartPark from './StartPark'
import IntroPark from './IntroPark'
import ContactShadow from './ContactShadow'
import Streetscape from './Streetscape'
import { crownGeometry, foliage } from './Foliage'
import { useEffect, useMemo, useState } from 'react'
import * as THREE from 'three'
import { Html } from '@react-three/drei'
import { useFrame } from '@react-three/fiber'
import { journey } from '../store/journey'
import { story, useStory } from '../store/story'
import { useTranslation } from 'react-i18next'
import { CHAPTERS, chapterIndexAt } from '../data/chapters'
import { zMap, LENGTH, pointAt, tangentAt, rightOf, yawOf, T_END, T_STATION } from './path'
import { Gangnam } from './Gangnam'
import Landmarks, { squeezeZ } from './Landmarks'
import HanRiver from './HanRiver'
import StreetSigns from './StreetSigns'
import StreetFurniture from './StreetFurniture'
import WindPickup from './WindPickup'
import Inst, { xf, type InstItem } from './Inst'
import Glow from './Glow'
import { facade } from './Facades'
import { facadeMaterial, mat, pavement, curtainWall } from './materials'

export const ROAD_W = 8
const SIDEWALK = 2.4
const BRIDGE_Z: [number, number] = [zMap(-502), zMap(-348)] // generic props are skipped over the river crossing
/** pocket park on the left before Gwanghwamun (pre-halving world z -513..-452 → -470.5..-440): keeps Namsan's sightline clear */
const POCKET_Z: [number, number] = [squeezeZ(-513), squeezeZ(-452)]
const CLEAR_Z: [number, number][] =[[zMap(-335), zMap(-134)], [zMap(-1420), zMap(-1150)], [-62, -28], [-128, -84]] // landmark staging: no generic buildings

function rng(seed: number) {
  return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
}

// roadside props and raised sidewalks stop 8 m past the final stop, short of the Bondi rail (9 m)
const WALK_END = T_END + 8 / LENGTH

function ribbon(a: number, b: number, y: number, end = 1) {
  const uv: number[] = []
  const N = 1400
  const pos: number[] = [], idx: number[] = []
  const p = new THREE.Vector3(), tan = new THREE.Vector3(), r = new THREE.Vector3()
  for (let i = 0; i <= N; i++) {
    const t = (i / N) * end
    pointAt(t, p); tangentAt(t, tan); rightOf(tan, r)
    uv.push(a, t * LENGTH, b, t * LENGTH)
    pos.push(p.x + r.x * a, y, p.z + r.z * a, p.x + r.x * b, y, p.z + r.z * b)
    if (i < N) { const k = i * 2; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2) }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  g.setIndex(idx); g.computeVertexNormals()
  return g
}

function build() {
  const rand = rng(7)
  const facadeTrim: InstItem[] = [], retail: InstItem[] = [], lights: InstItem[] = [], buildings: InstItem[] = [], trunks: InstItem[] = [], round: InstItem[] = [], pines: InstItem[] = [], dashes: InstItem[] = []
  const poles: InstItem[] = [], heads: InstItem[] = [], glow: THREE.Vector3[] = []
  const p = new THREE.Vector3(), tan = new THREE.Vector3(), r = new THREE.Vector3()
  const C = (h: string) => new THREE.Color(h)
  const inBridge = (z: number) => z < BRIDGE_Z[1] && z > BRIDGE_Z[0]
  const cleared = (z: number) => CLEAR_Z.some(([a, b]) => z >= a && z <= b)

  for (let d = 4; d < LENGTH - 4; d += 6) { // dashed centre line
    const t = d / LENGTH; pointAt(t, p); tangentAt(t, tan)
    dashes.push({ m: xf(p.x, 0.04, p.z, 0.2, 0.02, 2.6, yawOf(tan)), c: C('#f4efe0') })
  }

  const edge = ROAD_W / 2 + SIDEWALK
  // road corridor guard: on tight bends a roadside object placed with the LOCAL offset can land on another stretch of road.
  // Reject anything whose footprint comes closer than (edge + margin) to ANY point of the path.
  const samples: [number, number][] = []
  for (let d = 0; d < LENGTH; d += 3) { pointAt(d / LENGTH, p); samples.push([p.x, p.z]) }
  const clearOfRoad = (x: number, z: number, radius: number) => { const lim = edge + 2.5 + radius; const l2 = lim * lim; for (const [sx, sz] of samples) { const dx = sx - x, dz = sz - z; if (dx * dx + dz * dz < l2) return false } return true }
  for (let d = 8; d < LENGTH - 8; d += 1) {
    const t = d / LENGTH, ch = CHAPTERS[chapterIndexAt(t)]
    pointAt(t, p); tangentAt(t, tan); rightOf(tan, r)
    const yaw = yawOf(tan), bridge = inBridge(p.z)
    if (p.z < zMap(-1190) - 4) continue // owner 12/18: nothing stands past Gwanghwamun (cloud only, see GateMist)

    // street lamps (consistent across all chapters), alternating sides
    if (d % 30 === 0 && t <= WALK_END && (p.z < zMap(-1190) - 12 || p.z > zMap(-1190) + 48)) { // no poles across the view of Gwanghwamun
      const side = (d / 30) % 2 ? 1 : -1, off = ROAD_W / 2 + SIDEWALK - 0.5
      const x = p.x + r.x * side * off, z = p.z + r.z * side * off
      poles.push({ m: xf(x, 3.2, z, 0.1, 6.4, 0.1), c: C('#3f434b') })
      const hx = x - r.x * side * 1.0, hz = z - r.z * side * 1.0
      dashes.push({ m: xf((x + hx) / 2, 6.38, (z + hz) / 2, 1.05, 0.09, 0.09, yaw), c: C('#3f434b') }) // lamp arm (box list shared with dashes)
      heads.push({ m: xf(hx, 6.3, hz, 0.7, 0.16, 0.34, yaw), c: C('#fff3d6') })
      glow.push(new THREE.Vector3(hx, 6.1, hz))
    }

    if (!bridge && !cleared(p.z) && d % Math.max(2, Math.round(ch.spacing)) === 0) {
      for (const side of [-1, 1]) {
        if (ch.kind === 'harbor' && rand() < 0.6) continue
        const w = 5 + rand() * 5, dep = 5 + rand() * 6
        const h = ch.kind==='hill' ? (rand()<.52 ? 3.7 : 6.6) : ch.h[0] + rand() * (ch.h[1] - ch.h[0])
        const off = edge + 3 + dep / 2 + rand() * 4
        const col = C(ch.palette[Math.floor(rand() * ch.palette.length)])
        const bx = p.x + r.x * side * off, bz = p.z + r.z * side * off
        if (bz <= -426) continue // owner 12/18: no buildings at all beside the road past the Han bridge // owner 12/18: no buildings on the right between the Han bridge and Gwanghwamun // right of the road past the Han bridge: Gangnam-style blocks stand here (Gangnam.tsx NORTH_BANK)
        if (side === -1 && bz >= POCKET_Z[0] && bz <= POCKET_Z[1]) continue // pocket park: keeps Namsan's sightline clear
        if (!clearOfRoad(bx, bz, Math.max(w, dep) * 0.62)) continue
        buildings.push({ m: xf(bx, h / 2, bz, w, h, dep, yaw), c: col })
        // Street-level overhangs, corner piers and rooftop mechanical rooms.
        const trim = col.clone().multiplyScalar(.61)
        const front = off - w/2
        const slab = (o:number,y:number,z:number,a:number,b:number,c:number,color:THREE.Color) =>
          dashes.push({m:xf(p.x+r.x*side*o+tan.x*z,y,p.z+r.z*side*o+tan.z*z,a,b,c,yaw),c:color})
        slab(off,h+.09,0,w+.25,.18,dep+.25,trim)
        if (ch.kind === 'hill' || ch.id === 'roots') {
          const oak=C('#784d34'), warm=C('#f1deb9'), ink=C('#354545')
          const paint = side===1 ? ink : oak
          const threshold = front - edge
          slab(front-threshold/2,.045,0,threshold,.09,dep,C('#b8afa1'))
          slab(front-.39,2.96,0,1.23,.22,dep+.09,paint)
          slab(front-.92,2.79,0,.09,.19,dep,warm)
          slab(front-.18,.18,0,.42,.36,dep,paint)
          const bays=Math.max(3,Math.round(dep/1.85))
          const bay=dep/bays
          for(let j=0;j<=bays;j++){
            const z=j*bay-dep/2
            slab(front-.24,1.55,z,.26,2.94,.1,paint)
            if(j===bays) break
            const mid=z+bay/2
            const entry=j===Math.floor(bays/2)
            const pose=(o:number,y:number,a:number,b:number,c:number)=>xf(p.x+r.x*side*o+tan.x*mid,y,p.z+r.z*side*o+tan.z*mid,a,b,c,yaw)
            retail.push({m:pose(front-.09,1.51,.15,2.64,bay-.075),c:C(entry?'#456272':'#7796a4')})
            lights.push({m:pose(front-.45,2.67,.13,.056,bay*.66),c:warm})
            slab(front-.19,2.25,mid,.13,.09,bay,paint)
            if(entry) slab(front-.24,1.1,mid+.37,.07,.57,.041,warm)
            else {
              slab(front-.19,1.24,mid,.075,2.2,.06,paint)
              slab(front-.19,.68,mid,.075,.065,bay,paint)
            }
          }
          // Narrow end faces are visible first on approach.
          for(const end of [-1,1]){
            const z=end*(dep/2+.04)
            slab(off,2.96,z,w+.15,.2,.68,paint)
            slab(off,.26,z,w,.52,.19,paint)
            const bays=Math.round(w/1.6)
            for(let j=0;j<bays;j++) {
              const x=off-w/2+(j+.5)*w/bays
              const m=xf(p.x+r.x*side*x+tan.x*z,1.6,p.z+r.z*side*x+tan.z*z,w/bays-.11,2.11,.11,yaw)
              retail.push({m,c:C('#577181')})
              slab(x-w/bays/2,1.62,z,.095,2.27,.19,paint)
            }
            slab(off,2.19,z+end*.08,w,.08,.08,paint)
            slab(off,.52,z+end*.08,w,.06,.18,warm)
          }
          if(h>5) {
            slab(front-.39,3.38,0,.96,.23,dep+.19,paint)
            slab(front-.81,4.2,0,.055,.085,dep,paint)
            for(let i=0;i<=18;i++) slab(front-.81,3.83,dep*(i/18-.5),.045,.79,.044,paint)
          }
        }
        if ((ch.kind === 'city' || ch.kind === 'river') && h > 6)
          facade({ x: p.x, z: p.z, rx: r.x, rz: r.z, tx: tan.x, tz: tan.z, side, yaw, off, w, dep, h, col, tower: ch.id === 'ambition', hasStorefront: ch.id === 'roots' }, { trim: facadeTrim, glass: retail })
        if(h>4) {
          slab(front-.29,2.78,0,.92,.18,dep*.96,trim)
          slab(off,h+.63,dep*.13,w*.45,.94,dep*.52,col)
          for(const end of [-1,1]) slab(front,.5*h,end*(dep*.5-.14),.19,h,.28,trim)
          if(d%3===1) slab(front-.2,h*.5,dep*.23,.42,h,.44,trim)
        }
        if ((ch.kind === 'city' || ch.kind === 'river') && h > 12 && rand() < 0.7) { // second row for depth
          const h2 = h * (0.6 + rand() * 0.7), o2 = off + 14 + rand() * 6
          if (clearOfRoad(p.x + r.x * side * o2, p.z + r.z * side * o2, Math.max(w, dep) * 0.7)) buildings.push({ m: xf(p.x + r.x * side * o2, h2 / 2, p.z + r.z * side * o2, w + 2, h2, dep + 2, yaw), c: C(ch.palette[Math.floor(rand() * ch.palette.length)]) })
        }
      }
    }
    const pine = ch.kind === 'hill' || ch.kind === 'palace'
    const treeEvery = pine ? 8 : bridge ? 0 : 16 // owner 12/25: half the roadside trees
    if (treeEvery && d % treeEvery === 0 && t <= WALK_END && !cleared(p.z)) {
      for (const side of [-1, 1]) {
        const off = edge + (ch.kind === 'hill' ? rand() * 16 : rand() * .7)
        const x = p.x + r.x * side * off, z = p.z + r.z * side * off, sc = 0.8 + rand() * 0.7
        if (pine && !clearOfRoad(x, z, .6 * sc)) continue
        trunks.push({ m: xf(x, .97 * sc, z, sc, sc*1.39, sc), c: C('#6e5640') })
        const cc = C(ch.crown).offsetHSL((rand() - 0.5) * 0.03, 0, (rand() - 0.5) * 0.08)
        if (pine) pines.push({ m: xf(x, 2.5 * sc, z, sc, sc, sc, rand() * 3), c: cc })
        else round.push({ m: xf(x, 2.6 * sc, z, sc * 1.1, sc * 1.25, sc * 1.1, rand() * 3), c: cc })
      }
    }
  }
  return { facadeTrim, retail, lights, buildings, trunks, round, pines, dashes, poles, heads, glow }
}

/** Sydney chapters are reached by the route film, not the road: no roadside sign for them */
const SIGNLESS = new Set(['beyond', 'mywork'])

function Signs() {
  const { t } = useTranslation('chapters')
  // mount the drei <Html> roots one tick after commit: creating/unmounting their React roots during the (StrictMode) render phase logged
  // "Attempted to synchronously unmount a root while React was already rendering" in dev.
  const [on, setOn] = useState(false)
  useEffect(() => { const id = setTimeout(() => setOn(true), 0); return () => clearTimeout(id) }, [])
  // only signs within ~110 m of the rider are mounted, so distant ones never show up as white specks above the skyline (also fewer DOM nodes)
  const [near, setNear] = useState<number[]>([])
  // signs belong to the free ride only: the gate pass, flight, room ending etc. would otherwise pick up the Sydney sign
  const riding = useStory((s) => s.phase === 'ride')
  useFrame(() => {
    const n: number[] = []
    if (story.phase === 'ride') CHAPTERS.forEach((c, i) => { if (!SIGNLESS.has(c.id) && Math.abs(journey.current - (c.start + 0.023)) * LENGTH < 110) n.push(i) })
    setNear((o) => (o.length === n.length && o.every((v, k) => v === n[k]) ? o : n))
  })
  if (!on || !riding || on) return null // 3D chapter signs removed (owner 12/18)
  return <>
    {CHAPTERS.map((c, i) => {
      if (SIGNLESS.has(c.id) || !near.includes(i)) return null
      const pt = pointAt(c.start + 0.023), tan = tangentAt(c.start + 0.023), r = rightOf(tan)
      return (
        <group key={c.id} position={[pt.x + r.x * 15, 4.4, pt.z + r.z * 15]}>
          <Html transform distanceFactor={9} center rotation={[0, yawOf(tan) - 0.5, 0]} pointerEvents="none">
            <div className="sign3d">
              <span className="sign3d-n">{String(i + 1).padStart(2, '0')}</span>
              <strong>{t(`${c.id}.title`)}</strong>
              <em>{t(`${c.id}.place`)}</em>
            </div>
          </Html>
        </group>
      )
    })}
  </>
}

// keep the furniture off both Gangnam Station entrances (GangnamStation.tsx: arc length 146.25, 5.4 m either side)
const STATION_CLEAR = [-1, 1].map((side) => {
  const t = T_STATION, p = pointAt(t), r = rightOf(tangentAt(t))
  return { x: p.x + r.x * side * 5.425, z: p.z + r.z * side * 5.425, r: 2.8 }
}).concat({ x: -9.2, z: -224.6, r: 0.7 }) // one Streetscape planter an auto item ran into

export default function World() {
  const data = useMemo(build, [])
  const geo = useMemo(() => ({
    box: new THREE.BoxGeometry(1, 1, 1),
    trunk: new THREE.CylinderGeometry(0.13, 0.2, 1.4, 6),
    round: crownGeometry(),
    pine: crownGeometry(true),
    pole: new THREE.CylinderGeometry(1, 1, 1, 6),
    retail: curtainWall(), asphalt: pavement(), stone: pavement(true),
    road: ribbon(-ROAD_W / 2, ROAD_W / 2, 0.02),
    walkL: ribbon(-ROAD_W / 2 - SIDEWALK, -ROAD_W / 2, 0.1, WALK_END),
    walkR: ribbon(ROAD_W / 2, ROAD_W / 2 + SIDEWALK, 0.1, WALK_END),
    curbL: ribbon(-ROAD_W / 2 - 0.2, -ROAD_W / 2, 0.14, WALK_END),
    curbR: ribbon(ROAD_W / 2, ROAD_W / 2 + 0.2, 0.14, WALK_END),
    lineL: ribbon(-ROAD_W / 2 + 0.35, -ROAD_W / 2 + 0.47, 0.035),
    lineR: ribbon(ROAD_W / 2 - 0.47, ROAD_W / 2 - 0.35, 0.035),
  }), [])
  const white = mat('#ffffff', { rough: 0.9 })
  return (
    <>
      <mesh geometry={geo.road} receiveShadow material={geo.asphalt} />
      <mesh geometry={geo.walkL} receiveShadow material={geo.stone} />
      <mesh geometry={geo.walkR} receiveShadow material={geo.stone} />
      <mesh geometry={geo.curbL} receiveShadow material={mat('#b9b3a7', { rough: 1 })} />
      <mesh geometry={geo.curbR} receiveShadow material={mat('#b9b3a7', { rough: 1 })} />
      <mesh geometry={geo.lineL} material={mat('#f1ecdd', { rough: 1 })} />
      <mesh geometry={geo.lineR} material={mat('#f1ecdd', { rough: 1 })} />
      <Inst list={data.dashes} geometry={geo.box} material={white} cast={false} />
      <Inst list={data.facadeTrim} geometry={geo.box} material={white} />
      <Inst list={data.retail} geometry={geo.box} material={geo.retail} />
      <Inst list={data.lights} geometry={geo.box} material={mat('#ffffff',{emissive:'#ffc480',ei:1.25})} cast={false} />
      <Inst list={data.buildings} geometry={geo.box} material={facadeMaterial()} />
      <Inst list={data.trunks} geometry={geo.trunk} material={white} />
      <Inst list={data.round} geometry={geo.round} material={foliage} />
      <Inst list={data.pines} geometry={geo.pine} material={foliage} />
      <Inst list={data.poles} geometry={geo.pole} material={white} cast={false} />
      <Inst list={data.heads} geometry={geo.box} material={mat('#fff3d6', { emissive: '#ffd08a', ei: 1.2 })} cast={false} />
      <Glow points={data.glow} />
      <HanRiver />
      <Gangnam />
      <StreetSigns />
      <StreetFurniture avoid={STATION_CLEAR} />
      <WindPickup />
      <Streetscape />
      <ContactShadow />
      <IntroPark />
      <StartMountains />
      <StartPark />
      <Landmarks />
      <Signs />
    </>
  )
}
export { T_END }
