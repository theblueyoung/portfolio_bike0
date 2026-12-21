import { journey, useUi } from '../store/journey'
import { T_END } from '../scene/path'

/** Ease the bike to a progress value (same mechanism as Skip; any wheel/touch input cancels it). Starts the journey first if the intro is still showing. */
export function jumpTo(progress: number) {
  const ui = useUi.getState()
  if (!ui.started) ui.setStarted(true)
  if (!ui.scrolled) ui.setScrolled() // the user has found their way around: the scroll hint can go
  journey.impulse = 0; journey.velocity = 0; journey.fast = true; journey.target = Math.min(progress, T_END)
}
