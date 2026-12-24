import * as THREE from 'three'
import { useMemo } from 'react'
import Inst, { type InstItem, xf } from './Inst'
import { mat } from './materials'
import { pointAt, tangentAt, rightOf, yawOf, tAtZ, LENGTH } from './path'
import { crownGeometry, foliage, plantTree, treeGeometry, bark, soilGeometry, soilMaterial, grassGeometry, grassMaterial } from './Foliage'

function details() {
  const wood: InstItem[] = [], lamp: InstItem[] = [], shrubs: InstItem[] = [], posts: InstItem[] = [], soil: InstItem[] = [], grass: InstItem[] = [], trunks: InstItem[] = []
  const dark = '#30393b', oak = '#a16541'
  for (let d = 8; d < tAtZ(-328)*LENGTH; d+=11) {
    const t = d / LENGTH, tan=tangentAt(t), r=rightOf(tan), pos=pointAt(t), yaw=yawOf(tan)
    const district = t > tAtZ(-150)
    for(const side of [-1,1]) {
      const index = Math.floor(d/11) + side + 1
      // Leave the existing alternating street-light foundations clear.
      const nearLamp = Math.round(d / 30)
      if(Math.abs(nearLamp*30 - d) < 1.45 && (nearLamp%2 ? 1 : -1)===side) continue
      const dx = 5.65
      function item(list: InstItem[], x: number, y: number, z: number, w:number,h:number,l:number, c:string, angle=0) {
        list.push({m:xf(pos.x+r.x*side*x+tan.x*z,y,pos.z+r.z*side*x+tan.z*z,w,h,l,yaw+angle),c:new THREE.Color(c)})
      }
      if(index % 3 === 0) {
        // Slatted bench, including back rail and steel end frames.
        for(const end of [-.78,.78]) {
          item(wood,dx,.32,end,.45,.43,.065,dark)
          item(wood,dx+.24,.73,end,.055,.7,.065,dark)
        }
        for(let i=0;i<4;i++) item(wood,dx-.21+i*.14,.56,0,.12,.055,2,oak)
        for(let i=0;i<3;i++) item(wood,dx+.2,.73+i*.13,0,.065,.108,2,oak)
      } else {
        item(wood,dx,.32,0,.77,.44,2.3,index%2 ? '#a49987' : '#44494a')
        item(soil,dx,.53,0,.68,.1,2.19,'#ffffff')
        for(let i=0;i<4;i++) {
          item(shrubs,dx,.69,i*.51-.77,.31,.23+.12*Math.abs(Math.sin(index+i)),.3,i%2 ? '#87a451' : '#657e45',i)
        }
        // grass fringe along both long edges of the bed
        for(let i=0;i<7;i++) for(const e of [-1,1]) {
          const k=.55+.5*Math.abs(Math.sin(index*3+i*2+e)), z=-1.05+i*.35+.12*Math.sin(i+index)
          item(grass,dx+e*(.3+.05*Math.sin(i)),.5,z,k,k*(.8+.5*Math.abs(Math.sin(i*5+index))),k,'#d8e4b8',i*1.7+e)
        }
        // No tree at d=140 right side: it overlaps the Gangnam sign.
        if(district && !(d===140 && side===1) && index%2===0) { // owner 12/25: every other street tree
          plantTree(trunks,shrubs,pos.x+r.x*side*dx,pos.z+r.z*side*dx,4.5,index%2 ? '#7b9b57' : '#819b65',index,.55)
        }
      }
      if(district || index%4===1) {
        for(const z of [-2.3,2.3]) {
          item(posts,4.42,.53,z,.081,.86,.081,dark)
          item(lamp,4.42,.85,z,.169,.047,.169,'#fff2d6')
        }
      }
      if(index%4===1) {
        const angle=side*.31
        item(wood,dx,.78,3.4,.73,1.05,.095,'#b88b5d',angle)
        item(wood,dx,.78,3.4,.655,.97,.108,'#1b2927',angle)
        item(wood,dx,.2,3.4,.65,.18,.41,dark)
        for(let i=0;i<4;i++) item(wood,dx,1.08-.13*i,3.4,i===0?.48:.3,.026,.12,'#efe6cf',angle)
      }
    }
  }
  return { wood, lamp, shrubs, posts, soil, grass, trunks, box:new THREE.BoxGeometry(), pole:new THREE.CylinderGeometry(1,1,1,9), crown:crownGeometry(), mound:soilGeometry(), blade:grassGeometry() }
}

export default function Streetscape() {
  const {wood,lamp,shrubs,posts,soil,grass,trunks,box,pole,crown,mound,blade}=useMemo(details,[])
  return <>
    <Inst list={wood} geometry={box} material={mat('#ffffff')} />
    <Inst list={posts} geometry={pole} material={mat('#ffffff',{metal:.23})} />
    <Inst list={lamp} geometry={box} material={mat('#ffffff',{emissive:'#ffdfae',ei:.7})} cast={false} />
    <Inst list={soil} geometry={mound} material={soilMaterial} cast={false} />
    <Inst list={trunks} geometry={treeGeometry} material={bark} />
    <Inst list={grass} geometry={blade} material={grassMaterial} cast={false} />
    <Inst list={shrubs} geometry={crown} material={foliage} />
  </>
}
