import { useSyncExternalStore } from 'react'
const sub = (cb: () => void) => { window.addEventListener('hashchange', cb); return () => window.removeEventListener('hashchange', cb) }
export const useHash = () => useSyncExternalStore(sub, () => window.location.hash)

/**
 * Overlay routing on the URL hash, with a history that behaves like a modal (PM-KEY-I):
 * - every overlay we open is one history entry marked with its depth (`{ ov: n }`), so Back / the Android gesture steps out
 * - closing pops back to the entry before the first overlay (history.go(-n)) instead of pushing a new one, so Back after
 *   closing does not re-open it; a deep link (no app entry below) is replaced with the bare URL
 * - while a close is in flight (history.go is async) further calls are ignored: double Esc / ✕ can't walk past the page
 */
interface Ov { ov?: number }
const depth = () => ((history.state as Ov | null)?.ov ?? 0)
const notify = () => window.dispatchEvent(new HashChangeEvent('hashchange'))
const bare = () => window.location.pathname + window.location.search
let pending: { kind: 'close' | 'back'; at: number } | null = null
const busy = () => !!pending && performance.now() - pending.at < 600
if (typeof window !== 'undefined') window.addEventListener('popstate', () => {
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
