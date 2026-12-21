import * as THREE from 'three'
import { TIER } from '../config/quality'

/**
 * Filmic grade folded into tone mapping (THREE.CustomToneMapping): ACES, then a light grade. Runs inside every
 * material's fragment shader, so it adds no render pass (the vignette is a CSS overlay: styles.css .stage::after).
 * A composer chain measured +17 ms (MSAA target + grade), +31 ms with bloom, +78 ms with GTAO at retina size on an
 * M3, all over budget. Must run before any material compiles.
 *
 * The variant is picked once at module load (static GLSL, no uniforms, no per-frame work):
 *  - cinema (high tier, default): softer S-curve that spares the toe, neutral shadow lift so dark windows /
 *    shade keep detail without a coloured black, gentle desaturation of very saturated red-orange (brick) and
 *    deep violet only (skin and midtones fall below the saturation gate), split tone faded out near black, and a
 *    soft white shoulder.
 *  - legacy (low tier or ?cinema=0): the previous grade, byte-for-byte.
 *  - ?grade=0: plain ACES (Scene.tsx picks ACESFilmicToneMapping; this hook is then unused).
 */
const HOOK = 'vec3 CustomToneMapping( vec3 color ) { return color; }'
const MARKER = '/* astra-grade */'

const LEGACY_GRADE = `vec3 CustomToneMapping( vec3 color ) { ${MARKER}
    vec3 c = ACESFilmicToneMapping( color );
    float l = dot( c, vec3( 0.2126, 0.7152, 0.0722 ) );
    c = mix( c, c * c * ( 3.0 - 2.0 * c ), 0.16 );
    c += mix( vec3( -0.010, -0.003, 0.014 ), vec3( 0.016, 0.007, -0.010 ), smoothstep( 0.15, 0.85, l ) );
    return clamp( c, 0.0, 1.0 );
  }`

const CINEMA_GRADE = `vec3 CustomToneMapping( vec3 color ) { ${MARKER}
    vec3 c = ACESFilmicToneMapping( color );
    const vec3 W = vec3( 0.2126, 0.7152, 0.0722 );
    float l = dot( c, W );
    // soft S-curve for mids/highs only, so it no longer squeezes the toe (3c^2 near black)
    c = mix( c, c * c * ( 3.0 - 2.0 * c ), 0.10 * smoothstep( 0.04, 0.30, l ) );
    // neutral toe lift: small gain + tiny equal offset in deep shadow, fades out by l ~ 0.1
    float toe = 1.0 - smoothstep( 0.0, 0.10, l );
    c = c * ( 1.0 + 0.20 * toe ) + vec3( 0.0028 * toe );
    // selective desaturation: very saturated red-orange and deep violet only (skin / midtones below the gate)
    float mx = max( c.r, max( c.g, c.b ) );
    float mn = min( c.r, min( c.g, c.b ) );
    float ch = mx - mn;
    vec3 n = ( c - mn ) / max( ch, 1e-5 );
    float sat = ch / max( mx, 1e-5 );
    float gate = smoothstep( 0.66, 0.92, sat ) * smoothstep( 0.004, 0.03, mx );
    float redOrange = smoothstep( 0.9, 1.0, n.r ) * ( 1.0 - smoothstep( 0.45, 0.75, n.g ) ) * ( 1.0 - smoothstep( 0.0, 0.25, n.b ) );
    float violet = smoothstep( 0.85, 1.0, n.b ) * smoothstep( 0.25, 0.55, n.r ) * ( 1.0 - smoothstep( 0.0, 0.25, n.g ) );
    l = dot( c, W );
    c = mix( c, vec3( l ), gate * ( 0.13 * redOrange + 0.16 * violet ) );
    // split tone (warm highs / cool shadows), lighter than legacy and faded to neutral at black
    c += mix( vec3( -0.005, -0.0015, 0.007 ), vec3( 0.012, 0.005, -0.007 ), smoothstep( 0.15, 0.85, l ) ) * smoothstep( 0.0, 0.06, l );
    // soft white shoulder: per channel above 0.8, 1.0 -> ~0.93 (keeps cloud / sky / window detail)
    vec3 h = max( c - 0.8, 0.0 );
    c = min( c, vec3( 0.8 ) ) + 0.2 * ( 1.0 - exp( -h / 0.2 ) );
    return clamp( c, 0.0, 1.0 );
  }`

function cinemaGrade() {
  if (TIER !== 'high') return false
  try {
    return new URLSearchParams(location.search).get('cinema') !== '0'
  } catch {
    return false
  }
}

export const CINEMA_GRADED = cinemaGrade()

// Guard: only replace if three's stock hook is present and not already patched (HMR / double import).
const chunk = THREE.ShaderChunk.tonemapping_pars_fragment
if (chunk.includes(MARKER)) {
  // already patched by an earlier module instance; leave as is
} else if (chunk.includes(HOOK)) {
  THREE.ShaderChunk.tonemapping_pars_fragment = chunk.replace(HOOK, CINEMA_GRADED ? CINEMA_GRADE : LEGACY_GRADE)
}
if (!THREE.ShaderChunk.tonemapping_pars_fragment.includes(MARKER)) console.warn('[grade] CustomToneMapping hook not found; ACES only')

export const GRADED = new URLSearchParams(location.search).get('grade') !== '0'
