import { useEffect, useRef } from 'react'
import { openerFor, returnTarget, isRepeatActivation } from '../ui/a11y'

// opener handed from an overlay that just closed to one that opens right after it
let handoff: Element | null = null
// each open overlay's opener, so an overlay opened from inside another one can inherit it
const openers = new WeakMap<Element, Element | null>()

/**
 * Focus management for the modal overlays (sections / works):
 * - on open (and whenever `view` changes, e.g. list → project) focus the dialog itself, so screen readers announce it
 * - Tab / Shift+Tab stay inside the dialog
 * - on close, focus goes back to the element that opened it — across overlay hand-offs (About → Works) too — or to the
 *   menu button if that element is gone (e.g. a menu item, or a deep link with no opener)
 */
/** Until the Enter / Space that closed the overlay is released, its auto-repeat must not click the restored focus. */
function guardHeldKey() {
  const swallow = (e: KeyboardEvent) => {
    if (isRepeatActivation(e)) { e.preventDefault(); e.stopPropagation(); return }
    if (!e.repeat) off() // a fresh key press: the user is acting again
  }
  const up = (e: KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') off() }
  const off = () => { window.removeEventListener('keydown', swallow, true); window.removeEventListener('keyup', up, true) }
  window.addEventListener('keydown', swallow, true); window.addEventListener('keyup', up, true)
}

export function useDialogFocus<T extends HTMLElement>(open: boolean, view: string) {
  const ref = useRef<T>(null)
  const back = useRef<Element | null>(null)

  useEffect(() => {
    if (!open) return
    const a = document.activeElement, host = a?.closest('[role="dialog"]')
    back.current = openerFor(a, document.body, handoff, host && host !== ref.current ? (openers.get(host) ?? null) : undefined)
    handoff = null
    if (ref.current) openers.set(ref.current, back.current)
    const trap = (e: KeyboardEvent) => {
      const root = ref.current
      if (e.key !== 'Tab' || !root) return
      // + the EN/KR toggle, which stays usable on top of overlays
      const items = [...root.querySelectorAll<HTMLElement>('button, a[href], video[controls], [tabindex]:not([tabindex="-1"])'), ...document.querySelectorAll<HTMLElement>('.lang button')]
      if (!items.length) return
      const i = items.indexOf(document.activeElement as HTMLElement)
      e.preventDefault() // explicit order: the toggle lives elsewhere in the DOM, so native Tab would leave the trap
      items[i === -1 ? 0 : (i + (e.shiftKey ? -1 : 1) + items.length) % items.length].focus()
    }
    window.addEventListener('keydown', trap)
    return () => {
      window.removeEventListener('keydown', trap)
      const b = back.current
      handoff = b // if another overlay mounts in this same commit, it inherits the opener
      requestAnimationFrame(() => {
        handoff = null
        if (document.activeElement && document.activeElement !== document.body) return // another overlay took focus
        const to = returnTarget(b, document.body, document.querySelector('.burger')) as HTMLElement | null
        to?.focus()
        guardHeldKey()
      })
    }
  }, [open])

  useEffect(() => { if (open) ref.current?.focus() }, [open, view])
  return ref
}
