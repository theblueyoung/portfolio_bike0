import { journey } from '../../store/journey'
import { LENGTH, baseProgress } from '../path'
import { WHEEL_RADIUS } from '../../config/models'

/** Distance travelled (scene units) — wheels and pedals derive from it, so reverse spins backwards. */
export const travelled = () => journey.current * LENGTH
export const wheelAngle = () => -travelled() / WHEEL_RADIUS

/** crank radians per scene unit: at the top speed (~40 u/s) ≈ one crank turn per second (wheels keep their own, geometric rate) */
export const CRANK_PER_UNIT = 0.15

// ---------- stopped stance ("one foot down, leaning, waiting")
/** tunables (LEAN is provisional until Local confirms the final value) */
export const STANCE = {
  LEAN: (10 * Math.PI) / 180, // rider root rotation.z (+ = leans to the rider's left, about the ground contact)
  CRANK_REST: Math.PI / 4,    // crank angle while stopped (right pedal forward/up)
  ENTER_V: 0.03,              // |v| < 3 % of vmax …
  ENTER_AFTER: 0.25,          // … for 0.25 s enters the stance
  EXIT_V: 0.05,               // |v| > 5 % of vmax (or any input) leaves it
  BLEND_IN: 0.6, BLEND_OUT: 0.3,
}
const st = { rest: 0, hold: 0, resting: false, crankOffset: 0 }
/** 0 = riding … 1 = fully in the stopped stance (blend weight for the `Stop` clip and the lean) */
export const restBlend = () => { const x = st.rest; return x * x * (3 - 2 * x) } // smoothstep
export const lean = () => STANCE.LEAN * restBlend()
const wrapPi = (a: number) => a - Math.PI * 2 * Math.round(a / (Math.PI * 2))


export const crankAngle = () => -baseProgress(journey.current) * LENGTH * CRANK_PER_UNIT + st.crankOffset // base-pace distance: the crank rate stays calm in the fast (empty) stretches

/** Call once per frame after journey.current/velocity are updated. `active` is false on the intro shot. */
export function stepStance(dt: number, vmax: number, active: boolean, reduced: boolean) {
  const speed = Math.abs(journey.velocity) / vmax
  const input = Math.abs(journey.impulse) > 1e-5 || journey.fast || Math.abs(journey.target - journey.current) > 1e-5
  if (!active) { st.resting = false; st.hold = 0; st.rest = 0; return }
  if (st.resting) { if (input || speed > STANCE.EXIT_V) { st.resting = false; st.hold = 0 } }
  else if (!input && speed < STANCE.ENTER_V) { st.hold += dt; if (st.hold >= STANCE.ENTER_AFTER) st.resting = true }
  else st.hold = 0
  const goal = st.resting ? 1 : 0
  if (reduced) st.rest = goal
  else {
    const rate = dt / (goal > st.rest ? STANCE.BLEND_IN : STANCE.BLEND_OUT)
    st.rest = goal > st.rest ? Math.min(goal, st.rest + rate) : Math.max(goal, st.rest - rate)
  }
  if (st.resting) { // glide the visible crank to the rest angle along the shortest way; leaving keeps the offset, so restart is continuous
    const err = wrapPi(STANCE.CRANK_REST - crankAngle())
    const step = err * (1 - Math.exp(-6 * dt)), cap = 5 * dt // never faster than a brisk pedalling rate (≈ top-speed crank rate is 6 rad/s)
    st.crankOffset += reduced ? err : Math.max(-cap, Math.min(cap, step))
  }
}

if (typeof window !== 'undefined' && location.search.includes('debug')) (window as unknown as Record<string, unknown>).__stance = () => ({ ...st, crank: crankAngle(), lean: lean() })
