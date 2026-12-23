import { journey, useUi } from './journey'

/** Mouse position in -1..1 (x right, y up); hot per-frame state, read by the 3D scene. */
export const pointer = { x: 0, y: 0 }
if (typeof window !== 'undefined') window.addEventListener('pointermove', (e) => {
  if (e.pointerType !== 'mouse') return
  pointer.x = (e.clientX / innerWidth) * 2 - 1
  pointer.y = 1 - (e.clientY / innerHeight) * 2
}, { passive: true })

/** the character looks toward the mouse before the ride and on the About scene */
export const lookActive = () => !useUi.getState().reduced && (location.hash === '#about' || !useUi.getState().scrolled) && Math.abs(journey.velocity) < 0.004
