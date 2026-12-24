import * as THREE from 'three'

/** Shared look: ONE facade material for every building so colour, light and glass read consistently across chapters. */
export const facadeUniforms = { uNight: { value: 0.28 }, uSky: { value: new THREE.Color('#9fbbd8') } }

const GLSL_HASH = /* glsl */ `
float hash21(vec2 p){ p = fract(p*vec2(123.34, 456.21)); p += dot(p, p+45.32); return fract(p.x*p.y); }
float vnoise21(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f); return mix(mix(hash21(i),hash21(i+vec2(1,0)),f.x),mix(hash21(i+vec2(0,1)),hash21(i+1.),f.x),f.y); }
`

export function makeFacadeMaterial() {
  const m = new THREE.MeshStandardMaterial({ flatShading: true, roughness: 0.82, metalness: 0.02 })
  m.customProgramCacheKey = () => 'facade-v2'
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uNight = facadeUniforms.uNight
    sh.uniforms.uSky = facadeUniforms.uSky
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vFW; varying vec3 vFN;')
      .replace('#include <worldpos_vertex>', `#include <worldpos_vertex>
        vec4 fw = vec4(transformed, 1.0); vec3 fn = objectNormal;
        #ifdef USE_INSTANCING
          fw = instanceMatrix * fw; fn = mat3(instanceMatrix) * fn;
        #endif
        fw = modelMatrix * fw; vFW = fw.xyz; vFN = normalize(mat3(modelMatrix) * fn);`)
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vFW; varying vec3 vFN; uniform float uNight; uniform vec3 uSky;\n${GLSL_HASH}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec3 fn_ = normalize(vFN);
        float side_ = 1.0 - smoothstep(0.35, 0.65, abs(fn_.y));
        float win_ = 0.0; float lit_ = 0.0; vec3 base_ = floor(diffuseColor.rgb * 40.0 + 0.5) / 40.0;   // per-building constant: quantised so interpolation jitter can't flip the hash per pixel
        if (side_ > 0.0) {
          vec3 td_ = normalize(vec3(-fn_.z, 0.0, fn_.x));
          // three facade modules, chosen per building from its instance colour: punched grid / ribbon bands / vertical strips
          float mod_ = floor(hash21(vec2(base_.r * 91.0, base_.b * 57.0)) * 3.0);
          float cw_ = mod_ < 0.5 ? 2.5 : (mod_ < 1.5 ? 5.0 : 2.1);
          vec2 uv_ = vec2(dot(vFW, td_) / cw_, vFW.y / 3.3);
          vec2 cell_ = floor(uv_); vec2 f_ = fract(uv_);
          float ground_ = step(1.0, uv_.y);                       // ground floor stays solid (shopfront band)
          vec2 xr_ = mod_ < 0.5 ? vec2(0.16, 0.84) : (mod_ < 1.5 ? vec2(0.02, 0.98) : vec2(0.2, 0.8));
          vec2 yr_ = mod_ < 0.5 ? vec2(0.2, 0.8) : (mod_ < 1.5 ? vec2(0.3, 0.72) : vec2(0.12, 0.9));
          win_ = step(xr_.x, f_.x) * step(f_.x, xr_.y) * step(yr_.x, f_.y) * step(f_.y, yr_.y) * ground_ * side_;
          float id_ = hash21(cell_ + floor(base_.rg * 40.));
          float cluster_ = hash21(floor(vec2(dot(vFW, td_) / 11.0, vFW.y / 13.0)) + 7.0);   // warm windows come in clusters, not uniformly
          // distance anti-aliasing: when a window cell shrinks below ~2 px, fade to its average coverage instead of shimmering
          float aa_ = smoothstep(0.22, 0.6, max(fwidth(uv_.x), fwidth(uv_.y)));
          float cov_ = (xr_.y - xr_.x) * (yr_.y - yr_.x) * ground_ * side_;
          win_ = mix(win_, cov_, aa_);
          lit_ = step(0.62, id_) * step(0.5, cluster_) * win_ * (1.0 - aa_);
          vec3 glass_ = mix(vec3(0.15, 0.22, 0.32), uSky * 0.85, smoothstep(4.0, 90.0, vFW.y) * 0.55);
          vec3 view_ = normalize(vFW-cameraPosition);
          vec3 ray_ = reflect(view_,fn_);
          float angle_ = atan(ray_.z,ray_.x)*8.;
          float mirrored_ = smoothstep(.05,.2,ray_.y + vFW.y*.024 - .32*hash21(vec2(floor(angle_),12.)));
          glass_ = glass_ * (.31 + .25*id_) + uSky * (.035 + .36*mirrored_);
          glass_ += pow(1. - abs(dot(view_,fn_)),4.) * .16 * uSky;
          // window depth: reveal shadow under the lintel and along the jamb, a mullion, and a lit sill; all fade with the same AA factor
          vec2 wl_ = (f_ - vec2(xr_.x, yr_.x)) / vec2(xr_.y - xr_.x, yr_.y - yr_.x);
          float reveal_ = (1.0 - smoothstep(0.0, 0.22, 1.0 - wl_.y)) * 0.42 + (1.0 - smoothstep(0.0, 0.14, wl_.x)) * 0.22;
          float mull_ = mod_ < 1.5 ? 1.0 - smoothstep(0.012, 0.035, abs(wl_.x - 0.5)) : 0.0;
          float sill_ = 1.0 - smoothstep(0.0, 0.07, wl_.y);
          float deep_ = 1.0 - aa_;
          glass_ *= 1.0 - deep_ * (reveal_ * 0.8 + mull_ * 0.55);
          glass_ += deep_ * sill_ * 0.06;
          // concrete: slab seams, mottling, rain streaks below sills (non-glass area only)
          float cd_ = 1.0 - smoothstep(0.3, 1.2, max(fwidth(vFW.x), max(fwidth(vFW.y), fwidth(vFW.z))));
          float mott_ = vnoise21(vec2(dot(vFW, td_) * 1.9, vFW.y * 1.9)) - 0.5;
          float streak_ = vnoise21(vec2(dot(vFW, td_) * 3.1, vFW.y * 0.14));
          float seam_ = (1.0 - smoothstep(0.0, 0.025, f_.y)) * 0.1;
          diffuseColor.rgb *= (1.0 + (mott_ * 0.14 + (hash21(floor(vec2(dot(vFW, td_), vFW.y) * 24.0)) - 0.5) * 0.06) * cd_ - seam_ * cd_ - 0.13 * streak_ * smoothstep(0.35, 0.8, streak_) * (1.0 - win_)) ;
          diffuseColor.rgb = mix(diffuseColor.rgb, glass_, win_ * 0.93);
          if (uv_.y < 1.0) {                                       // ground-floor shopfronts: glazing + awning + door, so low-rise blocks aren't plain boxes
            float us_ = dot(vFW, td_) / 3.2; float sx_ = fract(us_); float sy_ = uv_.y; vec2 sc_ = vec2(floor(us_), 0.0);
            float sh_ = hash21(sc_ + floor(vFW.xz * 0.21));
            float saa_ = smoothstep(0.25, 0.7, fwidth(us_));
            float glaze_ = step(0.08, sx_) * step(sx_, 0.92) * step(0.1, sy_) * step(sy_, 0.6);
            float door_ = step(0.55, sh_) * step(0.38, sx_) * step(sx_, 0.62) * step(sy_, 0.6);
            float awn_ = step(0.64, sy_) * step(sy_, 0.84) * step(0.3, hash21(sc_ + 3.1));   // ~30 % of shopfronts have no awning
            float stripe_ = step(0.5, fract(us_ * (2.0 + floor(sh_ * 3.0))));
            vec3 awc_ = sh_ < 0.25 ? vec3(0.27, 0.08, 0.05) : (sh_ < 0.5 ? vec3(0.04, 0.12, 0.11) : (sh_ < 0.75 ? vec3(0.51, 0.35, 0.15) : vec3(0.09, 0.12, 0.14)));
            vec3 shop_ = diffuseColor.rgb;
            shop_ = mix(shop_, vec3(0.13, 0.17, 0.21), glaze_ * 0.9);
            shop_ = mix(shop_, vec3(0.2, 0.14, 0.1), door_);
            shop_ = mix(shop_, mix(awc_, awc_ * 1.09 + 0.016, stripe_), awn_);
            diffuseColor.rgb = mix(shop_, diffuseColor.rgb * 0.92, saa_);
          }
          diffuseColor.rgb *= 0.97 - 0.05 * f_.y * (1.0 - win_);   // subtle floor-slab shading
          diffuseColor.rgb *= 1.0 - 0.14 * step(0.45, fn_.x) * step(0.5, hash21(vec2(base_.g * 77.0, 3.0)));   // some buildings get a darker corner face
        } else {
          diffuseColor.rgb *= 0.9;                                  // roofs a touch darker
        }
        diffuseColor.rgb *= mix(0.8, 1.0, smoothstep(0.0, 7.0, vFW.y)); // soft ground occlusion`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance += vec3(1.0, 0.76, 0.42) * lit_ * uNight * 1.1;`)
  }
  return m
}

let shared: THREE.MeshStandardMaterial | null = null
export const facadeMaterial = () => (shared ??= makeFacadeMaterial())

/** Plain stylised material cache (flat shaded, narrow palette) for props. */
const cache = new Map<string, THREE.MeshStandardMaterial>()
export function mat(color: string, o: { emissive?: string; ei?: number; rough?: number; metal?: number; polygon?: boolean } = {}) {
  const k = `${o.polygon ? 'p' : ''}${color}|${o.emissive ?? ''}|${o.ei ?? ''}|${o.rough ?? ''}|${o.metal ?? ''}`
  let m = cache.get(k)
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color, flatShading: true, roughness: o.rough ?? 0.85, metalness: o.metal ?? 0.02, ...(o.polygon ? { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 } : {}), ...(o.emissive ? { emissive: o.emissive, emissiveIntensity: o.ei ?? 0.8 } : {}) })
    cache.set(k, m)
  }
  return m
}

/** The single sun used by the whole journey (late-afternoon, ahead-left). Same direction everywhere = consistent light & shadows. */
export const SUN_DIR = new THREE.Vector3(-0.64, 0.41, -0.72).normalize()
export const SUN_COLOR = new THREE.Color('#ffd9a8')

/** Ground material shared by every ground piece; colour is blended per chapter by Rig. */
/** Lawn colour variation in world xz (\`site\`): needs vnoise21/hash21 and writes \`vec3 lawn\` from diffuseColor. */
const LAWN_GLSL = /* glsl */ `
    float patchN = vnoise21(site*.035)*.6 + vnoise21(site*.13+5.)*.4, clump = vnoise21(site*.6+17.);
    float blade = (hash21(floor(site*38.))-.5)*(1.-smoothstep(.02,.08,length(fwidth(site))));
    vec3 lawn = diffuseColor.rgb*(.8+.32*clump+.2*blade);
    lawn = mix(lawn, lawn*vec3(1.12,1.04,.78), smoothstep(.5,.8,patchN)*.8); // sun-dried patches
    lawn = mix(lawn, lawn*vec3(.82,.92,.8), smoothstep(.45,.15,patchN)*.7);     // darker, lusher hollows
`

/** Grass surface: base colour plus the same patch / clump / blade variation as the open ground. */
export function lawnMaterial(color: string) {
  const m = new THREE.MeshStandardMaterial({ color, roughness: 1 })
  m.customProgramCacheKey = () => 'lawn'
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = 'varying vec2 site;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nsite = (modelMatrix * vec4(position,1.)).xz;')
    sh.fragmentShader = 'varying vec2 site;\n' + GLSL_HASH + sh.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\n' + LAWN_GLSL + 'diffuseColor.rgb = lawn;')
  }
  return m
}

/** Weathered concrete (works on instanced boxes): world-space mottling, vertical rain streaks, darker grimy base. */
export function concreteMaterial(rough = 0.9) {
  const m = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: rough })
  m.customProgramCacheKey = () => 'concrete'
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = 'varying vec3 cw;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      vec4 cwp = vec4(transformed, 1.);
      #ifdef USE_INSTANCING
        cwp = instanceMatrix * cwp;
      #endif
      cw = (modelMatrix * cwp).xyz;`)
    sh.fragmentShader = 'varying vec3 cw;\n' + GLSL_HASH + sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
      vec2 q = vec2(cw.x + cw.z, cw.y);
      float mott = vnoise21(q*.9)*.6 + vnoise21(q*3.1+7.)*.4;
      float streak = vnoise21(vec2(q.x*2.2, q.y*.25 + 3.));
      diffuseColor.rgb *= .9 + .12*mott - .1*smoothstep(.55,.9,streak);`)
  }
  return m
}

export const groundMaterial = new THREE.MeshStandardMaterial({ color: '#b4c48a', roughness: 1, depthWrite: false })

/** Physical metres along the road, independent of tessellation or track compression. */
export function pavement(walk = false) {
  const material = new THREE.MeshStandardMaterial({
    color: walk ? '#bcb9b1' : '#48494b', roughness: walk ? .94 : .76, side: THREE.DoubleSide,
  })
  material.customProgramCacheKey = () => walk ? 'pavers' : 'bitumen'
  material.onBeforeCompile = sh => {
    sh.uniforms.uSky = facadeUniforms.uSky
    sh.vertexShader = 'varying vec3 roadPos; varying vec2 streetUV;\n' + sh.vertexShader.replace('#include <uv_vertex>', '#include <uv_vertex>\nroadPos = position; streetUV = uv;')
    sh.fragmentShader = 'uniform vec3 uSky; varying vec3 roadPos; varying vec2 streetUV;\n' + GLSL_HASH + sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
      vec2 st = streetUV;
      vec2 fw = fwidth(st);
      float grain = (hash21(floor(st * 57.)) - .5) * (1. - smoothstep(.012, .045, max(fw.x, fw.y)));
      grain += .61 * (hash21(floor(st*21.)) - .5) * (1. - smoothstep(.04,.15,max(fw.x,fw.y)));
      grain += .25 * (hash21(floor(st*9.)) - .5) * (1. - smoothstep(.1,.39,max(fw.x,fw.y)));
      ${walk ? `
      vec2 tile = st / vec2(.6, .9);
      tile.y += .5 * mod(floor(tile.x), 2.);
      vec2 joint = abs(fract(tile + .5) - .5) * vec2(.6, .9);
      vec2 gap = smoothstep(vec2(.003), .007 + fw, joint);
      diffuseColor.rgb *= (.9 + .15 * hash21(floor(tile)) + grain * .19) * (.76 + .24 * gap.x * gap.y);
      ` : `
      float rut = abs(abs(abs(st.x) - 1.9) - .82);
      float polish = 1. - smoothstep(.06, .45, rut);
      vec2 q = st * vec2(3.3, .71);
      vec2 i = floor(q), f = smoothstep(vec2(0.), vec2(1.), fract(q));
      float wear = mix(mix(hash21(i),hash21(i+vec2(1,0)),f.x),mix(hash21(i+vec2(0,1)),hash21(i+1.),f.x),f.y);
      diffuseColor.rgb *= .97 + .085 * wear + grain * .43 - .11 * polish - .25 * smoothstep(3.57, 4., abs(st.x));
      // aggregate: pale chips + dark binder pits (fades out when sub-pixel, so no shimmer at distance)
      float rdFine = 1. - smoothstep(.015, .07, max(fw.x, fw.y));
      float rdA = hash21(floor(st * 190.)), rdB = hash21(floor(st * 95. + 17.));
      float rdSpeck = (step(.86, rdA) - .8 * step(rdA, .1) + .6 * (rdB - .5)) * rdFine;
      diffuseColor.rgb *= 1. + .17 * rdSpeck;
      // tyre rubber: long streaks in the wheel paths, oil drip along the lane centre
      float rdStreak = vnoise21(vec2(st.x * 26., st.y * .3));
      float rdOil = (1. - smoothstep(0., .3, abs(abs(st.x) - 1.9))) * smoothstep(.6, .85, vnoise21(st * vec2(1.6, .35) + 4.));
      diffuseColor.rgb *= 1. - .16 * polish * rdStreak - 0. * rdOil;
      // sparse hairline cracks: iso-line of warped noise, masked to patches
      vec2 rdW = st + (vec2(vnoise21(st * 2.7), vnoise21(st * 2.7 + 9.)) - .5) * .9;
      float rdCrack = (1. - smoothstep(0., .012 + min(max(fw.x, fw.y), .03) * 1.5, abs(vnoise21(rdW * 1.4) - .5))) * smoothstep(.55, .75, vnoise21(st * .35 + 3.));
      diffuseColor.rgb *= 1. - 0. * rdCrack; // owner 12/24: no dark crack lines on the road
      `}
      ${walk ? 'diffuseColor.rgb *= 1. + .12 * (hash21(floor(st * 140.)) - .5) * (1. - smoothstep(.015, .07, max(fw.x, fw.y)));' : ''}
    `)
    if (!walk) sh.fragmentShader = sh.fragmentShader
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        // Broken sky reflection in damp aggregate. The broad solar lobe uses the
        // renderer's shadowed direct light, so it disappears under canopies.
        vec3 roadView = normalize(roadPos - cameraPosition);
        float wet = smoothstep(.28,.92,wear + grain*.34);
        float grazing = pow(clamp(1. - abs(roadView.y),0.,1.),3.);
        float reflectedSky = .038 + .025*wet;
        totalEmissiveRadiance += uSky * grazing * reflectedSky;
      `)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor -= .09 * polish + .16 * wear + .08 * grain + .083;\nroughnessFactor = clamp(roughnessFactor + .08 + .1 * rdSpeck, .3, 1.);')
  }
  return material
}

/** A continuous reflective curtain wall. Local metres keep windows aligned on bends.
 * The reflected skyline is procedural, so no render targets or extra scene passes. */
export function curtainWall() {
  const m = new THREE.MeshStandardMaterial({ roughness: .38, metalness: .2 })
  m.customProgramCacheKey = () => 'seoul-curtain'
  m.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, facadeUniforms)
    const vary = 'varying vec3 wallP, wallN; varying vec2 bay;\n'
    sh.vertexShader = vary + sh.vertexShader.replace('#include <worldpos_vertex>', `#include <worldpos_vertex>
      mat4 wm = modelMatrix * instanceMatrix;
      wallP = (wm * vec4(position,1.)).xyz;
      wallN = normalize(mat3(wm) * normal);
      bay = vec2(abs(normal.x) > .5 ? position.z * length(wm[2].xyz) : position.x * length(wm[0].xyz), wallP.y);`)
    sh.fragmentShader = vary + GLSL_HASH + 'uniform vec3 uSky; uniform float uNight;\n' + sh.fragmentShader
      .replace('#include <color_fragment>', `#include <color_fragment>
      vec3 tint = diffuseColor.rgb;
      float stone = step(tint.b, tint.r);
      vec2 unit = bay / vec2(mix(1.62, 2.4, stone), 3.6);
      vec2 widthAA = max(fwidth(unit), vec2(.0001));
      vec2 seams = abs(fract(unit + .5) - .5);
      vec2 border = mix(vec2(.016,.055), vec2(.13,.16), stone);
      vec2 pane = smoothstep(border - .5 * widthAA, border + .5 * widthAA, seams);
      float farFade = smoothstep(.18,.75,max(widthAA.x,widthAA.y));
      float glass = mix(pane.x * pane.y, mix(.85,.51,stone), farFade) * (1. - abs(wallN.y));
      vec2 room = floor(unit);
      float blinds = hash21(room + floor(tint.rg * 64.));
      vec3 gaze = normalize(wallP - cameraPosition);
      vec3 ray = reflect(gaze, wallN);
      float fresnel = pow(1. - clamp(dot(-gaze,wallN),0.,1.), 4.);
      float skyline = atan(ray.z,ray.x) * 7. + wallP.z * .027;
      float roof = .09 + .43 * hash21(vec2(floor(skyline), 11.));
      float skyMask = smoothstep(roof-.025, roof+.025, ray.y + wallP.y * .012);
      vec3 skyGlass = mix(vec3(.065,.093,.12), mix(uSky, vec3(.28,.51,.74),.57) * .68, skyMask);
      vec2 reflected = vec2(skyline * 4., (ray.y + wallP.y*.012)*17.);
      vec2 reflectedPane = smoothstep(vec2(.025),vec2(.11),abs(fract(reflected)-.5));
      skyGlass *= .76 + .24 * reflectedPane.x * reflectedPane.y;
      skyGlass *= .77 + .38 * blinds;
      vec2 interior = fract(unit + vec2(ray.x+ray.z,ray.y)*.24);
      float interiorEdge = smoothstep(.015,.055,min(interior.x,1.-interior.x));
      float lamp = smoothstep(.84,.86,interior.y)*(1.-smoothstep(.885,.91,interior.y))*step(.18,interior.x)*step(interior.x,.82);
      float shade = smoothstep(.69+.26*blinds,.73+.26*blinds,interior.y);
      vec3 inside = mix(vec3(.045,.051,.07),vec3(.56,.30,.12),step(.48,blinds));
      inside *= interiorEdge * (.22 + .37 * interior.y + 1.62*lamp) + .08;
      inside = mix(inside,vec3(.17,.16,.13),shade*.76);
      float spec = pow(max(0.,dot(ray,normalize(vec3(-.64,.41,-.72)))), 36.);
      float lightOn = step(.76,blinds) * step(.4,hash21(floor(room / vec2(4.,2.)))) * (1. - farFade);
      vec3 shine = skyGlass * (.34 + fresnel * .52) + vec3(1.,.67,.37) * spec;
      shine += vec3(1.,.68,.35) * lightOn * (.06 + .33*uNight);
      shine += inside * mix(.82,.32,smoothstep(3.,9.,wallP.y)) * (1. - farFade);
      shine *= .78 + .22*smoothstep(.02,.23,seams.y);
      diffuseColor.rgb = mix(tint, tint * (.21 + .18 * blinds), glass);
      diffuseColor.rgb *= mix(.54,1.,smoothstep(.0,11.,wallP.y));`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      totalEmissiveRadiance += shine * glass;`)
  }
  return m
}

// Continue the sidewalk across entrance aprons and the gaps between towers.
groundMaterial.onBeforeCompile = sh => {
  sh.vertexShader = 'varying vec2 site;\n' + sh.vertexShader.replace('#include <begin_vertex>',
    '#include <begin_vertex>\nsite = (modelMatrix * vec4(position,1.)).xz;')
  sh.fragmentShader = 'varying vec2 site;\n' + GLSL_HASH + sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
    vec2 cell = site/vec2(.72,1.1);
    vec2 aa = fwidth(cell);
    vec2 seam = abs(fract(cell+.5)-.5);
    vec2 slab = smoothstep(vec2(.005),.014+aa,seam);
    float paved = smoothstep(114.,134.,-site.y)*(1.-smoothstep(245.,264.,-site.y));
    float grain = hash21(floor(site * 22.)) - .5;
    float block = hash21(floor(cell));
    vec3 stone = vec3(.26,.25,.238)*(.83+.15*block+.11*grain)*(.72+.28*slab.x*slab.y);
    // lawn: large dry/lush patches, mid clumps and blade grain (grain fades with distance to avoid shimmer)
    ${LAWN_GLSL}
    diffuseColor.rgb = mix(lawn,stone,paved);`)
}
