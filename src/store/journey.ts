import { create } from 'zustand'

/** Hot per-frame state lives in a plain object (no React re-render). Independent of i18n. */
/** current: position 0..1, velocity: progress/s (signed), impulse: pending velocity from input, target/fast: only for Skip Journey. */
export const journey = { target: 0, current: 0, fast: false, velocity: 0, impulse: 0 }
/** Sideways offset from the road centre (m, + = right of travel). Input sets `target` / `key`, Rig eases `lat` toward it. */
export const steer = { lat: 0, target: 0, key: 0 }
/** Half of the steerable band: the 8 m road minus a margin so the wheels stay on the asphalt. */
export const LAT_MAX = 2.6

interface UiState {
  started: boolean
  ready: boolean
  chapter: number
  reduced: boolean
  scrolled: boolean
  menuOpen: boolean
  setMenuOpen: (v: boolean) => void
  setStarted: (v: boolean) => void
  setReady: () => void
  warm: boolean // every chapter's shaders/buffers are on the GPU (scene/prewarm.ts): the loading screen waits for this
  setWarm: () => void
  setChapter: (i: number) => void
  setScrolled: () => void
  aboutSeen: boolean // About is shown once (owner 12/24); afterwards the menu entry and #about do nothing
  setAboutSeen: () => void
}

export const useUi = create<UiState>((set) => ({
  started: false,
  ready: false,
  chapter: 0,
  reduced: typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches,
  scrolled: false,
  menuOpen: false,
  setMenuOpen: (menuOpen) => set({ menuOpen }),
  setStarted: (started) => set({ started }),
  setReady: () => set({ ready: true }),
  warm: false,
  setWarm: () => set({ warm: true }),
  setChapter: (chapter) => set({ chapter }),
  setScrolled: () => set({ scrolled: true }),
  aboutSeen: false,
  setAboutSeen: () => set({ aboutSeen: true }),
}))

// follow the OS setting live (it can be toggled mid-session): consumers read useUi.getState().reduced per frame
if (typeof matchMedia !== 'undefined') {
  const mq = matchMedia('(prefers-reduced-motion: reduce)')
  mq.addEventListener?.('change', (e) => useUi.setState({ reduced: e.matches }))
}
