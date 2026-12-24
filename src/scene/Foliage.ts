import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { xf, type InstItem } from './Inst'
import { TIER } from '../config/quality'

/** A single alpha-tested twig atlas shared by park trees, hedges and street trees. */
function sprig() {
  // REAL-LEAF (owner 12/18): a 512 px atlas of many small leaves on fine twigs (a leaf is ~1/40 of the spray, not 1/10), dark inner
  // leaves first and lit outer ones on top, so a crown reads as thousands of leaves with depth instead of a few painted dabs
  const S = 512, canvas = document.createElement('canvas')
  canvas.width = canvas.height = S
  const ctx = canvas.getContext('2d')!
  let seed = 1021
  function rand() {
    seed = (Math.imul(1664525,seed)+1013904223)>>>0
    return seed / 4294967296
  }
  // leaf clumps scattered over the whole card (denser toward the middle, ragged at the rim): no fan of twigs to read as brush strokes
  const tips: [number, number, number][] = []
  for (let i = 0; i < 46; i++) { const r = S * .4 * Math.sqrt(rand()), th = rand() * 6.283; tips.push([S / 2 + Math.cos(th) * r, S / 2 + Math.sin(th) * r, rand() * 6.283]) }
  const leaf = (lx:number, ly:number, rot:number, k:number, tone:number) => {
    const rx = (2.2+rand()*2)*k, ry = (5+rand()*4.5)*k
    ctx.save(); ctx.translate(lx,ly); ctx.rotate(rot)
    ctx.fillStyle = 'rgb('+Math.round(tone*.96)+','+tone+','+Math.round(tone*.86)+')'
    ctx.beginPath(); ctx.moveTo(0,-ry); ctx.quadraticCurveTo(rx*1.25,-ry*.1,0,ry); ctx.quadraticCurveTo(-rx*1.25,-ry*.1,0,-ry); ctx.fill() // pointed blade
    ctx.fillStyle = 'rgba(255,255,255,.16)'; ctx.beginPath(); ctx.moveTo(0,-ry); ctx.quadraticCurveTo(rx*1.25,-ry*.1,0,ry); ctx.closePath(); ctx.fill() // lit half
    ctx.strokeStyle = 'rgba(40,46,30,.55)'; ctx.lineWidth = .6; ctx.beginPath(); ctx.moveTo(0,-ry*.9); ctx.lineTo(0,ry*.9); ctx.stroke() // midrib
    ctx.restore()
  }
  for (const pass of [0, 1, 2]) for (const [tx,ty,ta] of tips) { // 0 = deep shade, 2 = sunlit top layer
    const n = pass === 0 ? 16 : 12
    for(let i=0;i<n;i++) {
      const r = 46 * Math.sqrt(rand()), th = rand()*6.283
      const tone = Math.floor((pass === 0 ? 92 : pass === 1 ? 150 : 205) + rand()*50)
      leaf(tx+Math.cos(th)*r, ty+Math.sin(th)*r, ta + (rand()-.5)*3, pass === 0 ? 1.15 : 1, tone)
    }
  }
  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy=4
  return tex
}
export const foliage = new THREE.MeshStandardMaterial({
  map:sprig(), side:THREE.DoubleSide, alphaTest:.3, vertexColors:true, roughness:.95,
})
foliage.customProgramCacheKey = () => 'foliage-v5'
foliage.onBeforeCompile = sh => {
  sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
    // translucency: looking toward the (fixed, see SUN_DIR) sun, leaves glow yellow-green; sky-lit rim keeps the crown from going flat
    vec3 fV = normalize(vViewPosition);
    vec3 fL = normalize(mat3(viewMatrix) * vec3(-.64, .41, -.72));
    float fBack = pow(max(dot(-fV, fL), 0.), 3.);
    float fLum = dot(diffuseColor.rgb, vec3(.33));
    totalEmissiveRadiance += diffuseColor.rgb * .17 + vec3(.62, .78, .16) * fLum * fBack * .55;
    diffuseColor.rgb *= .86 + .3 * smoothstep(.15, .6, fLum);   // stretch leaf light/dark contrast`)
}

/** Radial sprays share a single geometry. Each base starts inside the crown
 * so the central stems overlap even when the camera orbits behind the tree.
 * Round crowns: lobes spread over a sphere-ish shell with per-lobe size/hue jitter and gaps, not a stacked cone. */
export function crownGeometry(pine = false) {
  const lobes = []
  const N = pine ? 30 : TIER === 'low' ? 30 : 52 // fuller crowns (was 22 / 24 / 34)
  for(let i=0; i<N; i++) {
    const angle = i * 2.39996, f=i/(N-1)
    const j1 = Math.sin(i*17.3), j2 = Math.sin(i*7.9+1)
    const tilt = pine ? 1.48-f*.97 : 1.5 - f*1.25 + j2*.22
    const height = pine ? 1.68-f*.6 : 1.35 + .3*j1 + .12*Math.sin(f*Math.PI)
    const lobe = new THREE.PlaneGeometry(pine ? 1.38-f*.33 : 1.5+.3*j2,height)
    lobe.translate(0,height*.5,0)
    lobe.rotateY(Math.sin(i*5)*1.1)
    lobe.rotateX(tilt)
    lobe.rotateY(angle)
    // lower lobes sit outward, the top ones climb: an oblate ball with a lumpy silhouette
    lobe.translate(0,pine ? f*2.23-1.26 : -.8 + f*.95 + .12*j1,0)
    const ao=.79+f*.7
    const hue = pine ? 0 : .09*j1
    const color = new THREE.Float32BufferAttribute(new Float32Array(12),3)
    for(let j=0;j<4;j++) color.setXYZ(j,ao*(1+hue),ao*(1-hue*.3),ao*(.91-hue*.6))
    lobe.setAttribute('color',color)
    lobes.push(lobe)
  }
  return mergeGeometries(lobes)
}

const lcg = (s:number) => () => ((s=(Math.imul(s,1664525)+1013904223)>>>0)/4294967296)
const _tmp = new THREE.Vector3()

/** Tapered, ridged tube along a polyline. Vertex colours carry bark tone + dark furrows. */
function tube(pts:THREE.Vector3[], rad:number[], sides:number, rand:()=>number, base:number[]) {
  const pos:number[]=[], col:number[]=[], idx:number[]=[]
  pts.forEach((p,i) => {
    const t = _tmp.subVectors(pts[Math.min(i+1,pts.length-1)], pts[Math.max(i-1,0)]).normalize()
    const ref = Math.abs(t.x) > .9 ? new THREE.Vector3(0,0,1) : new THREE.Vector3(1,0,0)
    const n = new THREE.Vector3().crossVectors(ref,t).normalize(), b = new THREE.Vector3().crossVectors(t,n)
    for(let k=0;k<sides;k++) {
      const a = k/sides*Math.PI*2, ridge = k&1 ? .86 : 1, r = rad[i]*ridge
      pos.push(p.x+(n.x*Math.cos(a)+b.x*Math.sin(a))*r, p.y+(n.y*Math.cos(a)+b.y*Math.sin(a))*r, p.z+(n.z*Math.cos(a)+b.z*Math.sin(a))*r)
      const s = (k&1 ? .68 : 1) * (.85+.3*rand()) * (1-.18*i/pts.length)
      col.push(base[0]*s, base[1]*s, base[2]*s)
    }
  })
  for(let i=0;i<pts.length-1;i++) for(let k=0;k<sides;k++) {
    const a=i*sides+k, b=i*sides+(k+1)%sides, c=a+sides, d=b+sides
    idx.push(a,c,b,b,c,d)
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos,3))
  g.setAttribute('color', new THREE.Float32BufferAttribute(col,3))
  g.setIndex(idx); g.computeVertexNormals()
  return g
}

/** Unit-height tree frame: flared trunk, buttress roots, forking boughs and twigs (trunk top ≈ .3, boughs reach ≈ .6).
 * `tips` are the bough ends where plantTree hangs the smaller crown clumps. */
function buildTree() {
  const rand = lcg(77), parts:THREE.BufferGeometry[] = [], tips:THREE.Vector3[] = []
  const bark = [.4,.31,.23]
  const V = (x:number,y:number,z:number) => new THREE.Vector3(x,y,z)
  // trunk: flared foot, slight S-curve
  const trunk = [V(0,-.01,0),V(.003,.04,.002),V(.012,.12,-.006),V(.008,.22,.01),V(0,.3,.004)]
  parts.push(tube(trunk,[.052,.03,.026,.023,.02],7,rand,bark))
  // roots: short buttresses diving into the ground, so the foot is not a clean cylinder
  for(let i=0;i<5;i++) {
    const a = i*1.26+rand()*.5, c = Math.cos(a), s = Math.sin(a), l = .07+rand()*.06
    parts.push(tube([V(0,.045,0),V(c*l*.5,.016,s*l*.5),V(c*l,-.012,s*l)],[.02,.013,.006],5,rand,bark))
  }
  // boughs fork from the trunk top; each splits into twigs reaching into the crown
  function bough(from:THREE.Vector3, dir:THREE.Vector3, len:number, r0:number, depth:number) {
    const end = from.clone().addScaledVector(dir,len), mid = from.clone().lerp(end,.5).add(V((rand()-.5)*.02,.015,(rand()-.5)*.02))
    parts.push(tube([from,mid,end],[r0,r0*.72,r0*.42],5,rand,bark))
    if(depth===1) tips.push(end)
    if(depth>0) for(let i=0;i<3;i++) {
      const a = i*2.1+rand()*1.2
      bough(end, dir.clone().multiplyScalar(.7).add(V(Math.cos(a)*.7,.28,Math.sin(a)*.7)).normalize(), len*(.55+rand()*.2), r0*.5, depth-1)
    }
  }
  const top = trunk[4]
  for(let i=0;i<3;i++) {
    const a = i*2.09+.4+rand()*.5, up = i===0 ? .9 : .55
    bough(top, V(Math.cos(a)*(1-up)*1.2,up,Math.sin(a)*(1-up)*1.2).normalize(), .2+rand()*.07, .017, 1)
  }
  const geo = mergeGeometries(parts)
  parts.forEach(p => p.dispose())
  return { geo, tips }
}
const TREE = buildTree()
export const treeGeometry = TREE.geo
export const bark = new THREE.MeshStandardMaterial({ vertexColors:true, roughness:1, color:'#ffffff' })
const BARK_TINTS = ['#e8dccb','#cfc2b0','#f0e6d4','#b9ab98'].map(c => new THREE.Color(c))

/** Natural tree from instanced parts: trunk+boughs (treeGeometry) plus a main crown and uneven side clumps.
 * Own hash rng from x,z so callers' random sequences (and therefore the layout) stay untouched. */
export function plantTree(trunks:InstItem[], leaves:InstItem[], x:number, z:number, h:number, green:string, yaw:number, y0=0) {
  const rand = lcg((Math.imul(Math.round(x*100),73856093) ^ Math.imul(Math.round(z*100),19349663))>>>0)
  const lean = (rand()-.5)*.1, wid = .8+rand()*.4
  const m = xf(x,y0,z,h*wid,h*(.92+rand()*.16),h*wid,yaw,lean,lean*.6)
  trunks.push({ m, c:BARK_TINTS[Math.floor(rand()*4)] })
  const tint = (o:number) => new THREE.Color(green).offsetHSL((rand()-.5)*.035,(rand()-.5)*.12,(rand()-.5)*.1*o)
  // main crown sits off-centre and is squashed unevenly
  const mc = new THREE.Vector3(0,.6,0).applyMatrix4(m), s = h*(.15+rand()*.07)
  leaves.push({ m:xf(mc.x+(rand()-.5)*h*.06,mc.y,mc.z+(rand()-.5)*h*.06,s*(.9+rand()*.3),s*(.75+rand()*.3),s*(.9+rand()*.3),rand()*6,(rand()-.5)*.3,(rand()-.5)*.3), c:tint(1) })
  const n = 2 // owner 12/25: one side clump less on every tree (was 3 on high tier)
  TREE.tips.slice(0,n).forEach((t,i) => {
    if(i===n-1 && rand()<.3) return // a bare side gives the crown a gap, so it is not a perfect ball
    const p = t.clone().applyMatrix4(m), k = h*(.06+rand()*.07)
    leaves.push({ m:xf(p.x,p.y+k*.3,p.z,k*(.9+rand()*.4),k*(.7+rand()*.3),k*(.9+rand()*.4),rand()*6), c:tint(1.4) })
  })
}

/** Bed soil: lumpy heap, unit footprint 1×1, centre dome ≈ .5 high. */
export function soilGeometry() {
  const g = new THREE.PlaneGeometry(1,1,10,10).rotateX(-Math.PI/2), p = g.getAttribute('position'), rand = lcg(5), col:number[] = []
  for(let i=0;i<p.count;i++) {
    const x = p.getX(i), z = p.getZ(i), e = Math.max(Math.abs(x),Math.abs(z))*2
    const y = (1-e*e)*.5 + (Math.sin(x*23+z*7)*.5+Math.sin(z*31-x*11)*.5)*.09*(1-e*.6)
    p.setY(i,Math.max(0,y))
    const s = .72+.5*rand()*(1-e*.3)
    col.push(.26*s,.19*s,.13*s)
  }
  g.setAttribute('color',new THREE.Float32BufferAttribute(col,3))
  g.computeVertexNormals()
  return g
}
export const soilMaterial = new THREE.MeshStandardMaterial({ vertexColors:true, roughness:1, color:'#ffffff' })

/** Grass tuft of bent blades, base dark → tip light. ~.3 m tall at scale 1. */
export function grassGeometry() {
  const rand = lcg(31), pos:number[] = [], col:number[] = []
  const blades = TIER==='low' ? 5 : 9
  for(let i=0;i<blades;i++) {
    const a = i/blades*6.283+rand(), r = .02+rand()*.05, h = .2+rand()*.14, bend = (.04+rand()*.08)
    const bx = Math.cos(a)*r, bz = Math.sin(a)*r, dx = Math.cos(a)*bend, dz = Math.sin(a)*bend
    const px = -Math.sin(a)*.018, pz = Math.cos(a)*.018
    // base pair, mid pair (bent), tip
    const v = [[bx-px,0,bz-pz],[bx+px,0,bz+pz],[bx+dx*.5-px*.7,h*.55,bz+dz*.5-pz*.7],[bx+dx*.5+px*.7,h*.55,bz+dz*.5+pz*.7],[bx+dx*1.6,h,bz+dz*1.6]]
    for(const t of [[0,1,2],[1,3,2],[2,3,4]]) t.forEach(k => {
      pos.push(...v[k])
      const f = v[k][1]/h, s = .85+.3*rand()*.5
      col.push((.3+.4*f)*s,(.42+.4*f)*s,(.16+.12*f)*s)
    })
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3))
  g.setAttribute('color',new THREE.Float32BufferAttribute(col,3))
  g.computeVertexNormals()
  return g
}
export const grassMaterial = new THREE.MeshStandardMaterial({ vertexColors:true, roughness:1, side:THREE.DoubleSide, color:'#ffffff' })
