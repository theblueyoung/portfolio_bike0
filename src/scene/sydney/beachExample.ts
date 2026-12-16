import type { LifesavingOptions } from './lifesaving'

/**
 * Placement example for a Sydney surf beach (local coordinates, metres): pavilion on the promenade, sand towards +Z,
 * water line at z = WATER_Z. The patrolled swimming area is between the flags; the tower sits behind them, facing the sea.
 * Pure data so it can be validated in Node (scripts/test-lifesaving.mts) and reused by the React example.
 */
export const WATER_Z = 70
export const BEACH_EXAMPLE = {
  pavilion: { position: [0, 0, 0] as [number, number, number], rotationY: 0, length: 60, depth: 14 },
  lifesaving: {
    flags: [[-22, WATER_Z - 6], [22, WATER_Z - 6]],
    tower: { x: 0, z: WATER_Z - 26, yaw: 0 },
    windDir: [1, -0.35],
  } satisfies LifesavingOptions,
  sand: { from: 9, to: WATER_Z + 4, width: 160 },
}
