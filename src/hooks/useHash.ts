import { useSyncExternalStore } from 'react'
const sub = (cb: () => void) => { window.addEventListener('hashchange', cb); return () => window.removeEventListener('hashchange', cb) }
export const useHash = () => useSyncExternalStore(sub, () => window.location.hash)

/**
 * Overlay routing on the URL hash, with a history that behaves like a modal:
 * - every overlay we open is one history entry, marked with its depth (`{ ov: n }`), so the browser / Android back
 *   gesture steps out of it
 * - closing pops back to the entry *before* the first overlay (history.go(-n)) instead of pushing a new one, so Back
 *   after closing leaves the page state instead of re-opening the overlay
 * - a deep link (#works-x typed / shared) has no app entry below it: closing replaces it with the bare URL
 * - closing that lands on a deep-link entry (shared link → list → detail) clears it in place too
 * - while a close is in flight (history.go is async) further go / clear calls are ignored: double Esc / ✕ taps can't
 *   walk back past the page, and a click racing the close can't re-open it
 */
interface Ov { ov?: number }
const depth = () => ((history.state as Ov | null)?.ov ?? 0)
const notify = () => window.dispatchEvent(new HashChangeEvent('hashchange'))
const bare = () => window.location.pathname + window.location.search
// in-flight history.go (async): what it was for and when; cleared by popstate (or after 600 ms as a safety net)
let pending: { kind: 'close' | 'back'; at: number } | null = null
const busy = () => !!pending && performance.now() - pending.at < 600
if (typeof window !== 'undefined') window.addEventListener('popstate', () => {
  // closing landed on a deep-link overlay entry (opened from a shared #works link): close that one too, in place
  if (pending?.kind === 'close' && window.location.hash) { history.replaceState(null, '', bare()); notify() }
  pending = null
})

/** open an overlay (no-op if it is already showing) */
export const go = (h: string) => {
  if (busy() || window.location.hash === h) return
  history.pushState({ ov: depth() + 1 }, '', h); notify()
}
/** switch the overlay's view in place (detail ← / → next project): no extra history entry */
export const replace = (h: string) => {
  if (busy() || window.location.hash === h) return
  history.replaceState(history.state, '', h); notify()
}
/** step back one view inside the overlay (detail → list): reuse the history entry below when it is ours */
export const back = (h: string) => {
  if (busy()) return
  if (depth() >= 2) { pending = { kind: 'back', at: performance.now() }; history.back() } else replace(h)
}
/** close every overlay */
export const clearHash = () => {
  if (busy() || !window.location.hash) return
  const n = depth()
  if (n > 0) { pending = { kind: 'close', at: performance.now() }; history.go(-n) }
  else { history.replaceState(null, '', bare()); notify() }
}
