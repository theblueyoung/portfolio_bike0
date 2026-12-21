import * as THREE from 'three'
import { useMemo } from 'react'
import Inst, { xf, type InstItem } from './Inst'
import GangnamStation from './GangnamStation'
import { curtainWall, mat } from './materials'
import { LENGTH, pointAt, rightOf, tangentAt, tAtZ, tAtWorldZ, yawOf } from './path'

const palette = ['#628599','#d2bda7','#47667c','#91afba','#aaa39c','#3c596a','#b2c4cc']
const floors = [13, 21, 9, 18, 25, 14, 17, 11, 22, 16, 24, 12, 19]
/** NORTH_BANK (owner 12/18): the same blocks on the right of the road between the Han bridge and the Gwanghwamun plaza (world z) */
export const NORTH_BANK: [number, number] = [-434, -468] // ends well short of the gate: nothing but sky beside Gwanghwamun
function boulevard() {
  const walls: InstItem[] = [], trim: InstItem[] = [], light: InstItem[] = []
  street(walls, trim, light, tAtZ(-150), tAtZ(-320), [-1, 1])
  void tAtWorldZ // owner 12/18 (later): the north-bank blocks are removed again - nothing on the right after the bridge
  return { walls,trim,light,geo:new THREE.BoxGeometry(), facade:curtainWall() }
}
function street(walls: InstItem[], trim: InstItem[], light: InstItem[], start: number, end: number, sides: number[]) {
  const span = end - start
  const count = Math.max(1, Math.round(span * LENGTH / 20))
  const pitch = span * LENGTH / count
  for (let row = 0; row < count; row++) {
    const t = start + (row + .5) * span / count
    const p = pointAt(t), tan = tangentAt(t), r = rightOf(tan), yaw = yawOf(tan)
    for (const side of sides) {
      const k = row * 2 + (side === 1 ? 1 : 0)
      // All dimensions in metres. The bottom of each volume is specified explicitly.
      function box(batch: InstItem[], x: number, y: number, z: number, w: number, h: number, d: number, color: string) {
        batch.push({ m: xf(p.x + side*x*r.x + z*tan.x, y + h/2, p.z + side*x*r.z + z*tan.z, w,h,d,yaw), c: new THREE.Color(color) })
      }
      const depth = pitch - 3.6, h = floors[k % floors.length] * 3.6
      const front = 8 + (k % 3) * .85
      // Low terrace walls break the line of sight into service alleys.
      box(trim,front+5,.0,depth*.5+1,7,.72,1.25,'#8b847d')
      box(trim,front+5,.72,depth*.5+1,7.12,.085,1.34,'#c0b4a2')
      for(let j=0;j<6;j++) {
        box(trim,front+2.4+j,.81,depth*.5+1,.99,.58+Math.sin(k+j)*.12,1.12,j%2 ? '#526440':'#617648')
      }
      const cap = k % 2 ? '#c4bbb0' : '#697780'
      const stone = k % 3 ? '#dbd2c1' : '#646266'
      // Arcade, recessed lobby, cantilevered canopy and individual pilasters.
      box(trim, front+7, 0, 0, 17,.098,depth+.8,'#99958e')
      // Set the lobby back another metre so the threshold and jambs have real depth.
      box(walls, front+8.6, .1, 0, 12.8,3.5,depth-.6,'#36495a')
      const bronze = k%2 ? '#685343' : '#26343f'
      for (const sideDoor of [-1,1]) {
        const edge = sideDoor * (depth/4+.8)
        box(walls,front+1.6,.1,edge,1.25,3.18,depth/2-2.15,'#435f6b')
        box(trim,front+1.58,.1,sideDoor*1.79,1.28,3.15,.13,bronze)
        box(light,front+1.39,.18,sideDoor*1.71,.08,2.82,.05,'#ffe6b9')
        box(walls,front+2.08,.1,sideDoor*.85,.07,2.61,1.64,'#769aab')
        box(light,front+2.03,.23,sideDoor*1.54,.025,2.34,.032,'#ffd5a3')
        box(trim,front+2.01,.79,sideDoor*.12,.065,1.17,.038,'#e6bb80')
        for(let i=0;i<4;i++) {
          const mullion = sideDoor*(1.86 + i*(depth/2-2.23)/3)
          box(trim,front+.95,.1,mullion,.13,3.2,.078,bronze)
          box(light,front+.89,2.87,mullion-.38*sideDoor,.055,.057,.7,'#ffd68a')
        }
      }
      box(light,front+2.06,2.79,0,.13,.081,3.3,'#ffe1a5')
      box(trim,front+.76,.11,0,2.7,.08,3.44,'#867f74')
      box(walls, front+7.5, 3.6, 0, 15,7.2,depth, palette[(k+2)%palette.length])
      for(let j=-2; j<=2; j++) {
        const z = j*(depth-.5)/4
        box(trim, front, .1, z, .57,10.7,.44,stone)
        if (j !== 0) box(light, front-.3, .35, z,.04,2.54,.08,'#ffd7a1')
      }
      box(trim, front+.1,3.28,0,3.15,.32,depth+.22,'#343c41')
      box(light, front-1.49,3.37,0,.04,.065,depth,'#ffd9ab')
      for (const y of [7.14,10.74]) box(trim, front+7.5,y,0,15.72,.24,depth+.36,stone)
      // Setback shafts with contrasting crowns, service penthouses and sun fins.
      const x = front+8.1, width = 12 + k%3, d = depth-1.2
      box(walls,x,10.8,0,width,h-10.8,d,palette[k%palette.length])
      const n = k%3 === 0 ? 6 : 2
      for(let j=0; j<=n; j++) {
        box(trim,x-width/2,10.8,(j/n-.5)*(d-.22),.45,h-10.5,.21,cap)
      }
      for(let y=21.6; y<h-.1; y+=k%2 ? 10.8 : 21.6)
        box(trim,x,y,0,width+.3,.38,d+.3,cap)
      box(trim,x,h,0,width+.6,.53,d+.6,cap)
      box(walls,x,h+.53,0,width*.73,3.6*(k%3+1),d*.7,palette[k%palette.length])
      if(k%4===0) box(trim,x,h+4,0,.19,11,.19,'#89919a')
      // Secondary skyline, staggered to appear in the street gaps.
      for(let j=0; j<2; j++) {
        const height = 3.6*(19+(k*7+j*11)%22)
        const offset = 40+j*26, z = (j-.5)*pitch
        box(walls,offset,0,z,18,height,pitch-4,palette[(k+3+j)%palette.length])
        box(walls,offset,height,z,14,7.2,10,palette[(k+4+j)%palette.length])
      }
    }
  }
}

export function Gangnam() {
  const { walls, trim, light, geo, facade } = useMemo(boulevard, [])
  return <>
    <GangnamStation />
    <Inst list={walls} geometry={geo} material={facade} />
    <Inst list={trim} geometry={geo} material={mat('#ffffff',{ rough:.62,metal:.15 })} />
    <Inst list={light} geometry={geo} material={mat('#ffffff',{ emissive:'#ffc57e',ei:1.3 })} cast={false} />
  </>
}
