import { tAtZ } from '../scene/path'

export type Kind = 'city' | 'river' | 'hill' | 'palace' | 'harbor'
export interface Chapter {
  id: string
  /** world z (negative = forward) where the chapter begins; `start` (progress) is derived from it */
  z: number
  start: number
  kind: Kind
  sky: string // horizon colour (also the fog colour base)
  skyTop: string // zenith colour
  ground: string
  fog: string
  fogFar: number
  fogK?: number // FogExp2 density multiplier for this chapter (default 1): >1 hazier, <1 clearer
  palette: string[]
  crown: string
  /** building height range, spacing between buildings */
  h: [number, number]
  spacing: number
  cam: { dist: number; height: number; fov: number; look?: number }
}

type Def = Omit<Chapter, 'start'>
const defs: Def[] = [
  { id: 'roots', z: 0, kind: 'city', sky: '#f6d5b2', skyTop: '#86aedb', ground: '#b4c48a', fog: '#f1d8bc', fogFar: 230,
    palette: ['#e8dcc8', '#d8c3a5', '#ede3d0', '#cdb79a'], crown: '#6f9f63', h: [5, 11], spacing: 11,
    cam: { dist: 5.4, height: 2.7, fov: 52 } },
  { id: 'ambition', z: -150, kind: 'city', sky: '#f1cbaa', skyTop: '#7a9fd0', ground: '#a3aaa8', fog: '#e8cdb6', fogFar: 260, fogK: 0.85,
    palette: ['#8ea6c0', '#b9c6d4', '#6f87a3', '#dde4ec', '#a2b3c4'], crown: '#6a9a78', h: [16, 46], spacing: 9,
    cam: { dist: 6.2, height: 3.1, fov: 56, look: 2.4 } },
  { id: 'change', z: -335, kind: 'river', sky: '#ffc08c', skyTop: '#6b90c8', ground: '#97a37a', fog: '#f3c6a2', fogFar: 640,
    palette: ['#cfd8de'], crown: '#7fae78', h: [2, 4], spacing: 40,
    cam: { dist: 6.6, height: 3.2, fov: 58, look: 1.7 } },
  { id: 'perspective', z: -760, kind: 'hill', sky: '#f2d3b4', skyTop: '#86add8', ground: '#8db37a', fog: '#e9d6c0', fogFar: 700,
    palette: ['#9aa89a', '#c9c2a8'], crown: '#4f8a5b', h: [2, 5], spacing: 26,
    cam: { dist: 6.6, height: 2.6, fov: 62, look: 3.4 } },
  { id: 'identity', z: -1130, kind: 'palace', sky: '#f1cfae', skyTop: '#80a6d3', ground: '#c6b898', fog: '#ebd3b8', fogFar: 260, fogK: 0.85,
    palette: ['#b5524a', '#8b6b4a', '#d8c6a4'], crown: '#5f8f5a', h: [3, 6], spacing: 16,
    cam: { dist: 6.0, height: 2.4, fov: 54, look: 3.1 } },
  { id: 'beyond', z: -1290, kind: 'harbor', sky: '#c4e8f0', skyTop: '#5aaee0', ground: '#4fb3c7', fog: '#cdeaf0', fogFar: 320, fogK: 0.75,
    palette: ['#f4f4f0', '#dfe9ee'], crown: '#6fbf8a', h: [3, 8], spacing: 22,
    cam: { dist: 6.8, height: 3.3, fov: 58, look: 1.7 } },
  { id: 'mywork', z: -1480, kind: 'harbor', sky: '#d9eef4', skyTop: '#7fc0e6', ground: '#8cc9d6', fog: '#dcf0f5', fogFar: 300,
    palette: ['#f4f4f0'], crown: '#6fbf8a', h: [2, 4], spacing: 40,
    cam: { dist: 8.2, height: 6.5, fov: 52, look: -0.24 } }, // rider centre at ~65 % screen height
]
export const CHAPTERS: Chapter[] = defs.map((d) => ({ ...d, start: d.z === 0 ? 0 : tAtZ(d.z) }))

export function chapterIndexAt(t: number): number {
  let idx = 0
  for (let i = 0; i < CHAPTERS.length; i++) if (t >= CHAPTERS[i].start) idx = i
  return idx
}
