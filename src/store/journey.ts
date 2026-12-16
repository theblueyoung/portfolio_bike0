import { create } from 'zustand'

/** Hot per-frame state lives in a plain object (no React re-render). Independent of i18n. */
/** current: position 0..1, velocity: progress/s (signed), impulse: pending velocity from input, target/fast: only for Skip Journey. */
export const journey = { target: 0, current: 0, fast: false, velocity: 0, impulse: 0 }

interface UiState {
  started: boolean
  ready: boolean
  warm: boolean // every chapter's shaders/buffers are on the GPU (scene/prewarm.ts): the loading screen waits for this
  chapter: number
  reduced: boolean
  scrolled: boolean
  menuOpen: boolean
  setMenuOpen: (v: boolean) => void
  setStarted: (v: boolean) => void
  setReady: () => void
  setWarm: () => void
  setChapter: (i: number) => void
  setScrolled: () => void
}

export const useUi = create<UiState>((set) => ({
  started: false,
  ready: false,
  warm: false,
  chapter: 0,
  reduced: typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches,
  scrolled: false,
  menuOpen: false,
  setMenuOpen: (menuOpen) => set({ menuOpen }),
  setStarted: (started) => set({ started }),
  setReady: () => set({ ready: true }),
  setWarm: () => set({ warm: true }),
  setChapter: (chapter) => set({ chapter }),
  setScrolled: () => set({ scrolled: true }),
}))

// follow the OS setting live (it can be toggled mid-session): every consumer reads useUi.getState().reduced per frame
if (typeof matchMedia !== 'undefined') {
  const mq = matchMedia('(prefers-reduced-motion: reduce)')
  mq.addEventListener?.('change', (e) => useUi.setState({ reduced: e.matches }))
}
