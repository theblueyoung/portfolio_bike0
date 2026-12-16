import * as THREE from 'three'
import { streetLayout, lightsData } from './street'
import { lotsAlong } from './houses.build'
import { plantsAlong, scatter } from './vegetation.build'

/**
 * Placement example: a suburban Sydney street assembled from the standalone kits (street markings + lights, houses,
 * street trees on the nature strip, garden planting). Pure data — shared by StreetExample.tsx and the node test.
 * Cross-section from the centre line: carriageway (layout.half) | nature strip | footpath | front garden | house.
 */
export const STREET_SECTION = { verge: 2.5, footpath: 1.5, garden: 4 }

export function streetExample() {
  const curve = new THREE.CatmullRomCurve3([new THREE.Vector3(0, 0, 0), new THREE.Vector3(30, 0, -110), new THREE.Vector3(0, 0, -240)])
  const street = { curve, crossings: [0.5] }
  const L = streetLayout(street)
  const { verge, footpath, garden } = STREET_SECTION
  const kerb = L.half, front = kerb + verge + footpath + garden
  const lots = [...lotsAlong(curve, { side: 1, setback: front, spacing: 13, seed: 3 }), ...lotsAlong(curve, { side: -1, setback: front, spacing: 13, seed: 4 })]
  const poles = lightsData(L).poles.map((m) => new THREE.Vector3().setFromMatrixPosition(m))
  const trees = plantsAlong(curve, { offset: kerb + verge / 2, spacing: 16, species: 'gum', seed: 5, avoid: poles.map((p) => ({ x: p.x, z: p.z, r: 4 })) })
  const gardens = scatter({ seed: 9, area: { x0: 40, x1: 70, z0: -200, z1: -40 }, counts: { gum: 6, shrub: 10 }, avoid: lots.map((l) => ({ x: l.x, z: l.z, r: 9 })) })
  return { curve, street, layout: L, kerb, front, lots, poles, trees, gardens, plants: [...trees, ...gardens] }
}
