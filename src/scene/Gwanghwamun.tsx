import { useEffect, useMemo } from 'react'
import * as T from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

// Three bays, two storeys, three open vaults. Dimensions adapted for the chase camera.
// https://encykorea.aks.ac.kr/Article/E0002439
const openings = [[-10, 2.45, 3.3], [0, 3, 3.6], [10, 2.45, 3.3]]
const sides = [-1, 1]
type Point = [number, number, number]
// The stone base leans inward as it rises: half depth / extra half width at height y.
const face = (y: number) => 6 + .62 * (1 - y / 8)

function granite() {
  const outline = new T.Shape()
  outline.moveTo(-20, -.2)
  for (const [x, r, y] of openings) {
    outline.lineTo(x-r, -.2)
    outline.lineTo(x-r, y)
    outline.absarc(x, y, r, Math.PI, 0, true)
    outline.lineTo(x+r, -.2)
  }
  outline.lineTo(20, -.2)
  outline.lineTo(20, 8)
  outline.lineTo(-20, 8)
  outline.closePath()
  const base = new T.ExtrudeGeometry(outline, { bevelEnabled: false, depth: 12, curveSegments: 12 }).translate(0,0,-6)
  const bp = base.getAttribute('position')
  for (let i=0; i<bp.count; i++) {
    const x=bp.getX(i), y=bp.getY(i)
    if (Math.abs(x) > 19.9) bp.setX(i, x + Math.sign(x)*1.5*(1-y/8))
    bp.setZ(i, Math.sign(bp.getZ(i))*face(y))
  }
  base.computeVertexNormals()
  const slabs = sides.map(s=>{
    const plane = new T.PlaneGeometry(32,47).rotateX(-Math.PI/2).translate(22.4*s,.036,12)
    const p=plane.getAttribute('position'), uv=plane.getAttribute('uv')
    for(let i=0;i<p.count;i++) uv.setXY(i,p.getX(i)*.88,p.getZ(i)*.61)
    return plane.toNonIndexed()
  })
  const walls=sides.map(s=>{
    const wall=new T.BoxGeometry(45,4,1.6).translate(42.5*s,1.9,0)
    const p=wall.getAttribute('position'), uv=wall.getAttribute('uv')
    for(let i=0;i<p.count;i++) uv.setXY(i,p.getX(i)*1.3,p.getY(i)*1.6)
    return wall.toNonIndexed()
  })
  return mergeGeometries([base,...slabs,...walls])
}

function texture(sign = false) {
  const canvas = document.createElement('canvas')
  const size = 1024
  canvas.width = sign ? 512 : size
  canvas.height = sign ? 192 : size
  const c = canvas.getContext('2d')!
  c.fillStyle = sign ? '#181d20' : '#857c70'
  c.fillRect(0,0,size,size)
  if (sign) {
    c.fillStyle = c.strokeStyle = '#ffdb82'
    c.lineWidth = 5
    c.strokeRect(10,10,492,172)
    c.textAlign = 'center'
    c.textBaseline = 'middle'
    c.font = 'bold 128px "AppleMyungjo", "Batang", "Noto Serif CJK KR", serif'
    Array.from('門化光').forEach((letter,i) => c.fillText(letter, 107+i*149, 103))
  } else {
    // Dressed granite courses: staggered joints, per-block tone, mineral speckle and rain stains.
    let seed = 7
    const rnd = () => (seed = seed*16807%2147483647)/2147483647
    const stones = ['#d8d2c8','#cfc9c0','#dfdad1','#d3cdc5','#cbc3b8','#d9cfc2']
    for (let y=0; y<8; y++) {
      const cuts = [0,.21,.5,.73].map(v => Math.round((v + (rnd()-.5)*.08 + (y%2)*.13)*size))
      cuts.forEach((left,i) => {
        const w = (i<3 ? cuts[i+1] : cuts[0]+size) - left, h = size/8, top = y*h
        for (const o of [0,-size,size]) {
          c.fillStyle = stones[Math.floor((y*5+i*3+(i*y)%4)%6)]
          c.fillRect(left+o+1.5, top+1.5, w-3, h-3)
          c.fillStyle = '#ffffff55'; c.fillRect(left+o+2, top+2, w-4, 2)
          c.fillStyle = '#5b50431f'; c.fillRect(left+o+2, top+h-6, w-4, 4)
        }
      })
    }
    for (let i=0; i<46000; i++) {
      c.fillStyle = ['#4a443c2e','#ffffff3a','#8a776333','#2e2c2a26'][i%4]
      c.fillRect(rnd()*size, rnd()*size, 1+rnd()*1.6, 1+rnd()*1.6)
    }
    for (let i=0; i<12; i++) {
      const x=rnd()*size, y=rnd()*size, w=60+rnd()*140, h=60+rnd()*160
      const g=c.createLinearGradient(0,y,0,y+h); g.addColorStop(0,'#5a503f16'); g.addColorStop(1,'#5a503f00')
      c.fillStyle=g; c.fillRect(x,y,w,h)
    }
  }
  const map = new T.CanvasTexture(canvas)
  map.colorSpace = T.SRGBColorSpace
  map.anisotropy = 8
  if (!sign) {
    map.wrapS = map.wrapT = T.RepeatWrapping
    map.repeat.set(1/6.4,1/6.4)
  }
  return map
}

// Bake all timber, masonry trim and curved roof surfaces into one vertex-coloured mesh.
function pavilion() {
  const pos: number[] = [], rgb: number[] = []
  const ink = new T.Color()
  const cube = new T.BoxGeometry().toNonIndexed()
  const attr = cube.getAttribute('position')
  function box(x:number,y:number,z:number,w:number,h:number,d:number,color:string) {
    ink.set(color)
    for (let i=0; i<attr.count; i++) {
      pos.push(x+w*attr.getX(i), y+h*attr.getY(i), z+d*attr.getZ(i))
      rgb.push(ink.r, ink.g, ink.b)
    }
  }
  function quad(a:Point,b:Point,c:Point,d:Point,color:string) {
    pos.push(...a,...b,...c,...a,...c,...d)
    ink.set(color)
    for(let i=0;i<6;i++) rgb.push(ink.r,ink.g,ink.b)
  }
  const tile='#343b42', ridge='#d3cdc2', pine='#1b5846', jade='#5f9c8b'
  const red='#8c3629', umber='#4a2620', gold='#dda64f', stone='#ded8cd', coral='#d4714c'
  box(0,8.08,0,40.5,.24,12.5,stone)
  for (const s of sides) {
    // Palace enclosure, capped with two slopes of dark tiles.
    // Stone balustrades frame the side portals and leave the roadway clear.
    for (const x of [7.3,13.6]) {
      for (const y of [.28,.85]) box(x*s,y,15,.2,.2,17.6,stone)
      for(let j=0;j<9;j++){
        const z=7+j*2
        box(x*s,.62,z,.34,1.2,.34,stone)
        box(x*s,1.18,z,.47,.16,.47,'#c5bfb2')
        box(x*s,1.34,z,.31,.16,.31,stone)
      }
    }
    for(let i=0;i<6;i++) {
      box(s*(16.2+i*.42),.12+i*.09,14,.46,.22+i*.18,16,stone)
    }
    box(s*27,.6,14,17.1,1.14,16,'#d3cbbb')
    box(42.5*s,3.55,0,45,.45,1.7,'#ebe3ce')
    for(const f of sides) {
      quad([20*s,4.35,0],[65*s,4.35,0],[65*s,3.9,f*1.18],[20*s,3.9,f*1.18],tile)
      box(42.5*s,3.85,f*1.12,45,.18,.15,'#576372')
    }
    box(42.5*s,4.36,0,45,.18,.28,tile)
    // Parapet: dark brick between pale fret panels, coping on top, spouts below.
    box(0,8.58,5.72*s,39,.8,.5,'#4b4a49')
    for(let j=1;j<5;j++) box(0,8.2+j*.16,5.98*s,38.9,.022,.02,'#a39d92')
    for(let i=-60;i<=60;i++) for(let j=0;j<5;j++) box(i*.32+(j%2)*.16,8.28+j*.16,5.98*s,.02,.15,.02,'#a39d92')
    box(0,9,5.72*s,39.3,.14,.72,stone)
    box(19.3*s,8.6,0,.5,.84,11.2,'#4b4a49')
    box(19.3*s,9,0,.72,.14,11.6,stone)
    for(const e of sides) { box(19.35*e,8.75,5.75*s,.86,1.15,.86,stone); box(19.35*e,9.38,5.75*s,1.02,.16,1.02,stone) }
    for(let i=-6;i<=6;i++) {
      const x=i*2.9
      box(x,8.58,5.99*s,1.06,.76,.07,stone)
      for(const [u,v,w,h] of [[0,.27,.82,.05],[0,-.27,.82,.05],[-.38,0,.05,.58],[.38,0,.05,.58],[0,.1,.44,.045],[0,-.1,.44,.045],[-.2,0,.045,.24],[.2,0,.045,.24]])
        box(x+u,8.58+v,6.035*s,w,h,.03,'#8d7a68')
    }
    for(const x of [-15.6,-5.2,5.2,15.6]) { box(x,7.35,6.4*s,.5,.42,.9,stone); box(x,7.5,6.72*s,.22,.14,.3,'#6e675d') }
    for (const [x,r,y] of openings) {
      const ring = (a:number, radius:number):Point => [x+radius*Math.cos(a),y+radius*Math.sin(a),(face(y+radius*Math.sin(a))+.04)*s]
      for(let i=0;i<21;i++) {
        const a=i*Math.PI/21, b=a+Math.PI/21-.006
        quad(ring(a,r),ring(b,r),ring(b,r+.73),ring(a,r+.73),i%2?stone:'#cfc8bc')
      }
      for(const edge of sides) for(let j=0;j<5;j++) {
        const x0=x+edge*r, x1=x+edge*(r+.73), y0=j*y/5+.012, y1=(j+1)*y/5-.012, k=(v:number)=>(face(v)+.04)*s
        quad([x0,y0,k(y0)],[x1,y0,k(y0)],[x1,y1,k(y1)],[x0,y1,k(y1)],j%2?stone:'#cfc8bc')
      }
      // Timber gate leaves folded back against the vault, with iron straps and studs.
      if (s > 0) for(const edge of sides) {
        const gx=x+edge*(r-.1), zc=1.4, lw=r*.92, top=y+r*.3
        box(gx,top/2,zc,.14,top,lw,'#6d2a22')
        for(let j=0;j<5;j++) {
          const gy=.35+j*(top-.7)/4
          box(gx-edge*.08,gy,zc,.03,.13,lw,'#2b2624')
          for(let n=0;n<6;n++) box(gx-edge*.12,gy,zc+(n/5-.5)*lw*.86,.06,.09,.09,'#171514')
        }
      }
    }
  }

  function storey(base:number, width:number, depth:number, height:number, rise:number, upper:boolean) {
    const eave=base+height, w=width+2.3, d=depth+2.3
    box(0,base+height/2,0,width*2,height,depth*2,umber)
    for(const s of sides) {
      for(const i of [-3,-1,1,3]) box(width*i/3,base+height/2,s*depth,.51,height,.55,red)
      box(s*width,base+height/2,0,.55,height,.55,red)
      for(let i=-10;i<=10;i++) {
        const x=i*width/10.6
        box(x,base+height*.43,s*(depth+.05),width/11,height*.63,.12,red)
        box(x,base+height*.56,s*(depth+.13),width/14,height*.31,.05,'#26403a')
        for(const f of sides) { box(x+f*.17,base+height*.56,s*(depth+.17),.045,height*.31,.05,jade); box(x,base+height*.56+f*height*.07,s*(depth+.17),width/15,.045,.05,jade) }
      }
      // Painted lintel: green field with banded blue / coral / gold ends in every bay.
      for(let i=-3;i<3;i++) {
        const bay=width/3, x=(i+.5)*bay, y=base+height*.72, z=s*(depth+.36)
        box(x,y,z,bay,.42,.16,pine)
        for(const f of sides) [[.45,.05,'#9c4f38'],[.405,.02,'#b3a47e'],[.365,.05,'#2b4a66'],[.33,.015,'#b3a47e'],[.3,.035,'#9c4f38'],[.27,.015,jade]].forEach(([u,w,color]) =>
          box(x+f*(u as number)*bay,y,z+s*.09,(w as number)*bay,.4,.03,color as string))
        for(const v of sides) box(x,y+v*.17,z+s*.1,bay*.46,.035,.03,jade)
      }
      for(let i=-13;i<=13;i++) {
        const x=i*width/13
        box(x,eave-.84,s*(depth+.37),.3,.34,1.19,pine)
        box(x,eave-.61,s*(depth+.67),.62,.12,1.56,'#2f7560')
        box(x,eave-.52,s*(depth+1.46),.6,.05,.03,coral)
        box(x,eave-.41,s*(depth+.88),.26,.2,1.95,pine)
        box(x,eave-.41,s*(depth+1.87),.2,.16,.04,coral)
        box(x,eave-.84,s*(depth+.98),.18,.18,.04,gold)
      }
    }
    box(0,eave-.31,0,width*2+3,.23,depth*2+3,pine)
    box(0,eave-.15,0,width*2+2.4,.12,depth*2+2.4,pine)

    // Hipped roof with a concave pitch, swept corners and raised hip seams.
    const crown=upper ? w-d : width-2.8
    const topDepth=upper ? 0 : depth-1.1
    for(const s of sides) for(const end of [false,true]) {
      const point=(u:number,t:number,offset=0):Point=>{
        const x=w+(crown-w)*t, z=d+(topDepth-d)*t
        const y=eave+rise*(.24*t+.76*t*t)+.86*u**6*(1-t)+offset
        return end?[x*s,y,z*u]:[x*u,y,z*s]
      }
      const n=end?32:80
      for(let i=0;i<n;i++){
        const a=i*2/n-1,b=a+2/n
        for(let j=0;j<5;j++){
          const t=j/5,v=t+.2
          const lift=(k:number)=>k%2?.12:0
          quad(point(a,t,lift(i)),point(b,t,lift(i+1)),point(b,v,lift(i+1)),point(a,v,lift(i)),
            i%2?'#4a535c':tile)
        }
        quad(point(a,0),point(b,0),point(b,0,-.21),point(a,0,-.21),tile)
        quad(point(a,0,-.21),point(b,0,-.21),point(b,0,-.34),point(a,0,-.34),pine)
        quad(point(a,0,-.34),point(b,0,-.34),point(b,.48,-rise*.35-.42),point(a,.48,-rise*.35-.42),i%2?pine:'#2a6b56')
        // Round rafter ends: coral face with a pale centre, following the swept eave.
        if(i%2) {
          const [x,y,z]=point((a+b)/2,0,-.3), k=end?[.03,.2,.2]:[.2,.2,.03], o=end?[s*.02,0]:[0,s*.02]
          box(x+o[0],y,z+o[1],k[0],k[1],k[2],coral); box(x+o[0]*2,y,z+o[1]*2,k[0],end?.07:.07,end?.07:k[2],'#f0dcb4')
        }
      }
      // Lime-plastered hip ridge with a dark tile cap and a file of guardian figures.
      if(!end) for(const f of sides) {
        for(let k=0;k<18;k++){
          const p=point(f,k/18), q=point(f,(k+1)/18), w=.24, h=.5
          const e:Point=[0,h,0], lo=(v:Point,o:number):Point=>[v[0]+o*f,v[1]-.05,v[2]-o*s], hi=(v:Point,o:number):Point=>[v[0]+o*f,v[1]+e[1],v[2]-o*s]
          for(const o of [w,-w]) quad(lo(p,o),lo(q,o),hi(q,o),hi(p,o),ridge)
          quad(hi(p,w+.06),hi(q,w+.06),hi(q,-w-.06),hi(p,-w-.06),tile)
          if(!k) quad(lo(p,w),lo(p,-w),hi(p,-w),hi(p,w),ridge)
        }
        for(let k=0;k<7;k++){
          const [x,y,z]=point(f,.02+k*.05)
          box(x,y+.66,z,.2,.3,.2,'#2c3034'); box(x,y+.88,z,.15,.15,.17,'#3a3f44')
        }
      }
    }
    if(upper){
      // Main ridge sags toward the middle and ends in raised finials.
      const len=crown+.25
      for(let i=0;i<14;i++){
        const x0=(i/7-1)*len, x1=((i+1)/7-1)*len, y=(x:number)=>eave+rise-.1+.5*(x/len)**2
        for(const o of sides) quad([x0,y(x0),o*.27],[x1,y(x1),o*.27],[x1,y(x1)+.68,o*.27],[x0,y(x0)+.68,o*.27],ridge)
        quad([x0,y(x0)+.69,.36],[x1,y(x1)+.69,.36],[x1,y(x1)+.69,-.36],[x0,y(x0)+.69,-.36],tile)
      }
      for(const s of sides) {
        box(s*len,eave+rise+.75,0,.5,1.5,.6,'#4b5055'); box(s*(len-.3),eave+rise+1.62,0,.75,.42,.46,'#4b5055'); box(s*(len+.12),eave+rise+1.9,0,.24,.4,.3,'#3a3f44')
      }
    } else for(const o of sides) {
      box(0,eave+rise-.07,o*(topDepth+.5),2*crown,1,.34,ridge)
      box(0,eave+rise+.46,o*(topDepth+.5),2*crown+.1,.08,.46,tile)
    }
  }
  storey(8.2,14,4.55,4.55,1.85,false)
  storey(14.35,11.55,3.55,3.48,3.75,true)
  box(0,16.01,4.05,4.92,1.92,.33,umber)
  cube.dispose()
  const mesh = new T.BufferGeometry()
  mesh.setAttribute('position',new T.Float32BufferAttribute(pos,3))
  mesh.setAttribute('color',new T.Float32BufferAttribute(rgb,3))
  mesh.computeVertexNormals()
  return mesh
}

// The facade stands in warm bounce light; a slight cool lift keeps the granite grey instead of khaki.
const STONE_TINT = new T.Color(1.16, 1.12, 1.2)

// Atmospheric separation keeps the distant gate from eclipsing the tower.
function gateHaze(shader: T.WebGLProgramParametersWithUniforms) {
  shader.fragmentShader = shader.fragmentShader.replace('#include <fog_fragment>', `
    #include <fog_fragment>
    #ifdef USE_FOG
      gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, .78 * smoothstep(70., 148., vFogDepth));
    #endif
  `)
}

export default function Gwanghwamun() {
  const [base, hall, blocks, plaque] = useMemo(() => [granite(), pavilion(), texture(), texture(true)] as const, [])
  useEffect(() => () => { blocks.dispose(); plaque.dispose() }, [blocks, plaque])
  return <>
    <mesh geometry={base} castShadow receiveShadow><meshStandardMaterial onBeforeCompile={gateHaze} color={STONE_TINT} map={blocks} bumpMap={blocks} bumpScale={1.2} roughness={.92} /></mesh>
    <mesh geometry={hall} castShadow receiveShadow><meshStandardMaterial onBeforeCompile={gateHaze} color={STONE_TINT} vertexColors roughness={.82} side={T.DoubleSide} /></mesh>
    <mesh position={[0,16.01,4.23]}>
      <planeGeometry args={[4.8,1.8]} />
      <meshBasicMaterial onBeforeCompile={gateHaze} map={plaque} toneMapped={false} />
    </mesh>
  </>
}
