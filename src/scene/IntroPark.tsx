import * as THREE from 'three'
import { useMemo } from 'react'
import Inst, { xf, type InstItem } from './Inst'
import { crownGeometry, foliage, plantTree, treeGeometry, bark, grassGeometry, grassMaterial } from './Foliage'
import { mat, pavement } from './materials'

function park() {
  const stone:InstItem[]=[], leaves:InstItem[]=[], trunks:InstItem[]=[], grass:InstItem[]=[]
  let seed=302
  const rand=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296)
  function add(batch:InstItem[],x:number,y:number,z:number,w:number,h:number,d:number,c:string,yaw=0) {
    batch.push({m:xf(x,y,z,w,h,d,yaw),c:new THREE.Color(c)})
  }
  // Behind the start line, the cycle path meets a paved promenade.
  // (asphalt and pavers are textured strips in IntroPark(), continuing World's road uv so there is no seam at z=0)
  for(const side of [-1,1]){
    add(stone,side*4,.065,13,.19,.15,26,'#a99e88')
    add(stone,side*3.59,.026,13,.12,.01,26,'#e3d6be')
  }
  for(let j=0;j<5;j++) add(stone,0,.026,1+j*5,.18,.01,2,'#e6e0cd')
  const pathAngle=.39
  for(let j=0;j<32;j++){
    const x=-7-j*1.18,z=4+j*1.18*Math.tan(pathAngle)
    add(stone,x,.014,z,1.272,.086,3.2,j%2?'#d8c5a8':'#d5c3aa',pathAngle)
    for(const s of [-1,1]) add(stone,x+s*.64,.05,z+s*1.54,1.282,.11,.14,'#e3d8bf',pathAngle)
  }
  const greens=['#78904d','#91a25d','#637c50','#a3a654']
  function tree(x:number,z:number,h:number) {
    const g=greens[Math.floor(rand()*4)]
    plantTree(trunks,leaves,x,z,h,g,rand()*6)
  }
  // Leave the western half of the opening shot low and quiet for the title.
  for(let i=0;i<30;i++){
    const x=-8-rand()*37,z=10+(-x-8)*.5+rand()*15
    const scale = z > -x*1.32 ? .24 : .76
    tree(x,z,scale*(3.8+rand()*4.2))
  }
  for(let i=0;i<41;i++){
    const x=-16-rand()*53,z=rand()*10-2
    tree(x,z,1.4+rand()*1.85)
  }
  for(let i=0;i<54;i++) {
    const x=-7.8-rand()*17, z=7+(-x-7)*.41+rand()*1.6
    const s=.4+rand()*.48
    add(leaves,x,s*.56,z,s,.57*s,s,greens[i%4],i)
  }
  for(const x of [-10,-17,-26]) {
    const z=5.85+(-x-7)*.41
    add(stone,x,.56,z,2.5,.11,.57,'#a0744a',pathAngle)
    for(let slat=0;slat<3;slat++) add(stone,x+.1,.69+.15*slat,z+.24,2.5,.12,.08,'#946c47',pathAngle)
    for(const s of [-1,1]) add(stone,x+s*.81+.12,.8,z-s*.33+.28,.075,.6,.075,'#46493f',pathAngle)
    for(const s of [-1,1]) add(stone,x+s*.81,.29,z-s*.33,.1,.58,.5,'#46493f',pathAngle)
  }
  // Low wooded folds mask the horizon where the ground plane runs out.
  const ridge = new THREE.PlaneGeometry(340,180,80,34).rotateX(-Math.PI/2)
  const pos=ridge.getAttribute('position'), colors=[]
  for(let i=0;i<pos.count;i++){
    const a=pos.getX(i)*.007+.84,r=pos.getZ(i)+167
    const shoulder=8+4*Math.cos(4*a)+1.6*Math.sin(a*15)+.5*Math.cos(a*51)
    const y=shoulder*Math.sin(Math.PI*(r-77)/180)+rand()*1.25-2
    pos.setXYZ(i,-r*Math.cos(a),y,r*Math.sin(a))
    const c=new THREE.Color('#59755c').lerp(new THREE.Color('#88a284'),rand()*.28+.32)
    colors.push(c.r,c.g,c.b)
  }
  ridge.setAttribute('color',new THREE.Float32BufferAttribute(colors,3))
  ridge.computeVertexNormals()
  // Fill the empty grass behind the start line: low hedges plus short-trunked trees (own rng, so the layout above is unchanged).
  let s2=911
  const r2=()=>((s2=(Math.imul(s2,1664525)+1013904223)>>>0)/4294967296)
  for(let i=0;i<46;i++){
    const side=i%2?1:-1, x=side*(7.6+r2()*13), z=-4+r2()*46
    if(Math.abs(x)<7.6||(z>26&&Math.abs(x)<4)) continue
    const s=.55+r2()*.7
    add(leaves,x,s*.56,z,s,.57*s,s,greens[i%4],i)
  }
  for(let i=0;i<9;i++){
    const x=(i%2?1:-1)*(10+r2()*10), z=2+r2()*36, h=2.2+r2()*1.6
    plantTree(trunks,leaves,x,z,h,greens[i%4],r2()*6)
  }
  // Grass fringe along the paving edges (own rng: layout above is unchanged).
  let s3=57
  const r3=()=>((s3=(Math.imul(s3,1664525)+1013904223)>>>0)/4294967296)
  const tuft=(x:number,z:number)=>{ const k=.7+r3()*.9; grass.push({m:xf(x,0,z,k,k*(.8+r3()*.6),k,r3()*6),c:new THREE.Color(greens[Math.floor(r3()*4)]).lerp(new THREE.Color('#ffffff'),.5)}) }
  for(let j=0;j<32;j++){
    const x=-7-j*1.18,z=4+j*1.18*Math.tan(pathAngle)
    for(const s of [-1,1]) for(let k=0;k<2;k++) tuft(x+s*(.64+.1)+r3()*.9,z+s*(1.78+r3()*.35))
  }
  for(let z=.5;z<26;z+=.9) for(const s of [-1,1]) tuft(s*(6.55+r3()*.3),z+r3()*.5)
  return {stone,trunks,leaves,grass,ridge,box:new THREE.BoxGeometry(),tree:treeGeometry,crown:crownGeometry(),blade:grassGeometry()}
}

// flat strip x0..x1, z0..z1 at height y; uv = (x, -z) so it carries on from World's road ribbon uv (u = lateral offset, v = metres travelled)
function strip(x0:number,x1:number,z0:number,z1:number,y:number){
  const g=new THREE.BufferGeometry()
  g.setAttribute('position',new THREE.Float32BufferAttribute([x0,y,z0,x1,y,z0,x0,y,z1,x1,y,z1],3))
  g.setAttribute('uv',new THREE.Float32BufferAttribute([x0,-z0,x1,-z0,x0,-z1,x1,-z1],2))
  g.setIndex([0,2,1,1,2,3]); g.computeVertexNormals()
  return g
}

export default function IntroPark(){
  const {stone,trunks,leaves,grass,ridge,box,tree,crown,blade}=useMemo(park,[])
  const paving=useMemo(()=>({road:strip(-4,4,0,26,.02),walkL:strip(-6.4,-4,0,26,.1),walkR:strip(4,6.4,0,26,.1),asphalt:pavement(),stone:pavement(true)}),[])
  return <>
    <mesh geometry={ridge}><meshStandardMaterial vertexColors side={THREE.DoubleSide} roughness={1}/></mesh>
    <mesh geometry={paving.road} material={paving.asphalt} receiveShadow />
    <mesh geometry={paving.walkL} material={paving.stone} receiveShadow />
    <mesh geometry={paving.walkR} material={paving.stone} receiveShadow />
    <Inst list={stone} geometry={box} material={mat('#ffffff')} />
    <Inst list={trunks} geometry={tree} material={bark} />
    <Inst list={leaves} geometry={crown} material={foliage} />
    <Inst list={grass} geometry={blade} material={grassMaterial} cast={false} />
  </>
}
