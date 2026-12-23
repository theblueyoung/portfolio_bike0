/** Device quality tier. Override with ?q=low|high. Used for DPR, shadows and density. */
export type Tier = 'low' | 'high'

function detect(): Tier {
  const q = new URLSearchParams(location.search).get('q')
  if (q === 'low' || q === 'high') return q
  const nav = navigator as Navigator & { deviceMemory?: number }
  const touch = matchMedia('(pointer: coarse)').matches
  const small = Math.min(screen.width, screen.height) < 700
  const weak = (nav.deviceMemory ?? 8) <= 4 || (navigator.hardwareConcurrency ?? 8) <= 4
  return touch || small || weak ? 'low' : 'high'
}

export const TIER: Tier = detect()
export const QUALITY = {
  dpr: (TIER === 'low' ? [1, 1] : [1, 1.15]) as [number, number], // owner: smoother on desktops
  shadowMap: TIER === 'low' ? 512 : 2048,
  shadowRange: TIER === 'low' ? 50 : 60, // half-width (m) of the sun shadow frustum that follows the bike
  shadowRadius: TIER === 'low' ? 1 : 2.5, // PCF softness
  sunIntensity: 2.7,
  hemiIntensity: TIER === 'low' ? 0.8 : 0.5, // high tier gets the rest of its ambient from the environment light
  rimIntensity: TIER === 'low' ? 0.5 : 0.85,
  envLight: TIER === 'high', // baked sky-dome reflections (no external HDR); off on mobile
  envIntensity: 0.4,
  antialias: TIER === 'high',
  shadows: true,
  fogFar: 700, // upper bound; each chapter sets its own fog distance (see data/chapters.ts)
}
