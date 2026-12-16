/**
 * Animation time for everything that moves on its own (water, the intro camera sway). It only advances while frames are
 * drawn, by at most MAX_STEP per frame (the same clamp the Rig uses for riding), so coming back from a background tab
 * or the back/forward cache carries on where it left off instead of jumping by the time spent away.
 */
export const MAX_STEP = 0.05 // s
export const animClock = { t: 0 }
/** pure: next clock value for a frame that took `dt` seconds of wall time (negative / NaN → no advance) */
export const stepClock = (t: number, dt: number) => t + (dt > 0 ? Math.min(dt, MAX_STEP) : 0)
