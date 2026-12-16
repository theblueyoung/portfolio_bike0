import type { LifesavingOptions } from './lifesaving'

/**
 * Placement example for a Sydney surf beach (local coordinates, metres). The pavilion stands on a terrace at promenade
 * level (y = PROM_H); the promenade's sea wall drops to the sand (y = 0) with stairs; the sand runs to the water line
 * at z = WATER_Z. The patrolled swimming area is between the flags; the tower sits behind them, facing the sea (+Z).
 * Pure data so it can be validated in Node (scripts/test-lifesaving.mts) and reused by the React example.
 */
export const WATER_Z = 70
export const PROM_H = 1.6
export const BEACH_EXAMPLE = {
  terrace: { from: -14, to: 10, width: 160 },                               // y = PROM_H, under the pavilion
  pavilion: { position: [0, PROM_H, 0] as [number, number, number], rotationY: 0, length: 60, depth: 14 },
  promenade: { from: [-75, 13] as [number, number], to: [75, 13] as [number, number], width: 6, height: PROM_H, stairs: [0.32, 0.68] },
  lifesaving: {
    flags: [[-22, WATER_Z - 6], [22, WATER_Z - 6]],
    tower: { x: 0, z: WATER_Z - 26, yaw: 0 },
    windDir: [1, -0.35],
  } satisfies LifesavingOptions,
  sand: { from: 13, to: WATER_Z + 4, width: 160 },
}
