import { useEffect, useRef } from 'react'

/**
 * Focus management for the modal overlays (sections / works):
 * - on open (and whenever `view` changes, e.g. list → project) focus the dialog itself, so screen readers announce it
 * - Tab / Shift+Tab stay inside the dialog
 * - on close, focus goes back to where it was (or to the menu button if that element is gone, e.g. a menu item)
 */
export function useDialogFocus<T extends HTMLElement>(open: boolean, view: string) {
  const ref = useRef<T>(null)
  const back = useRef<Element | null>(null)

  useEffect(() => {
    if (!open) return
    back.current = document.activeElement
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
      const b = back.current as HTMLElement | null
      requestAnimationFrame(() => {
        if (document.activeElement && document.activeElement !== document.body) return // another overlay took focus
        if (b && b.isConnected && b !== document.body) b.focus()
        else document.querySelector<HTMLElement>('.burger')?.focus()
      })
    }
  }, [open])

  useEffect(() => { if (open) ref.current?.focus() }, [open, view])
  return ref
}
