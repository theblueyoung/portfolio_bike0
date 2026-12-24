import * as THREE from 'three'

/**
 * Map legacy scene anchors to metres on a shorter road. The entire river deck is translated rigidly.
 * Bridge north end (legacy -502 → -428) … Gwanghwamun centre (legacy -1190): 162 m → 81 m (every interior segment halved),
 * everything past the gate is translated rigidly by +81 m, so all zMap / tAtZ users stay consistent.
 */
const anchors = [[0,0],[130,130],[150,136],[320,246],[502,428],[760,436.5],[1130,478],[1190,509],[1290,540],[1385,629],[1480,667],[1640,753.5]]
export function zMap(z: number) {
  for (let i = 1; i < anchors.length; i++) {
    const [a, x] = anchors[i - 1], [b, y] = anchors[i]
    if (-z <= b) return -x + (z+a) * (y-x) / (b-a)
  }
  return z + 886.5
}
const pts = [
  // owner 12/18: the built-up stretch (start street + Gangnam, old points [0,0],[0,-68],[8,-132],[4,-190],[-10,-256]) is cut - the ride starts in the Han riverside park
  // (corrected: only the stretch before Gangnam Station is cut; the ride starts 30 m before the station, Gangnam itself is kept)
  [0,0],[0,-68],[8,-132],[4,-190],[-10,-256],[-10,-295],[-10,-350],[-10,-404], // (start street restored 12/18 for a later, narrower edit)
  // bridge deck (-274..-428, x=-10) straight; one gentle 12 m S-shift (old double zig-zag removed) onto the Gwanghwamun axis (x=2),
  // which is dead straight from -494 through the gate (-509) and the pass end (-519); past it the old route is translated by +81 m.
  [-10,-428],[-4,-454],[2,-480],[2,-494],[2,-509],[2,-549],[8,-583],[2,-617],[-3,-654],[2,-691],[2,-724],[2,-753.5],
].map(([x,z]) => new THREE.Vector3(x,0,z))

export const curve = new THREE.CatmullRomCurve3(pts, false, 'catmullrom', 0.5)
export const LENGTH = curve.getLength()
/** reference length the input/speed constants were tuned on; scales speeds so world speed stays constant */
export const REF_LENGTH = 815
export const SPEED_SCALE = REF_LENGTH / LENGTH
export const UP = new THREE.Vector3(0, 1, 0)

export const pointAt = (t: number, out = new THREE.Vector3()) => curve.getPointAt(Math.min(1, Math.max(0, t)), out)
export const tangentAt = (t: number, out = new THREE.Vector3()) => curve.getTangentAt(Math.min(1, Math.max(0, t)), out).setY(0).normalize()
export const rightOf = (tan: THREE.Vector3, out = new THREE.Vector3()) => out.set(-tan.z, 0, tan.x)
export const yawOf = (tan: THREE.Vector3) => Math.atan2(-tan.x, -tan.z)

/** progress t where the path first reaches world depth z (z < 0) */
export function tAtWorldZ(z: number) {
  let lo = 0, hi = 1
  const p = new THREE.Vector3()
  for (let i = 0; i < 30; i++) { const mid = (lo + hi) / 2; pointAt(mid, p); if (p.z > z) lo = mid; else hi = mid }
  return (lo + hi) / 2
}
/** progress t where the path first reaches legacy depth z (z < 0) */
export const tAtZ = (oldZ: number) => tAtWorldZ(zMap(oldZ))

/** Gwanghwamun centre (world z). The bike auto-stops 10 m before it; the first-person pass ends 10 m past it (= film origin). */
/** Gangnam Station entrances (world z of the old arc length 146.25) */
export const T_STATION = tAtWorldZ(-145.7)
export const GATE_Z = zMap(-1190)
export const T_STOP = tAtWorldZ(GATE_Z + 10)
export const T_PASS = tAtWorldZ(GATE_Z - 10)

/** The bike stops here (final portfolio stop); the road continues beyond it into the fog. Same spot as the old 0.962 (legacy z ≈ -1585). */
export const T_END = tAtZ(-1585)
/** River crossing layout (world z). Water band between the two banks; deck spans a bit beyond each bank. */
export const RIVER = { zSouth: zMap(-372), zNorth: zMap(-478), x: -10 }

/** Seoul → Sydney cinematic window (world z), between the palace gate and the harbour. */
export const SYD = { z0: -1249, z1: -1310 } // starts just past the gallery stop (z -1248) so the skyline swap happens mid-flight
export const SYD_T = [tAtZ(SYD.z0), tAtZ(SYD.z1)] as const
/** 0..1 progress through the transition window (0 outside). */
export const sydP = (t: number) => Math.min(1, Math.max(0, (t - SYD_T[0]) / (SYD_T[1] - SYD_T[0])))

// ---------- ride pacing: shorter total input/time without moving or cutting any landmark
/** z ranges around landmarks / hero sections that are ridden at the slower base pace; everything else (empty stretches) is ridden faster. */
const KEEP_Z: [number, number][] = [[-5,-118],[-160,-320],[-335,-500],[-760,-940],[-1130,-1300],[-1350,-1430],[-1490,-1600]]
const MUL_KEEP = 1.15, MUL_GAP = 1.45, MUL_RAMP = 22
const KEEP_N = KEEP_Z.map(([a, b]) => [zMap(a), zMap(b)] as [number, number])
const keepDist = (z: number) => { let d = 1e9; for (const [a, b] of KEEP_N) d = Math.min(d, z <= a && z >= b ? 0 : Math.min(Math.abs(z - a), Math.abs(z - b))); return d }
const PACE_N = 2000
// owner 12/18: the stretch before the Gangnam sign takes half the scrolling, Gangnam to the river a third (the scenery is not moved)
const Z_GN = zMap(-150), Z_RV = zMap(-320), ss = (a: number, b: number, x: number) => { const k = Math.min(1, Math.max(0, (x - a) / (b - a))); return k * k * (3 - 2 * k) }
const bridgeMul = (z: number) => 1 + 0.5 * ss(RIVER.zSouth + 6, RIVER.zSouth - 6, z) * (1 - ss(RIVER.zNorth + 6, RIVER.zNorth - 6, z)) // owner 12/24: the bridge is crossed in two thirds of the time
const fastMul = (z: number) => bridgeMul(z) * (1 + ss(-4, -16, z) * (1 - ss(Z_RV + 6, Z_RV - 6, z)) + ss(Z_GN + 6, Z_GN - 6, z) * (1 - ss(Z_RV + 6, Z_RV - 6, z)))
const paceTab = (() => {
  const mul = new Float32Array(PACE_N + 1), inv = new Float32Array(PACE_N + 1), v = new THREE.Vector3()
  for (let i = 0; i <= PACE_N; i++) {
    pointAt(i / PACE_N, v); const k = Math.min(1, keepDist(v.z) / MUL_RAMP), sm = k * k * (3 - 2 * k)
    mul[i] = (MUL_KEEP + (MUL_GAP - MUL_KEEP) * sm) * fastMul(v.z)
    inv[i] = i === 0 ? 0 : inv[i - 1] + 0.5 * (1 / mul[i] + 1 / mul[i - 1]) / PACE_N
  }
  return { mul, inv }
})()
const paceAt = (tab: Float32Array, t: number) => { const f = Math.min(1, Math.max(0, t)) * PACE_N, i = Math.min(PACE_N - 1, Math.floor(f)); return tab[i] + (tab[i + 1] - tab[i]) * (f - i) }
/** how many times faster than the base pace the bike advances along the path at progress t (velocity/inertia stay in base units) */
export const speedMul = (t: number) => paceAt(paceTab.mul, t)
/** progress-equivalent distance at base pace (∫ dt / speedMul): pedals use it so the crank rate does not change with the pace */
export const baseProgress = (t: number) => paceAt(paceTab.inv, t)
