/**
 * Small, DOM-light helpers for the overlays' accessibility (kept pure so scripts/test-a11y-*.mts can check them in node).
 */

/** Surfaces that scroll natively (works / sections dialogs, the menu). Journey input that starts inside them is ignored. */
export const OVERLAY_SELECTOR = '[role="dialog"], .menu-scrim'

interface Closest { closest?: (s: string) => unknown }
/** true when an input event's target lies inside an overlay (its own scrolling wins over the ride). */
export function isOverlayTarget(target: unknown): boolean {
  const el = target as Closest | null
  return !!el && typeof el.closest === 'function' && el.closest(OVERLAY_SELECTOR) != null
}

interface Focusable { isConnected?: boolean }
/**
 * Who opened an overlay. When one overlay replaces another (About → "Selected Works →"), the button that was pressed
 * belongs to the overlay being closed, so the new one inherits *that* overlay's opener and closing it still returns to
 * the control that started the chain (e.g. the HUD's About button), not to the menu fallback.
 * - `viaOverlay`: the opener of the other overlay the focused element sits in (undefined when it sits in none)
 * - `handoff`: opener passed on by an overlay that already closed (focus is then on <body> or on its removed button)
 */
export function openerFor<T extends Focusable>(active: T | null, body: T | null, handoff: T | null, viaOverlay?: T | null): T | null {
  if (viaOverlay !== undefined) return viaOverlay
  // a removed element still counts as activeElement until the browser's focus fixup runs, so check isConnected too
  return active && active !== body && active.isConnected !== false ? active : handoff
}

/** Where focus goes when an overlay closes: its opener if that is still on the page, else the fallback (menu button). */
export function returnTarget<T extends Focusable>(opener: T | null, body: T | null, fallback: T | null): T | null {
  return opener && opener !== body && opener.isConnected ? opener : fallback
}

/** ← / → between works (list cards or detail pages): bounded, no wrap-around. `i` = -1 when nothing is selected yet. */
export function stepIndex(i: number, dir: 1 | -1, n: number): number {
  if (n <= 0) return -1
  if (i < 0) return dir > 0 ? 0 : n - 1
  return Math.max(0, Math.min(n - 1, i + dir))
}
/** arrow keys that belong to the focused control (media seek, text fields) are left alone */
export const ownsArrows = (target: unknown) => {
  const el = target as Closest | null
  return !!el && typeof el.closest === 'function' && el.closest('video, audio, input, textarea, select, [contenteditable="true"]') != null
}

/** an auto-repeated Enter / Space: after an overlay closes, a key still held from closing it must not activate the
 *  control that focus just returned to (that would re-open the overlay) */
export const isRepeatActivation = (e: { key: string; repeat: boolean }) => e.repeat && (e.key === 'Enter' || e.key === ' ')
