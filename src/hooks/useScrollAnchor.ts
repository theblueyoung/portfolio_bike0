import { useEffect, type RefObject } from 'react'

/** Blocks a reader's place is tracked by: works cards, detail paragraphs / images, section blocks. */
export const ANCHOR_BLOCKS = '.card, .detail > :not(.gallery), .gallery > *, .points > *, .facts > *'

/**
 * pure: new scrollTop that puts the anchor back `offset` px below the view's top — pulled up when the (shorter) view
 * would cut the anchor off at the bottom, top-aligned if it is taller than the view — clamped to the scroll range.
 */
export function anchoredScrollTop(scrollTop: number, anchorTop: number, anchorHeight: number, viewTop: number, viewHeight: number, offset: number, maxScroll: number) {
  const fit = Math.max(0, Math.min(offset, viewHeight - anchorHeight))
  return Math.max(0, Math.min(maxScroll, scrollTop + (anchorTop - viewTop) - fit))
}

/**
 * Keep the reader's place in a scrolling overlay across a rotation (portrait ↔ landscape). The anchor is the focused
 * control if it is on screen, else the first block at least half in view at the top; after the width changes the overlay is
 * scrolled so that anchor sits where it was (or as close as the new view height allows while showing it
 * whole). Remembered across a pass through a layout that fits without scrolling (landscape → portrait → landscape). Height-only changes (mobile address bar) are ignored: re-scrolling then would cut
 * off momentum scrolling.
 */
export function useScrollAnchor(ref: RefObject<HTMLElement | null>, active: boolean, view: string) {
  useEffect(() => {
    const el = ref.current
    if (!active || !el) return
    let anchor: Element | null = null, offset = 0, hold = 0, width = window.innerWidth
    const pick = () => {
      if (hold) return // scroll events caused by the layout change / our own restore don't move the anchor
      const v = el.getBoundingClientRect(), f = document.activeElement
      if (f && f !== el && el.contains(f)) {
        const r = f.getBoundingClientRect()
        if (r.bottom > v.top && r.top < v.bottom) { anchor = f; offset = r.top - v.top; return }
      }
      anchor = null
      for (const b of el.querySelectorAll(ANCHOR_BLOCKS)) {
        const r = b.getBoundingClientRect()
        if (r.bottom - v.top >= r.height / 2) { anchor = b; offset = r.top - v.top; return } // at least half in view
      }
    }
    const restore = () => {
      if (window.innerWidth === width) return
      width = window.innerWidth
      if (!anchor?.isConnected) return
      const v = el.getBoundingClientRect(), r = anchor.getBoundingClientRect()
      el.scrollTop = anchoredScrollTop(el.scrollTop, r.top, r.height, v.top, el.clientHeight, offset, el.scrollHeight - el.clientHeight)
      cancelAnimationFrame(hold)
      hold = requestAnimationFrame(() => { hold = requestAnimationFrame(() => { hold = 0 }) }) // 2 frames
    }
    pick()
    el.addEventListener('scroll', pick, { passive: true })
    el.addEventListener('focusin', pick)
    window.addEventListener('resize', restore)
    window.addEventListener('orientationchange', restore)
    return () => {
      cancelAnimationFrame(hold)
      el.removeEventListener('scroll', pick); el.removeEventListener('focusin', pick)
      window.removeEventListener('resize', restore); window.removeEventListener('orientationchange', restore)
    }
  }, [ref, active, view])
}
