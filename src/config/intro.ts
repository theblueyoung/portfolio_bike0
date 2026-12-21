/**
 * Opening shot: camera starts in FRONT of the character at ~45° (face visible), then orbits around to the rear-follow position
 * while the ride camera takes over (tweened by GSAP in Rig.tsx). Tune here; no other code changes needed.
 */
export const INTRO = {
  frontAngleDeg: 45, // 0 = straight in front of the bike, 90 = side, 180 = directly behind
  side: 1 as 1 | -1, // 1 = camera on the rider's right, -1 = left
  dist: 3.3, // horizontal distance from the bike centre
  height: 1.55, // camera height
  lookAhead: 0.15, // look-at offset along travel direction
  lookY: 1.42, // look-at height (head level)
  fov: 36,
  shiftX: 0.17, // fraction of visible width the subject is pushed toward the right (wide screens)
  portraitDistScale: 1.7, // phones: step back so the copy at the bottom does not cover the face
  portraitLift: 0.12, // fraction of visible height the subject is lifted
  duration: 3.2, // seconds for the orbit into the rear-follow camera
  drift: 0.05, // rad, slow idle sway while waiting on the intro screen
}
