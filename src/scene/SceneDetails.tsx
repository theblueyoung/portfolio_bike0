import { useMemo } from 'react'
import * as T from 'three'
import { useFrame } from '@react-three/fiber'
import { useUi } from '../store/journey'
import Inst, { seg, xf, type InstItem } from './Inst'
import Bondi from './Bondi'
import { pointAt, tAtZ, LENGTH, T_END } from './path'

const white = new T.MeshStandardMaterial({ roughness: .83 })
const block = new T.BoxGeometry()
const sphere = new T.IcosahedronGeometry(1, 1)
const sides = [-1, 1]
function kit() {
  const list: InstItem[] = []
  function box(x:number,y:number,z:number,w:number,h:number,d:number,c:string) {
    list.push({m:xf(x,y,z,w,h,d), c:new T.Color(c)})
  }
  function beam(a:T.Vector3,b:T.Vector3,d:number,c:string) {
    list.push({m:seg(a,b,d), c:new T.Color(c)})
  }
  return { list, box, beam }
}

function buildings(school:boolean) {
  const {list,box} = kit()
  const cream='#f6eddb', bronze='#95614b', blue='#698da0', trim='#d2cbbf'
  const side=school?1:-1, floors=school?3:10, h=floors*3
  const wall=school?5:4, face=side*wall, depth=school?28:14
  for (const z of school?[0]:[0,-18]) {
    box(0,h/2,z,wall*2,h,depth,school?'#be7753':'#e8dfcf')
    box(0,h+.19,z,wall*2+.8,.38,depth+.8,cream)
    box(0,h+1,z,wall,.2+1.6,depth*.33,trim)
    box(0,h+1.99,z,wall+.48,.25,depth*.33+.4,school?bronze:cream)
    box(face+side*.17,1.5,z,1,3,3.1,blue)
    box(face+side*1.3,3,z,3.4,.29,5.2,school?'#436f73':bronze)
    for(const s of sides) box(face+side*2.6,1.5,z+s*2,.24,3,.24,cream)
    for(let i=0;i<floors;i++) {
      const y=1.65+i*3
      box(face+side*.12,y-1.23,z,.45,.28,depth+.1,cream)
      for(let j=school?-4:-2;j<=(school?4:2);j++) {
        if(i===0 && j===0) continue
        const u=z+j*(school?3:2.65), span=school?2.48:2.2
        const pane=(i*17+j*7)%13===2?'#f6d59e':(j+i)%3?'#7595a2':'#536f82'
        box(face+side*.06,y,u,.19,1.95,span,cream)
        box(face+side*.14,y,u,.12,1.72,span-.2,pane)
        box(face+side*.23,y,u,.09,1.8,.08,trim)
        box(face+side*.24,y+.36,u,.08,.08,span,trim)
        if(!school) box(face+side*.37,y-.78,u,.68,.34,span,trim)
      }
      // Exposed narrow end facing the approaching rider.
      for(const s of sides) {
        box(s*2.5,y,z+depth/2+.08,1.42,1.68,.19,blue)
        box(s*2.5,y-.89,z+depth/2+.13,1.76,.16,.43,cream)
      }
    }
    box(0,h/2,z+depth/2+.14,1.7,h,.34,school?bronze:'#c6a481')
    if(school) {
      box(7.7,.08,z,5.4,.16,12,trim)
      for(let i=0;i<4;i++) box(8.3,.19,3+i*1.35,4,.06,1.12,cream)
    }
  }
  return list
}

export function Bundang({school=false}:{school?:boolean}) {
  const list=useMemo(()=>buildings(school),[school])
  return <Inst list={list} geometry={block} material={white} />
}

function mountain(peak:number) {
  // Namsan: a broad wooded ridge (long shoulder to the left, shorter fall to the right) with a secondary summit and gullies
  const WL=2.5*peak, WR=.95*peak, D=1.65*peak
  const terrain=new T.PlaneGeometry(WL+WR,2*D,120,84).rotateX(-Math.PI/2).translate((WR-WL)/2,0,0)
  const p=terrain.getAttribute('position'), colors=[]
  const crowns:InstItem[]=[]
  const hash=(a:number,b:number)=>{const v=Math.sin(a*127.1+b*311.7)*43758.5453;return v-Math.floor(v)}
  function elevation(x:number,z:number) {
    const r=Math.hypot(x/(x>0?WR:WL),z/D)
    const dome=.72*Math.exp(-((r/.5)**2))+.28*Math.max(0,1-r)**1.4
    const second=.5*Math.exp(-(((x+1.1*peak)/(.55*peak))**2+(z/(.7*peak))**2))
    const k=peak/66, gully=(3.5*Math.sin(x*.113/k+z*.068/k)+2.1*Math.cos(z*.16/k-x*.02/k)+1.4*Math.sin(.28*x/k-.07*z/k))*k
    return peak*Math.max(dome,second+.3*dome)*(1-Math.max(0,r-.85)/.15*(r>.85?1:0))+gully*Math.min(1,r*3)*Math.max(0,1-r)-.5
  }
  const lo=new T.Color('#244a2c'), hi=new T.Color('#6f9a4e'), dry=new T.Color('#8f9a4a')
  for(let i=0;i<p.count;i++) {
    const x=p.getX(i),z=p.getZ(i),h=elevation(x,z)
    p.setY(i,Math.max(-.12,h))
    const j=hash(x,z), color=lo.clone().lerp(hi,Math.min(1,Math.max(0,h/peak)*.8+.35*j)).lerp(dry,j>.86?.45:0)
    colors.push(color.r*.8,color.g*.8,color.b*.8)
    if(h>1.5 && Math.hypot(x,z)>12) {
      const s=(1.9+1.5*hash(z,x))*peak/66
      crowns.push({m:xf(x+(j-.5)*4,h+s*.35,z+(hash(x+3,z)-.5)*4,s*1.3,s*(.8+.5*j),s*1.3,i),c:color.multiplyScalar(.85+.4*hash(x*3,z*7))})
    }
  }
  const index=terrain.getIndex()!, keep:number[]=[]
  for(let i=0;i<index.count;i+=3) {
    const tri=[index.getX(i),index.getX(i+1),index.getX(i+2)]
    if(tri.some(j=>p.getY(j)>0)) keep.push(...tri)
  }
  terrain.setIndex(keep)
  terrain.setAttribute('color',new T.Float32BufferAttribute(colors,3))
  terrain.computeVertexNormals()
  return {terrain,crowns}
}
export function Mountain({peak}:{peak:number}) {
  const {terrain,crowns}=useMemo(()=>mountain(peak),[peak])
  return <>
    <mesh geometry={terrain} receiveShadow><meshStandardMaterial vertexColors /></mesh>
    <Inst list={crowns} geometry={sphere} material={white} cast={false} />
    <mesh position={[0,peak-.6,0]}><cylinderGeometry args={[10,14,1.6,16]}/><meshStandardMaterial color="#afaa98"/></mesh>
  </>
}

const launches = [[-20,65],[-47,34],[-26,10],[33,63]]

function hullGeometry() {
  const vertices:number[]=[]
  const outline=[[-1.82,-5],[1.82,-5],[2,-3],[1.97,2],[1.46,3.75],[0,5.6],[-1.46,3.75],[-1.97,2],[-2,-3]]
  for(const [x,z] of launches) {
    for(let i=0;i<outline.length;i++){
      const [a,b]=outline[i], [c,d]=outline[(i+1)%outline.length]
      const lowA=[x+.7*a,-.12,z+.81*b], lowB=[x+.7*c,-.12,z+.81*d]
      const topA=[x+a,1.05,z+b], topB=[x+c,1.05,z+d]
      vertices.push(...lowA,...lowB,...topB,...lowA,...topB,...topA,...topA,...topB,x,1.05,z)
    }
  }
  const geometry=new T.BufferGeometry()
  geometry.setAttribute('position',new T.Float32BufferAttribute(vertices,3))
  geometry.computeVertexNormals()
  return geometry
}

function harbour(shore:number) {
  const {list,box,beam}=kit()
  const steel='#394b56', iron='#506573', sandstone='#d7bfa0', concrete='#b8b2a7'
  const v=(x:number,y:number,z:number)=>new T.Vector3(x,y,z)
  // Local origin is the centre of the straight waterfront road, opposite the opera house.
  const centre=-21, span=90, depth=-47
  const chord=(i:number,top:number,f:number)=>{
    const t=i/10
    return v(centre+span*t,12+28*(1-t*t)+top*(6+3*t*t),depth+f*4.5)
  }
  box(centre,12,depth,400,1.6,10,steel)
  for(const side of sides) {
    const x=centre+side*(span+7)
    for(const j of [0,1,2,3,4,5]) box(x+side*j*20,5.8,depth,5,11.6,10,concrete)
    for(const f of sides) {
      const z=depth+f*5
      box(x,13,z,8.6,26,5.6,sandstone)
      box(x,28,z,7.8,5,5.1,sandstone)
      box(x,30.8,z,8.6,.75,5.8,concrete)
      box(x,24,z+f*2.84,3.3,4.8,.1,'#726d66')
      box(x,12,z,9.6,1.7,6.4,concrete)
    }
    box(centre,13,depth+side*5,400,.45,.35,iron)
    for(let i=-10;i<10;i++) {
      const a=chord(i,0,side), b=chord(i+1,0,side)
      const c=chord(i,1,side), d=chord(i+1,1,side)
      beam(a,b,.9,steel); beam(c,d,.94,steel)
      beam(a,d,.36,iron); beam(c,b,.36,iron)
      beam(c,a,.42,steel)
      beam(c,chord(i+1,1,-side),.38,iron)
      if(i>-10) beam(a,v(a.x,12,a.z),.22,iron)
    }
    beam(chord(10,0,side),chord(10,1,side),.46,steel)
    // Promenade and planted beds under the last section of tree-lined street.
    const length=-10-shore, middle=(shore-10)/2
    box(side*18.2,.014,middle,23.6,.135,length,'#c7b698')
    box(side*7.3,.08,middle,1.8,.12,length,'#839652')
    box(side*30.1,.11,middle,.42,.37,length,concrete)
    box(side*18.2,.11,-10.2,23.6,.36,.38,concrete)
    for(let j=0;j<19;j++) {
      const z=-12-j*6
      if(z<shore) break
      box(side*29.7,.44,z,.5,.83,.5,iron)
      box(side*29.7,.86,z,.65,.1,.65,concrete)
    }
    // Quay edge, railing and stone bollards along the bike approach.
    box(side*6.42,.13,47,.48,.32,114,concrete)
    for(let j=0;j<39;j++) box(side*6.39,.69,j*3-10,.11,1.1,.11,iron)
    for(const y of [.6,1.2]) box(side*6.39,y,47,.1,.09,114,steel)
  }
  box(46,.16,2,44,.54,70,'#b8aa95')
  for(let i=0;i<6;i++) box(24+i*.48,.35+i*.115,2,.58,.18,35,sandstone)
  for(let j=0;j<14;j++) box(24,.53,33-j*4.8,.42,.75,.42,iron)
  for(const [x,z] of launches) {
    box(x,1.22,z-.45,3.14,.37,5.8,'#dfae56')
    box(x,1.77,z-.45,2.91,.78,5.28,'#254054')
    box(x,2.21,z-.45,3.46,.19,5.8,'#ffffff')
    for(const f of sides) {
      for(let i=-2;i<=2;i++) box(x+f*1.46,1.77,z-.45+i*1.21,.09,.78,.1,'#ebeee7')
      for(let j=0;j<5;j++) box(x+f*1.75,1.31,z-4+j*1.5,.055,.54,.055,steel)
      box(x+f*1.75,1.58,z-1,.06,.07,6,steel)
      beam(v(x+f*1.75,1.58,z+2),v(x,1.58,z+5),.07,steel)
    }
    box(x,2.84,z,.09,1.3,.09,steel)
    box(x,3.43,z,.83,.12,.11,'#ffffff')
    box(x,3.74,z,.05,.6,.05,steel)
  }
  return list
}
// Two strips leave the road and footpaths clear. Analytic ripples avoid reflection passes.
function harbourWater() {
  return new T.ShaderMaterial({
    fog: true,
    uniforms: T.UniformsUtils.merge([T.UniformsLib.fog,{phase:{value:0}}]),
    vertexShader: `
      #include <fog_pars_vertex>
      varying vec3 world;
      void main() {
        world = (modelMatrix * vec4(position,1.)).xyz;
        vec4 mvPosition = viewMatrix * vec4(world,1.);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: `
      #include <fog_pars_fragment>
      varying vec3 world;
      uniform float phase;
      void main() {
        vec2 p=world.xz;
        float t=phase;
        float a=sin(p.y*2.6+p.x*.32+t+sin(p.x*1.1));
        float b=sin(p.y*4.7-p.x*.8-t*1.4+sin(p.y*.4+p.x*.65));
        float wave=(a+b)*.5;
        vec3 v=normalize(cameraPosition-world);
        vec3 n=normalize(vec3(.04*a,1.,.13*wave));
        float f=pow(1.-clamp(dot(v,n),0.,1.),4.);
        vec3 c=mix(vec3(.018,.18,.25),vec3(.21,.57,.68),.63*f+.15+.12*wave);
        float cutoff=max(.02,fwidth(p.y)*4.);
        c+=vec3(.64,.78,.76)*smoothstep(.84,1.,wave)*(1.-smoothstep(.1,1.6,cutoff));
        gl_FragColor=vec4(c,1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  })
}

export function Harbour() {
  const water=useMemo(harbourWater,[])
  const hulls=useMemo(hullGeometry,[])
  useFrame((_,dt)=>{ if(!useUi.getState().reduced) water.uniforms.phase.value+=Math.min(dt,.05) })
  // Bondi's rail stands 9 m past the bike's final stop (T_END); World's sidewalk ends at T_END+8 m. Local origin is the z=-1385 anchor used by Landmarks.
  const shore=useMemo(()=>pointAt(T_END+9/LENGTH).z-pointAt(tAtZ(-1385)).z,[])
  const list=useMemo(()=>harbour(shore),[shore])
  return <>
    <Inst list={list} geometry={block} material={white}/>
    <mesh geometry={hulls}><meshStandardMaterial color="#eff3ef" side={T.DoubleSide}/></mesh>
    {sides.map(s=><mesh key={s} material={water} position={[s*136.4,.038,(104+shore)/2]} rotation={[-Math.PI/2,0,0]}>
      <planeGeometry args={[260,104-shore]}/>
    </mesh>)}
    <Bondi z={shore}/>
  </>
}
